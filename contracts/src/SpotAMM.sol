// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title SpotAMM
/// @notice Constant-product (x*y=k) spot exchange holding every pool in one contract. Supports
///         multi-hop routes (e.g. WBTC -> USDC -> WSOL). Swap fee accrues to liquidity providers.
/// @dev Standard ERC20s only (no fee-on-transfer / rebasing tokens).
contract SpotAMM is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant FEE_BPS = 30; // 0.30%
    uint256 internal constant BPS = 10_000;
    uint256 public constant MINIMUM_LIQUIDITY = 1_000;

    struct Pool {
        address token0;
        address token1;
        uint256 reserve0;
        uint256 reserve1;
        uint256 totalShares;
    }

    mapping(bytes32 => Pool) internal _pools;
    mapping(bytes32 => mapping(address => uint256)) public sharesOf;
    bytes32[] public poolIds;

    event PoolCreated(bytes32 indexed poolId, address indexed token0, address indexed token1);
    event LiquidityAdded(bytes32 indexed poolId, address indexed account, uint256 amount0, uint256 amount1, uint256 shares);
    event LiquidityRemoved(bytes32 indexed poolId, address indexed account, uint256 amount0, uint256 amount1, uint256 shares);
    event Swap(
        address indexed account, address indexed tokenIn, address indexed tokenOut,
        uint256 amountIn, uint256 amountOut, address recipient
    );

    error Expired();
    error IdenticalTokens();
    error ZeroAmount();
    error NoPool();
    error InsufficientOutput();
    error InsufficientLiquidity();
    error InvalidPath();
    error Slippage();

    modifier ensure(uint256 deadline) {
        if (block.timestamp > deadline) revert Expired();
        _;
    }

    // ---------------------------------------------------------------- views

    function sortTokens(address a, address b) public pure returns (address t0, address t1) {
        if (a == b) revert IdenticalTokens();
        (t0, t1) = a < b ? (a, b) : (b, a);
    }

    function poolId(address a, address b) public pure returns (bytes32) {
        (address t0, address t1) = sortTokens(a, b);
        return keccak256(abi.encode(t0, t1));
    }

    function getPool(address a, address b) external view returns (Pool memory) {
        return _pools[poolId(a, b)];
    }

    function poolCount() external view returns (uint256) {
        return poolIds.length;
    }

    function getAllPools() external view returns (Pool[] memory out) {
        out = new Pool[](poolIds.length);
        for (uint256 i; i < poolIds.length; ++i) out[i] = _pools[poolIds[i]];
    }

    function getReserves(address tokenA, address tokenB) public view returns (uint256 reserveA, uint256 reserveB) {
        Pool storage p = _pools[poolId(tokenA, tokenB)];
        (reserveA, reserveB) = tokenA == p.token0 ? (p.reserve0, p.reserve1) : (p.reserve1, p.reserve0);
    }

    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) public pure returns (uint256) {
        if (amountIn == 0) revert ZeroAmount();
        if (reserveIn == 0 || reserveOut == 0) revert InsufficientLiquidity();
        uint256 inWithFee = amountIn * (BPS - FEE_BPS);
        return inWithFee * reserveOut / (reserveIn * BPS + inWithFee);
    }

    function getAmountsOut(uint256 amountIn, address[] calldata path) public view returns (uint256[] memory amounts) {
        if (path.length < 2) revert InvalidPath();
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i; i < path.length - 1; ++i) {
            (uint256 rIn, uint256 rOut) = getReserves(path[i], path[i + 1]);
            amounts[i + 1] = getAmountOut(amounts[i], rIn, rOut);
        }
    }

    // ---------------------------------------------------------------- liquidity

    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        uint256 deadline
    ) external nonReentrant ensure(deadline) returns (uint256 amountA, uint256 amountB, uint256 shares) {
        bytes32 id = poolId(tokenA, tokenB);
        Pool storage p = _pools[id];
        if (p.token0 == address(0)) {
            (p.token0, p.token1) = sortTokens(tokenA, tokenB);
            poolIds.push(id);
            emit PoolCreated(id, p.token0, p.token1);
        }
        (uint256 rA, uint256 rB) = tokenA == p.token0 ? (p.reserve0, p.reserve1) : (p.reserve1, p.reserve0);

        if (rA == 0 && rB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint256 bOptimal = amountADesired * rB / rA;
            if (bOptimal <= amountBDesired) {
                (amountA, amountB) = (amountADesired, bOptimal);
            } else {
                uint256 aOptimal = amountBDesired * rA / rB;
                (amountA, amountB) = (aOptimal, amountBDesired);
            }
        }
        if (amountA < amountAMin || amountB < amountBMin) revert Slippage();
        if (amountA == 0 || amountB == 0) revert ZeroAmount();

        IERC20(tokenA).safeTransferFrom(msg.sender, address(this), amountA);
        IERC20(tokenB).safeTransferFrom(msg.sender, address(this), amountB);

        (uint256 a0, uint256 a1) = tokenA == p.token0 ? (amountA, amountB) : (amountB, amountA);
        if (p.totalShares == 0) {
            shares = Math.sqrt(a0 * a1);
            if (shares <= MINIMUM_LIQUIDITY) revert InsufficientLiquidity();
            shares -= MINIMUM_LIQUIDITY;
            p.totalShares = MINIMUM_LIQUIDITY; // permanently locked
        } else {
            shares = Math.min(a0 * p.totalShares / p.reserve0, a1 * p.totalShares / p.reserve1);
        }
        if (shares == 0) revert InsufficientLiquidity();
        p.totalShares += shares;
        sharesOf[id][msg.sender] += shares;
        p.reserve0 += a0;
        p.reserve1 += a1;
        emit LiquidityAdded(id, msg.sender, a0, a1, shares);
    }

    function removeLiquidity(
        address tokenA,
        address tokenB,
        uint256 shares,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external nonReentrant ensure(deadline) returns (uint256 amountA, uint256 amountB) {
        bytes32 id = poolId(tokenA, tokenB);
        Pool storage p = _pools[id];
        if (p.token0 == address(0)) revert NoPool();
        if (shares == 0) revert ZeroAmount();
        sharesOf[id][msg.sender] -= shares; // reverts on underflow

        uint256 a0 = shares * p.reserve0 / p.totalShares;
        uint256 a1 = shares * p.reserve1 / p.totalShares;
        p.totalShares -= shares;
        p.reserve0 -= a0;
        p.reserve1 -= a1;

        (amountA, amountB) = tokenA == p.token0 ? (a0, a1) : (a1, a0);
        if (amountA < amountAMin || amountB < amountBMin) revert Slippage();
        IERC20(tokenA).safeTransfer(to, amountA);
        IERC20(tokenB).safeTransfer(to, amountB);
        emit LiquidityRemoved(id, msg.sender, a0, a1, shares);
    }

    // ---------------------------------------------------------------- swaps

    function swapExactIn(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external nonReentrant ensure(deadline) returns (uint256 amountOut) {
        uint256[] memory amounts = getAmountsOut(amountIn, path);
        amountOut = amounts[amounts.length - 1];
        if (amountOut < amountOutMin) revert InsufficientOutput();

        IERC20(path[0]).safeTransferFrom(msg.sender, address(this), amountIn);
        for (uint256 i; i < path.length - 1; ++i) {
            Pool storage p = _pools[poolId(path[i], path[i + 1])];
            if (path[i] == p.token0) {
                p.reserve0 += amounts[i];
                p.reserve1 -= amounts[i + 1];
            } else {
                p.reserve1 += amounts[i];
                p.reserve0 -= amounts[i + 1];
            }
        }
        IERC20(path[path.length - 1]).safeTransfer(to, amountOut);
        emit Swap(msg.sender, path[0], path[path.length - 1], amountIn, amountOut, to);
    }
}
