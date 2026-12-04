// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {TestToken} from "../src/TestToken.sol";
import {PriceOracle} from "../src/PriceOracle.sol";
import {LiquidityVault} from "../src/LiquidityVault.sol";
import {PerpEngine} from "../src/PerpEngine.sol";
import {SpotAMM} from "../src/SpotAMM.sol";

abstract contract BaseTest is Test {
    bytes32 constant BTC = bytes32("BTC");
    bytes32 constant ETH = bytes32("ETH");

    address owner = makeAddr("owner");
    address keeper = makeAddr("keeper");
    address lp = makeAddr("lp");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    TestToken usdc;
    PriceOracle oracle;
    LiquidityVault vault;
    PerpEngine engine;
    SpotAMM amm;

    function setUp() public virtual {
        vm.warp(1_700_000_000);
        usdc = new TestToken("USD Coin", "USDC", 6, 10_000e6, owner);
        oracle = new PriceOracle(owner);
        vault = new LiquidityVault(usdc, owner);
        engine = new PerpEngine(usdc, vault, oracle, owner);
        amm = new SpotAMM();

        vm.startPrank(owner);
        vault.setEngine(address(engine));
        oracle.setKeeper(keeper, true);
        engine.listMarket(BTC, _cfg(100));
        engine.listMarket(ETH, _cfg(50));
        usdc.mint(lp, 10_000_000e6);
        usdc.mint(alice, 100_000e6);
        usdc.mint(bob, 100_000e6);
        vm.stopPrank();

        _setPrice(BTC, 100_000e18);
        _setPrice(ETH, 4_000e18);

        vm.startPrank(lp);
        usdc.approve(address(vault), type(uint256).max);
        vault.deposit(1_000_000e6, 0);
        vm.stopPrank();

        vm.prank(alice);
        usdc.approve(address(engine), type(uint256).max);
        vm.prank(bob);
        usdc.approve(address(engine), type(uint256).max);
    }

    function _cfg(uint16 maxLev) internal pure returns (PerpEngine.MarketConfig memory) {
        return PerpEngine.MarketConfig({
            maxLeverage: maxLev,
            openFeeBps: 5,
            closeFeeBps: 5,
            spreadBps: 2,
            maintenanceMarginBps: 50,
            enabled: true,
            borrowRatePerSec: 3_170_979_198, // ~10% APR
            fundingFactorPerSec: 31_709_791_983, // ~100% APR at full skew
            maxOiPerSideUsd: 5_000_000e18
        });
    }

    function _setPrice(bytes32 asset, uint256 price) internal {
        bytes32[] memory a = new bytes32[](1);
        uint256[] memory p = new uint256[](1);
        a[0] = asset;
        p[0] = price;
        vm.prank(keeper);
        oracle.setPrices(a, p);
    }

    function _forcePrice(bytes32 asset, uint256 price) internal {
        vm.prank(owner);
        oracle.forceSetPrice(asset, price);
    }
}
