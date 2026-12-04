// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import {PriceOracle} from "./PriceOracle.sol";
import {LiquidityVault} from "./LiquidityVault.sol";

/// @title PerpEngine
/// @notice Pool-backed perpetual futures. Traders post stablecoin collateral from their own wallet and open
///         long/short positions of up to `maxLeverage`x against the LiquidityVault, priced by PriceOracle.
/// @dev All USD values use 1e18 precision. One position per (account, market, side).
contract PerpEngine is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using EnumerableSet for EnumerableSet.Bytes32Set;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant PRECISION = 1e18;

    struct MarketConfig {
        uint16 maxLeverage; // e.g. 100 = 100x
        uint16 openFeeBps; // charged on size when opening/increasing
        uint16 closeFeeBps; // charged on size when closing/decreasing
        uint16 spreadBps; // execution spread around the oracle price
        uint16 maintenanceMarginBps; // liquidation threshold, fraction of size
        bool enabled;
        uint256 borrowRatePerSec; // 1e18 fraction of size charged per second
        uint256 fundingFactorPerSec; // 1e18 funding rate per second at 100% skew
        uint256 maxOiPerSideUsd;
    }

    struct MarketState {
        uint256 longSizeUsd;
        uint256 shortSizeUsd;
        uint256 longSizeTokens;
        uint256 shortSizeTokens;
        uint256 borrowIndex; // cumulative borrow fee fraction (1e18)
        int256 fundingIndex; // cumulative funding fraction (1e18); positive = longs pay shorts
        uint256 lastUpdate;
    }

    struct Position {
        uint256 sizeUsd;
        uint256 sizeTokens; // size in index-asset units (1e18)
        uint256 collateralUsd;
        uint256 borrowIndex;
        int256 fundingIndex;
        uint256 openedAt;
    }

    struct PositionMeta {
        address account;
        bytes32 marketId;
        bool isLong;
    }

    struct PositionView {
        address account;
        bytes32 marketId;
        bool isLong;
        uint256 sizeUsd;
        uint256 sizeTokens;
        uint256 collateralUsd;
        uint256 entryPrice;
        uint256 markPrice;
        int256 pnlUsd; // at exit price incl. spread, before fees
        int256 pendingFeesUsd; // borrow + funding owed (negative = owed to trader)
        uint256 liquidationPrice;
        uint256 leverageX100; // e.g. 2550 = 25.5x
        uint256 openedAt;
    }

    struct MarketView {
        bytes32 id;
        MarketConfig config;
        MarketState state;
        uint256 price;
        uint256 priceUpdatedAt;
        int256 fundingRatePerSec; // current, signed (positive = longs pay)
    }

    IERC20 public immutable collateral;
    LiquidityVault public immutable vault;
    PriceOracle public immutable oracle;
    uint256 internal immutable _toUsdScale;

    bytes32[] public marketIds;
    mapping(bytes32 => bool) public isListed;
    mapping(bytes32 => MarketConfig) internal _configs;
    mapping(bytes32 => MarketState) internal _states;
    mapping(bytes32 => Position) internal _positions;
    mapping(bytes32 => PositionMeta) public positionMeta;
    EnumerableSet.Bytes32Set internal _openKeys;

    uint256 public reservedUsd;
    uint256 public minCollateralUsd = 2e18;
    uint256 public liquidationFeeUsd = 1e18;

    event MarketListed(bytes32 indexed marketId);
    event MarketConfigured(bytes32 indexed marketId, MarketConfig config);
    event GlobalConfigured(uint256 minCollateralUsd, uint256 liquidationFeeUsd);
    event PositionIncreased(
        address indexed account, bytes32 indexed marketId, bool isLong,
        uint256 collateralDeltaUsd, uint256 sizeDeltaUsd, uint256 price, uint256 feeUsd
    );
    event PositionDecreased(
        address indexed account, bytes32 indexed marketId, bool isLong,
        uint256 sizeDeltaUsd, uint256 amountOutUsd, int256 realizedPnlUsd, uint256 price, uint256 feeUsd
    );
    event PositionLiquidated(
        address indexed account, bytes32 indexed marketId, bool isLong,
        uint256 sizeUsd, uint256 collateralUsd, uint256 price, address liquidator, uint256 rewardUsd
    );

    error MarketNotListed();
    error MarketDisabled();
    error AlreadyListed();
    error InvalidConfig();
    error NoPosition();
    error PriceSlippage(uint256 executionPrice, uint256 acceptablePrice);
    error MaxLeverageExceeded();
    error CollateralTooLow();
    error MaxOpenInterest();
    error InsufficientPoolLiquidity();
    error PositionLiquidatable();
    error NotLiquidatable();
    error InvalidAmount();

    constructor(IERC20 collateral_, LiquidityVault vault_, PriceOracle oracle_, address owner_) Ownable(owner_) {
        collateral = collateral_;
        vault = vault_;
        oracle = oracle_;
        _toUsdScale = vault_.toUsd(1);
    }

    // ================================================================ admin

    function listMarket(bytes32 marketId, MarketConfig calldata config) external onlyOwner {
        if (isListed[marketId]) revert AlreadyListed();
        isListed[marketId] = true;
        marketIds.push(marketId);
        _states[marketId].lastUpdate = block.timestamp;
        emit MarketListed(marketId);
        _setConfig(marketId, config);
    }

    function setMarketConfig(bytes32 marketId, MarketConfig calldata config) external onlyOwner {
        if (!isListed[marketId]) revert MarketNotListed();
        _accrue(marketId);
        _setConfig(marketId, config);
    }

    function setGlobalConfig(uint256 minCollateralUsd_, uint256 liquidationFeeUsd_) external onlyOwner {
        if (liquidationFeeUsd_ > minCollateralUsd_) revert InvalidConfig();
        minCollateralUsd = minCollateralUsd_;
        liquidationFeeUsd = liquidationFeeUsd_;
        emit GlobalConfigured(minCollateralUsd_, liquidationFeeUsd_);
    }

    function _setConfig(bytes32 marketId, MarketConfig calldata c) internal {
        // Maintenance margin must sit below initial margin (1/maxLeverage) or every max-leverage
        // position would be liquidatable at open.
        if (
            c.maxLeverage < 1 || c.maxLeverage > 200 || c.maintenanceMarginBps == 0
                || uint256(c.maintenanceMarginBps) * c.maxLeverage >= BPS || c.openFeeBps > 100
                || c.closeFeeBps > 100 || c.spreadBps > 100
        ) revert InvalidConfig();
        _configs[marketId] = c;
        emit MarketConfigured(marketId, c);
    }

    // ================================================================ trading

    /// @notice Open or increase a position (sizeDeltaUsd may be 0 to only add collateral).
    /// @param collateralAmount collateral tokens pulled from msg.sender (needs approval)
    /// @param acceptablePrice worst execution price: max for longs, min for shorts
    function increasePosition(
        bytes32 marketId,
        bool isLong,
        uint256 collateralAmount,
        uint256 sizeDeltaUsd,
        uint256 acceptablePrice
    ) external nonReentrant {
        MarketConfig memory cfg = _configs[marketId];
        if (!isListed[marketId]) revert MarketNotListed();
        if (!cfg.enabled) revert MarketDisabled();
        if (collateralAmount == 0 && sizeDeltaUsd == 0) revert InvalidAmount();

        MarketState storage st = _accrue(marketId);
        uint256 price = oracle.getPrice(marketId);
        uint256 execPrice = _execPrice(price, cfg.spreadBps, isLong, true);
        if (sizeDeltaUsd > 0) {
            if (isLong ? execPrice > acceptablePrice : execPrice < acceptablePrice) {
                revert PriceSlippage(execPrice, acceptablePrice);
            }
        }

        if (collateralAmount > 0) collateral.safeTransferFrom(msg.sender, address(this), collateralAmount);
        uint256 collateralDeltaUsd = collateralAmount * _toUsdScale;

        bytes32 key = positionKey(msg.sender, marketId, isLong);
        Position storage pos = _positions[key];
        if (pos.sizeUsd == 0 && sizeDeltaUsd == 0) revert NoPosition();

        int256 pendingFees = pos.sizeUsd == 0 ? int256(0) : _pendingFees(pos, st, isLong);
        uint256 openFee = sizeDeltaUsd * cfg.openFeeBps / BPS;
        int256 newCollateral = int256(pos.collateralUsd + collateralDeltaUsd) - pendingFees - int256(openFee);
        if (newCollateral <= 0) revert CollateralTooLow();

        if (pos.sizeUsd == 0) {
            pos.openedAt = block.timestamp;
            positionMeta[key] = PositionMeta(msg.sender, marketId, isLong);
            _openKeys.add(key);
        }
        uint256 tokensDelta = sizeDeltaUsd * PRECISION / execPrice;
        pos.sizeUsd += sizeDeltaUsd;
        pos.sizeTokens += tokensDelta;
        pos.collateralUsd = uint256(newCollateral);
        pos.borrowIndex = st.borrowIndex;
        pos.fundingIndex = st.fundingIndex;

        if (pos.collateralUsd < minCollateralUsd) revert CollateralTooLow();
        if (pos.sizeUsd > pos.collateralUsd * cfg.maxLeverage) revert MaxLeverageExceeded();

        if (isLong) {
            st.longSizeUsd += sizeDeltaUsd;
            st.longSizeTokens += tokensDelta;
            if (st.longSizeUsd > cfg.maxOiPerSideUsd) revert MaxOpenInterest();
        } else {
            st.shortSizeUsd += sizeDeltaUsd;
            st.shortSizeTokens += tokensDelta;
            if (st.shortSizeUsd > cfg.maxOiPerSideUsd) revert MaxOpenInterest();
        }
        reservedUsd += sizeDeltaUsd;
        if (sizeDeltaUsd > 0 && !vault.canReserve(reservedUsd)) revert InsufficientPoolLiquidity();

        if (_remainingUsd(pos, cfg, isLong, price, 0) < int256(pos.sizeUsd * cfg.maintenanceMarginBps / BPS)) {
            revert PositionLiquidatable();
        }

        _settleWithVault(pendingFees + int256(openFee));
        emit PositionIncreased(msg.sender, marketId, isLong, collateralDeltaUsd, sizeDeltaUsd, execPrice, openFee);
    }

    /// @notice Reduce/close a position and/or withdraw collateral. Closing the full size returns all
    ///         remaining collateral regardless of `collateralDeltaUsd`.
    /// @param acceptablePrice worst execution price: min for longs, max for shorts
    function decreasePosition(
        bytes32 marketId,
        bool isLong,
        uint256 sizeDeltaUsd,
        uint256 collateralDeltaUsd,
        uint256 acceptablePrice,
        address receiver
    ) external nonReentrant returns (uint256 amountOut) {
        bytes32 key = positionKey(msg.sender, marketId, isLong);
        Position storage pos = _positions[key];
        if (pos.sizeUsd == 0) revert NoPosition();
        if (sizeDeltaUsd > pos.sizeUsd) revert InvalidAmount();
        if (sizeDeltaUsd == 0 && collateralDeltaUsd == 0) revert InvalidAmount();

        MarketConfig memory cfg = _configs[marketId];
        MarketState storage st = _accrue(marketId);
        uint256 price = oracle.getPrice(marketId);
        uint256 execPrice = _execPrice(price, cfg.spreadBps, isLong, false);
        if (sizeDeltaUsd > 0) {
            if (isLong ? execPrice < acceptablePrice : execPrice > acceptablePrice) {
                revert PriceSlippage(execPrice, acceptablePrice);
            }
        }

        DecreaseResult memory r = _computeDecrease(pos, st, cfg, isLong, sizeDeltaUsd, execPrice);
        bool full = sizeDeltaUsd == pos.sizeUsd;
        if (r.remaining < 0) revert PositionLiquidatable();
        uint256 outUsd = full ? uint256(r.remaining) : collateralDeltaUsd;
        if (outUsd > uint256(r.remaining)) revert CollateralTooLow();

        _reduceOpenInterest(st, isLong, sizeDeltaUsd, r.tokensDelta);

        if (full) {
            delete _positions[key];
            delete positionMeta[key];
            _openKeys.remove(key);
        } else {
            pos.sizeUsd -= sizeDeltaUsd;
            pos.sizeTokens -= r.tokensDelta;
            pos.collateralUsd = uint256(r.remaining) - outUsd;
            pos.borrowIndex = st.borrowIndex;
            pos.fundingIndex = st.fundingIndex;
            if (pos.collateralUsd < minCollateralUsd) revert CollateralTooLow();
            if (pos.sizeUsd > pos.collateralUsd * cfg.maxLeverage) revert MaxLeverageExceeded();
            if (_remainingUsd(pos, cfg, isLong, price, 0) < int256(pos.sizeUsd * cfg.maintenanceMarginBps / BPS)) {
                revert PositionLiquidatable();
            }
        }

        // Fees + losses flow to the pool; profits flow from the pool.
        _settleWithVault(r.pendingFees + int256(r.closeFee) - r.realizedPnl);
        amountOut = outUsd / _toUsdScale;
        if (amountOut > 0) collateral.safeTransfer(receiver, amountOut);

        emit PositionDecreased(
            msg.sender, marketId, isLong, sizeDeltaUsd, outUsd, r.realizedPnl, execPrice, r.closeFee
        );
    }

    /// @notice Liquidate an under-margined position. Anyone can call; the caller earns `liquidationFeeUsd`.
    function liquidate(address account, bytes32 marketId, bool isLong) external nonReentrant returns (uint256) {
        bytes32 key = positionKey(account, marketId, isLong);
        Position memory pos = _positions[key];
        if (pos.sizeUsd == 0) revert NoPosition();

        MarketConfig memory cfg = _configs[marketId];
        MarketState storage st = _accrue(marketId);
        uint256 price = oracle.getPrice(marketId);

        int256 remaining = _remainingUsd(pos, cfg, isLong, price, _pendingFeesMem(pos, st, isLong));
        if (remaining >= int256(pos.sizeUsd * cfg.maintenanceMarginBps / BPS)) revert NotLiquidatable();

        uint256 reward = liquidationFeeUsd;
        if (remaining < int256(reward)) reward = remaining > 0 ? uint256(remaining) : 0;
        if (reward > pos.collateralUsd) reward = pos.collateralUsd;

        _reduceOpenInterest(st, isLong, pos.sizeUsd, pos.sizeTokens);
        delete _positions[key];
        delete positionMeta[key];
        _openKeys.remove(key);

        // Everything left in the position (minus the keeper reward) goes to the pool.
        _settleWithVault(int256(pos.collateralUsd - reward));
        uint256 rewardTokens = reward / _toUsdScale;
        if (rewardTokens > 0) collateral.safeTransfer(msg.sender, rewardTokens);

        emit PositionLiquidated(
            account, marketId, isLong, pos.sizeUsd, pos.collateralUsd, price, msg.sender, reward
        );
        return reward;
    }

    // ================================================================ views

    function positionKey(address account, bytes32 marketId, bool isLong) public pure returns (bytes32) {
        return keccak256(abi.encode(account, marketId, isLong));
    }

    function marketCount() external view returns (uint256) {
        return marketIds.length;
    }

    function getMarketConfig(bytes32 marketId) external view returns (MarketConfig memory) {
        return _configs[marketId];
    }

    function getMarketState(bytes32 marketId) external view returns (MarketState memory) {
        return _states[marketId];
    }

    function getPosition(address account, bytes32 marketId, bool isLong) external view returns (Position memory) {
        return _positions[positionKey(account, marketId, isLong)];
    }

    function openPositionCount() external view returns (uint256) {
        return _openKeys.length();
    }

    /// @notice Paginated list of open position keys (for keepers / liquidators).
    function openPositionKeys(uint256 offset, uint256 limit) external view returns (bytes32[] memory keys) {
        uint256 n = _openKeys.length();
        if (offset >= n) return keys;
        uint256 end = offset + limit > n ? n : offset + limit;
        keys = new bytes32[](end - offset);
        for (uint256 i = offset; i < end; ++i) keys[i - offset] = _openKeys.at(i);
    }

    function getMarkets() external view returns (MarketView[] memory out) {
        out = new MarketView[](marketIds.length);
        for (uint256 i; i < marketIds.length; ++i) {
            bytes32 id = marketIds[i];
            (uint256 p, uint256 t) = oracle.latest(id);
            MarketState memory s = _currentState(id);
            out[i] = MarketView(id, _configs[id], s, p, t, _fundingRate(id, _states[id]));
        }
    }

    function getPositionView(bytes32 key) public view returns (PositionView memory v) {
        Position memory pos = _positions[key];
        if (pos.sizeUsd == 0) return v;
        PositionMeta memory m = positionMeta[key];
        MarketConfig memory cfg = _configs[m.marketId];
        MarketState memory st = _currentState(m.marketId);
        (uint256 price,) = oracle.latest(m.marketId);

        v.account = m.account;
        v.marketId = m.marketId;
        v.isLong = m.isLong;
        v.sizeUsd = pos.sizeUsd;
        v.sizeTokens = pos.sizeTokens;
        v.collateralUsd = pos.collateralUsd;
        v.entryPrice = pos.sizeUsd * PRECISION / pos.sizeTokens;
        v.markPrice = price;
        v.pendingFeesUsd = _pendingFeesMem(pos, st, m.isLong);
        v.pnlUsd = _pnl(pos, m.isLong, _execPrice(price, cfg.spreadBps, m.isLong, false));
        v.liquidationPrice = _liquidationPrice(pos, cfg, m.isLong, v.pendingFeesUsd);
        int256 equity = int256(pos.collateralUsd) - v.pendingFeesUsd;
        v.leverageX100 = equity > 0 ? pos.sizeUsd * 100 / uint256(equity) : type(uint256).max;
        v.openedAt = pos.openedAt;
    }

    function getAccountPositions(address account) external view returns (PositionView[] memory views) {
        uint256 count;
        uint256 n = marketIds.length;
        PositionView[] memory tmp = new PositionView[](n * 2);
        for (uint256 i; i < n; ++i) {
            for (uint256 s; s < 2; ++s) {
                bytes32 key = positionKey(account, marketIds[i], s == 0);
                if (_positions[key].sizeUsd > 0) tmp[count++] = getPositionView(key);
            }
        }
        views = new PositionView[](count);
        for (uint256 i; i < count; ++i) views[i] = tmp[i];
    }

    function isLiquidatable(address account, bytes32 marketId, bool isLong) external view returns (bool) {
        bytes32 key = positionKey(account, marketId, isLong);
        Position memory pos = _positions[key];
        if (pos.sizeUsd == 0) return false;
        MarketConfig memory cfg = _configs[marketId];
        MarketState memory st = _currentState(marketId);
        uint256 price = oracle.getPrice(marketId);
        int256 remaining = _remainingUsd(pos, cfg, isLong, price, _pendingFeesMem(pos, st, isLong));
        return remaining < int256(pos.sizeUsd * cfg.maintenanceMarginBps / BPS);
    }

    /// @notice Net unrealised PnL of all traders at oracle prices (what the pool owes; negative = owed to pool).
    function netTraderPnlUsd() external view returns (int256 total) {
        for (uint256 i; i < marketIds.length; ++i) {
            bytes32 id = marketIds[i];
            MarketState memory s = _states[id];
            if (s.longSizeUsd == 0 && s.shortSizeUsd == 0) continue;
            uint256 price = oracle.getPrice(id);
            total += int256(s.longSizeTokens * price / PRECISION) - int256(s.longSizeUsd);
            total += int256(s.shortSizeUsd) - int256(s.shortSizeTokens * price / PRECISION);
        }
    }

    // ================================================================ internals

    struct DecreaseResult {
        int256 pendingFees;
        uint256 closeFee;
        int256 realizedPnl;
        uint256 tokensDelta;
        int256 remaining;
    }

    function _computeDecrease(
        Position storage pos,
        MarketState storage st,
        MarketConfig memory cfg,
        bool isLong,
        uint256 sizeDeltaUsd,
        uint256 execPrice
    ) internal view returns (DecreaseResult memory r) {
        r.pendingFees = _pendingFees(pos, st, isLong);
        r.closeFee = sizeDeltaUsd * cfg.closeFeeBps / BPS;
        if (sizeDeltaUsd > 0) {
            r.tokensDelta = sizeDeltaUsd == pos.sizeUsd ? pos.sizeTokens : pos.sizeTokens * sizeDeltaUsd / pos.sizeUsd;
            uint256 valueNow = r.tokensDelta * execPrice / PRECISION;
            r.realizedPnl = isLong
                ? int256(valueNow) - int256(sizeDeltaUsd)
                : int256(sizeDeltaUsd) - int256(valueNow);
            // Profit per position is capped at its size (the amount the pool reserved for it).
            if (r.realizedPnl > int256(sizeDeltaUsd)) r.realizedPnl = int256(sizeDeltaUsd);
        }
        r.remaining = int256(pos.collateralUsd) - r.pendingFees - int256(r.closeFee) + r.realizedPnl;
    }

    function _reduceOpenInterest(MarketState storage st, bool isLong, uint256 sizeUsd, uint256 tokens) internal {
        if (isLong) {
            st.longSizeUsd -= sizeUsd;
            st.longSizeTokens = tokens > st.longSizeTokens ? 0 : st.longSizeTokens - tokens;
        } else {
            st.shortSizeUsd -= sizeUsd;
            st.shortSizeTokens = tokens > st.shortSizeTokens ? 0 : st.shortSizeTokens - tokens;
        }
        reservedUsd -= sizeUsd;
    }

    /// @dev Positive = engine pays the pool; negative = pool pays the engine.
    function _settleWithVault(int256 usd) internal {
        if (usd > 0) {
            uint256 amount = uint256(usd) / _toUsdScale;
            if (amount > 0) collateral.safeTransfer(address(vault), amount);
        } else if (usd < 0) {
            uint256 u = uint256(-usd);
            uint256 amount = (u + _toUsdScale - 1) / _toUsdScale; // round up so the engine stays solvent
            vault.payEngine(amount);
        }
    }

    function _execPrice(uint256 price, uint256 spreadBps, bool isLong, bool isIncrease)
        internal
        pure
        returns (uint256)
    {
        // Buying (long open / short close) pays the ask; selling pays the bid.
        bool buying = isLong == isIncrease;
        return buying ? price * (BPS + spreadBps) / BPS : price * (BPS - spreadBps) / BPS;
    }

    function _pnl(Position memory pos, bool isLong, uint256 price) internal pure returns (int256 pnl) {
        uint256 value = pos.sizeTokens * price / PRECISION;
        pnl = isLong ? int256(value) - int256(pos.sizeUsd) : int256(pos.sizeUsd) - int256(value);
        if (pnl > int256(pos.sizeUsd)) pnl = int256(pos.sizeUsd);
    }

    /// @dev Equity left after closing the whole position at `price` (spread applied) with given pending fees.
    function _remainingUsd(
        Position memory pos,
        MarketConfig memory cfg,
        bool isLong,
        uint256 price,
        int256 pendingFees
    ) internal pure returns (int256) {
        uint256 exitPrice = _execPrice(price, cfg.spreadBps, isLong, false);
        uint256 closeFee = pos.sizeUsd * cfg.closeFeeBps / BPS;
        return int256(pos.collateralUsd) - pendingFees - int256(closeFee) + _pnl(pos, isLong, exitPrice);
    }

    function _liquidationPrice(Position memory pos, MarketConfig memory cfg, bool isLong, int256 pendingFees)
        internal
        pure
        returns (uint256)
    {
        int256 mm = int256(pos.sizeUsd * cfg.maintenanceMarginBps / BPS);
        int256 closeFee = int256(pos.sizeUsd * cfg.closeFeeBps / BPS);
        int256 c = int256(pos.collateralUsd);
        if (isLong) {
            // c - fees - closeFee + tokens*p*(1-s) - size = mm
            int256 num = int256(pos.sizeUsd) + mm + pendingFees + closeFee - c;
            if (num <= 0) return 0;
            return uint256(num) * PRECISION * BPS / (pos.sizeTokens * (BPS - cfg.spreadBps));
        } else {
            // c - fees - closeFee + size - tokens*p*(1+s) = mm
            int256 num = c - pendingFees - closeFee + int256(pos.sizeUsd) - mm;
            if (num <= 0) return 0;
            return uint256(num) * PRECISION * BPS / (pos.sizeTokens * (BPS + cfg.spreadBps));
        }
    }

    function _pendingFees(Position storage pos, MarketState storage st, bool isLong) internal view returns (int256) {
        return _feesFor(pos.sizeUsd, pos.borrowIndex, pos.fundingIndex, st.borrowIndex, st.fundingIndex, isLong);
    }

    function _pendingFeesMem(Position memory pos, MarketState memory st, bool isLong) internal pure returns (int256) {
        return _feesFor(pos.sizeUsd, pos.borrowIndex, pos.fundingIndex, st.borrowIndex, st.fundingIndex, isLong);
    }

    function _feesFor(
        uint256 size,
        uint256 posBorrowIdx,
        int256 posFundingIdx,
        uint256 borrowIdx,
        int256 fundingIdx,
        bool isLong
    ) internal pure returns (int256) {
        int256 borrow = int256(size * (borrowIdx - posBorrowIdx) / PRECISION);
        int256 funding = int256(size) * (fundingIdx - posFundingIdx) / int256(PRECISION);
        return borrow + (isLong ? funding : -funding);
    }

    function _fundingRate(bytes32 marketId, MarketState memory s) internal view returns (int256) {
        uint256 total = s.longSizeUsd + s.shortSizeUsd;
        if (total == 0) return 0;
        int256 skew = (int256(s.longSizeUsd) - int256(s.shortSizeUsd)) * int256(PRECISION) / int256(total);
        return int256(_configs[marketId].fundingFactorPerSec) * skew / int256(PRECISION);
    }

    function _currentState(bytes32 marketId) internal view returns (MarketState memory s) {
        s = _states[marketId];
        uint256 dt = block.timestamp - s.lastUpdate;
        if (dt == 0) return s;
        s.borrowIndex += _configs[marketId].borrowRatePerSec * dt;
        s.fundingIndex += _fundingRate(marketId, s) * int256(dt);
        s.lastUpdate = block.timestamp;
    }

    function _accrue(bytes32 marketId) internal returns (MarketState storage st) {
        st = _states[marketId];
        MarketState memory s = _currentState(marketId);
        st.borrowIndex = s.borrowIndex;
        st.fundingIndex = s.fundingIndex;
        st.lastUpdate = s.lastUpdate;
    }
}
