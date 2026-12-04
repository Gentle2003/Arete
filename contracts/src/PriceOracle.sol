// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title PriceOracle
/// @notice Keeper-pushed USD prices (18 decimals) keyed by asset symbol (e.g. bytes32("BTC")).
/// @dev Elysium has no native Chainlink/Pyth feeds yet, so authorised keepers push prices aggregated
///      off-chain. Reads revert on stale prices; per-update deviation guards limit damage from a bad keeper.
contract PriceOracle is Ownable {
    struct PriceData {
        uint192 price; // USD per 1 whole unit of the asset, 1e18 precision
        uint64 updatedAt;
    }

    mapping(bytes32 => PriceData) internal _prices;
    mapping(address => bool) public isKeeper;

    uint256 public maxPriceAge = 120; // seconds
    uint256 public maxDeviationBps = 2_000; // 20% max jump per keeper update

    event KeeperSet(address indexed keeper, bool allowed);
    event PriceUpdated(bytes32 indexed asset, uint256 price, uint256 timestamp);
    event PriceRejected(bytes32 indexed asset, uint256 price, uint256 previous);
    event ConfigUpdated(uint256 maxPriceAge, uint256 maxDeviationBps);

    error NotKeeper();
    error LengthMismatch();
    error StalePrice(bytes32 asset);
    error NoPrice(bytes32 asset);
    error InvalidConfig();

    constructor(address owner_) Ownable(owner_) {}

    modifier onlyKeeper() {
        if (!isKeeper[msg.sender]) revert NotKeeper();
        _;
    }

    function setKeeper(address keeper, bool allowed) external onlyOwner {
        isKeeper[keeper] = allowed;
        emit KeeperSet(keeper, allowed);
    }

    function setConfig(uint256 maxPriceAge_, uint256 maxDeviationBps_) external onlyOwner {
        if (maxPriceAge_ == 0 || maxDeviationBps_ == 0) revert InvalidConfig();
        maxPriceAge = maxPriceAge_;
        maxDeviationBps = maxDeviationBps_;
        emit ConfigUpdated(maxPriceAge_, maxDeviationBps_);
    }

    /// @notice Push a batch of prices. Updates that jump more than `maxDeviationBps` from the last
    ///         fresh price are skipped (not reverted) so one bad feed cannot block the whole batch.
    function setPrices(bytes32[] calldata assets, uint256[] calldata prices) external onlyKeeper {
        if (assets.length != prices.length) revert LengthMismatch();
        for (uint256 i; i < assets.length; ++i) {
            PriceData memory prev = _prices[assets[i]];
            uint256 p = prices[i];
            if (p == 0) continue;
            if (prev.price != 0 && block.timestamp - prev.updatedAt <= maxPriceAge) {
                uint256 diff = p > prev.price ? p - prev.price : prev.price - p;
                if (diff * 10_000 > uint256(prev.price) * maxDeviationBps) {
                    emit PriceRejected(assets[i], p, prev.price);
                    continue;
                }
            }
            _prices[assets[i]] = PriceData(uint192(p), uint64(block.timestamp));
            emit PriceUpdated(assets[i], p, block.timestamp);
        }
    }

    /// @notice Owner escape hatch to set a price without the deviation guard (e.g. after a real crash).
    function forceSetPrice(bytes32 asset, uint256 price) external onlyOwner {
        _prices[asset] = PriceData(uint192(price), uint64(block.timestamp));
        emit PriceUpdated(asset, price, block.timestamp);
    }

    /// @notice Fresh price or revert.
    function getPrice(bytes32 asset) external view returns (uint256) {
        PriceData memory d = _prices[asset];
        if (d.price == 0) revert NoPrice(asset);
        if (block.timestamp - d.updatedAt > maxPriceAge) revert StalePrice(asset);
        return d.price;
    }

    /// @notice Raw price data, no freshness check (for UIs).
    function latest(bytes32 asset) external view returns (uint256 price, uint256 updatedAt) {
        PriceData memory d = _prices[asset];
        return (d.price, d.updatedAt);
    }
}
