// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPerpEngineView {
    function netTraderPnlUsd() external view returns (int256);
    function reservedUsd() external view returns (uint256);
}

/// @title LiquidityVault
/// @notice Stablecoin liquidity pool that is the counterparty to every perpetual position.
///         LPs mint ALP shares; they earn trading, borrow and funding fees and take the other side of
///         trader PnL.
contract LiquidityVault is ERC20, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant DEAD_SHARES = 1e15;

    IERC20 public immutable collateral;
    uint256 internal immutable _toUsdScale; // multiply token amounts by this to get 1e18 USD

    address public engine;
    uint256 public mintFeeBps = 10; // 0.10% on deposit
    uint256 public redeemFeeBps = 10; // 0.10% on withdrawal
    uint256 public maxUtilizationBps = 8_000; // reserved OI may use at most 80% of pool balance

    event EngineSet(address engine);
    event FeesSet(uint256 mintFeeBps, uint256 redeemFeeBps, uint256 maxUtilizationBps);
    event Deposit(address indexed account, uint256 amount, uint256 shares);
    event Withdraw(address indexed account, uint256 shares, uint256 amount);

    error OnlyEngine();
    error EngineAlreadySet();
    error ZeroAmount();
    error Slippage();
    error InsufficientLiquidity();
    error NegativeAum();
    error InvalidConfig();

    constructor(IERC20 collateral_, address owner_)
        ERC20("Arete Liquidity Provider", "ALP")
        Ownable(owner_)
    {
        collateral = collateral_;
        uint8 dec = IERC20Metadata(address(collateral_)).decimals();
        require(dec <= 18, "decimals");
        _toUsdScale = 10 ** (18 - dec);
    }

    modifier onlyEngine() {
        if (msg.sender != engine) revert OnlyEngine();
        _;
    }

    function setEngine(address engine_) external onlyOwner {
        if (engine != address(0)) revert EngineAlreadySet();
        engine = engine_;
        emit EngineSet(engine_);
    }

    function setConfig(uint256 mintFeeBps_, uint256 redeemFeeBps_, uint256 maxUtilizationBps_) external onlyOwner {
        if (mintFeeBps_ > 100 || redeemFeeBps_ > 100 || maxUtilizationBps_ > BPS) revert InvalidConfig();
        mintFeeBps = mintFeeBps_;
        redeemFeeBps = redeemFeeBps_;
        maxUtilizationBps = maxUtilizationBps_;
        emit FeesSet(mintFeeBps_, redeemFeeBps_, maxUtilizationBps_);
    }

    // ---------------------------------------------------------------- views

    function toUsd(uint256 amount) public view returns (uint256) {
        return amount * _toUsdScale;
    }

    function fromUsd(uint256 usd) public view returns (uint256) {
        return usd / _toUsdScale;
    }

    function poolBalanceUsd() public view returns (uint256) {
        return toUsd(collateral.balanceOf(address(this)));
    }

    /// @notice Assets under management: pool balance minus what the pool currently owes traders.
    function aumUsd() public view returns (uint256) {
        int256 pnl = engine == address(0) ? int256(0) : IPerpEngineView(engine).netTraderPnlUsd();
        int256 aum = int256(poolBalanceUsd()) - pnl;
        if (aum < 0) revert NegativeAum();
        return uint256(aum);
    }

    /// @notice USD value of one ALP share (1e18).
    function sharePriceUsd() external view returns (uint256) {
        uint256 supply = totalSupply();
        if (supply == 0) return 1e18;
        return aumUsd() * 1e18 / supply;
    }

    /// @notice Max USD of new open interest the pool can still back.
    function availableToReserveUsd() public view returns (uint256) {
        uint256 cap = poolBalanceUsd() * maxUtilizationBps / BPS;
        uint256 reserved = engine == address(0) ? 0 : IPerpEngineView(engine).reservedUsd();
        return cap > reserved ? cap - reserved : 0;
    }

    function canReserve(uint256 totalReservedUsd) external view returns (bool) {
        return totalReservedUsd <= poolBalanceUsd() * maxUtilizationBps / BPS;
    }

    // ---------------------------------------------------------------- LP actions

    function deposit(uint256 amount, uint256 minShares) external nonReentrant returns (uint256 shares) {
        if (amount == 0) revert ZeroAmount();
        uint256 aum = aumUsd();
        uint256 supply = totalSupply();

        collateral.safeTransferFrom(msg.sender, address(this), amount);
        uint256 usdIn = toUsd(amount) * (BPS - mintFeeBps) / BPS;

        if (supply == 0) {
            // Lock a tiny amount of shares forever to block share-price inflation attacks.
            _mint(address(0xdead), DEAD_SHARES);
            shares = usdIn - DEAD_SHARES;
        } else {
            shares = usdIn * supply / aum;
        }
        if (shares == 0 || shares < minShares) revert Slippage();
        _mint(msg.sender, shares);
        emit Deposit(msg.sender, amount, shares);
    }

    function withdraw(uint256 shares, uint256 minAmount) external nonReentrant returns (uint256 amount) {
        if (shares == 0) revert ZeroAmount();
        uint256 usdOut = shares * aumUsd() / totalSupply();
        usdOut = usdOut * (BPS - redeemFeeBps) / BPS;
        amount = fromUsd(usdOut);
        if (amount < minAmount) revert Slippage();
        _burn(msg.sender, shares);

        // Pool must still be able to back open interest after the withdrawal.
        uint256 balAfter = poolBalanceUsd() - toUsd(amount);
        uint256 reserved = engine == address(0) ? 0 : IPerpEngineView(engine).reservedUsd();
        if (reserved * BPS > balAfter * maxUtilizationBps) revert InsufficientLiquidity();

        collateral.safeTransfer(msg.sender, amount);
        emit Withdraw(msg.sender, shares, amount);
    }

    // ---------------------------------------------------------------- engine hooks

    /// @notice Pays trader profits (in collateral tokens) out of the pool to the engine.
    function payEngine(uint256 amount) external onlyEngine {
        if (amount > collateral.balanceOf(address(this))) revert InsufficientLiquidity();
        collateral.safeTransfer(engine, amount);
    }
}
