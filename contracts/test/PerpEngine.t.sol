// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BaseTest} from "./Base.t.sol";
import {PerpEngine} from "../src/PerpEngine.sol";
import {PriceOracle} from "../src/PriceOracle.sol";
import {LiquidityVault} from "../src/LiquidityVault.sol";

contract PerpEngineTest is BaseTest {
    function test_openLong100x() public {
        vm.prank(alice);
        engine.increasePosition(BTC, true, 1_000e6, 95_000e18, type(uint256).max);

        PerpEngine.Position memory p = engine.getPosition(alice, BTC, true);
        assertEq(p.sizeUsd, 95_000e18);
        // collateral = 1000 - 0.05% of 95k = 1000 - 47.5 => ~99.7x on post-fee collateral
        assertEq(p.collateralUsd, 952.5e18);
        assertEq(engine.reservedUsd(), 95_000e18);
        assertEq(usdc.balanceOf(address(engine)), 952.5e6);
    }

    function test_revert_overMaxLeverage() public {
        vm.prank(alice);
        vm.expectRevert(PerpEngine.MaxLeverageExceeded.selector);
        engine.increasePosition(BTC, true, 1_000e6, 100_000e18, type(uint256).max);

        // ETH market caps at 50x
        vm.prank(alice);
        vm.expectRevert(PerpEngine.MaxLeverageExceeded.selector);
        engine.increasePosition(ETH, true, 1_000e6, 60_000e18, type(uint256).max);
    }

    function test_revert_slippage() public {
        vm.prank(alice);
        vm.expectRevert();
        engine.increasePosition(BTC, true, 1_000e6, 10_000e18, 100_000e18); // ask is 100,020
    }

    function test_longProfitPaidFromPool() public {
        vm.prank(alice);
        engine.increasePosition(BTC, true, 1_000e6, 10_000e18, type(uint256).max);
        uint256 vaultBefore = usdc.balanceOf(address(vault));

        _setPrice(BTC, 110_000e18); // +10%
        uint256 balBefore = usdc.balanceOf(alice);
        vm.prank(alice);
        engine.decreasePosition(BTC, true, 10_000e18, 0, 0, alice);
        uint256 received = usdc.balanceOf(alice) - balBefore;

        // ~1000 collateral - 5 open fee - 5 close fee + ~1000 profit (minus spread)
        assertApproxEqRel(received, 1_990e6, 0.005e18);
        assertLt(usdc.balanceOf(address(vault)), vaultBefore);
        assertEq(engine.reservedUsd(), 0);
        assertEq(engine.getPosition(alice, BTC, true).sizeUsd, 0);
    }

    function test_shortLossGoesToPool() public {
        vm.prank(bob);
        engine.increasePosition(ETH, false, 1_000e6, 10_000e18, 0);
        uint256 vaultBefore = usdc.balanceOf(address(vault));

        _setPrice(ETH, 4_200e18); // +5% => short loses ~500
        vm.prank(bob);
        uint256 out = engine.decreasePosition(ETH, false, 10_000e18, 0, type(uint256).max, bob);
        assertApproxEqRel(out, 490e6, 0.01e18);
        assertGt(usdc.balanceOf(address(vault)), vaultBefore);
    }

    function test_partialCloseAndWithdraw() public {
        vm.prank(alice);
        engine.increasePosition(BTC, true, 2_000e6, 20_000e18, type(uint256).max);
        vm.prank(alice);
        engine.decreasePosition(BTC, true, 10_000e18, 500e18, 0, alice);
        PerpEngine.Position memory p = engine.getPosition(alice, BTC, true);
        assertEq(p.sizeUsd, 10_000e18);
        assertLt(p.collateralUsd, 1_500e18);
        assertGt(p.collateralUsd, 1_480e18);
    }

    function test_liquidation() public {
        vm.prank(alice);
        engine.increasePosition(BTC, true, 1_000e6, 50_000e18, type(uint256).max); // ~50x

        address liq = makeAddr("liquidator");
        vm.prank(liq);
        vm.expectRevert(PerpEngine.NotLiquidatable.selector);
        engine.liquidate(alice, BTC, true);

        _setPrice(BTC, 98_200e18); // -1.8% => loss ~900 of ~975 collateral, below 0.5% maintenance
        assertTrue(engine.isLiquidatable(alice, BTC, true));

        uint256 vaultBefore = usdc.balanceOf(address(vault));
        vm.prank(liq);
        engine.liquidate(alice, BTC, true);
        assertEq(usdc.balanceOf(liq), 1e6);
        assertGt(usdc.balanceOf(address(vault)), vaultBefore);
        assertEq(engine.getPosition(alice, BTC, true).sizeUsd, 0);
        assertEq(engine.openPositionCount(), 0);
        assertEq(usdc.balanceOf(address(engine)), 0);
    }

    function test_liquidationPriceMatchesThreshold() public {
        vm.prank(alice);
        engine.increasePosition(BTC, true, 1_000e6, 50_000e18, type(uint256).max);
        PerpEngine.PositionView memory v = engine.getPositionView(engine.positionKey(alice, BTC, true));
        assertGt(v.liquidationPrice, 97_000e18);
        assertLt(v.liquidationPrice, 100_000e18);

        _forcePrice(BTC, v.liquidationPrice + 5e18);
        assertFalse(engine.isLiquidatable(alice, BTC, true));
        _forcePrice(BTC, v.liquidationPrice - 5e18);
        assertTrue(engine.isLiquidatable(alice, BTC, true));
    }

    function test_borrowAndFundingAccrue() public {
        vm.prank(alice);
        engine.increasePosition(BTC, true, 5_000e6, 100_000e18, type(uint256).max);
        vm.warp(block.timestamp + 30 days);
        _setPrice(BTC, 100_000e18);

        PerpEngine.PositionView memory v = engine.getPositionView(engine.positionKey(alice, BTC, true));
        // borrow ~10% APR * 30/365 * 100k ≈ 822; funding (100% skew long) ≈ 8219
        assertApproxEqRel(uint256(v.pendingFeesUsd), 822e18 + 8_219e18, 0.01e18);
    }

    function test_fundingPaidByMajoritySide() public {
        vm.prank(alice);
        engine.increasePosition(BTC, true, 5_000e6, 30_000e18, type(uint256).max);
        vm.prank(bob);
        engine.increasePosition(BTC, false, 5_000e6, 10_000e18, 0);
        vm.warp(block.timestamp + 1 days);

        PerpEngine.PositionView memory l = engine.getPositionView(engine.positionKey(alice, BTC, true));
        PerpEngine.PositionView memory s = engine.getPositionView(engine.positionKey(bob, BTC, false));
        assertGt(l.pendingFeesUsd, 0);
        // shorts receive more funding than they pay in borrow fees at this skew
        assertLt(s.pendingFeesUsd, 0);
    }

    function test_vaultAumTracksTraderPnl() public {
        uint256 aum0 = vault.aumUsd();
        vm.prank(alice);
        engine.increasePosition(BTC, true, 1_000e6, 10_000e18, type(uint256).max);
        _setPrice(BTC, 105_000e18);
        // pool owes ~500 to alice; fees (5) went in
        assertApproxEqAbs(vault.aumUsd(), aum0 - 500e18 + 5e18, 3e18);
    }

    function test_lpCannotWithdrawReservedLiquidity() public {
        vm.prank(owner);
        engine.setMarketConfig(BTC, _cfgBig());
        vm.prank(alice);
        engine.increasePosition(BTC, true, 50_000e6, 700_000e18, type(uint256).max);

        uint256 shares = vault.balanceOf(lp);
        vm.prank(lp);
        vm.expectRevert(LiquidityVault.InsufficientLiquidity.selector);
        vault.withdraw(shares, 0);
    }

    function test_revert_poolUtilizationCap() public {
        vm.prank(owner);
        engine.setMarketConfig(BTC, _cfgBig());
        vm.prank(owner);
        usdc.mint(alice, 100_000e6);
        vm.prank(alice);
        vm.expectRevert(PerpEngine.InsufficientPoolLiquidity.selector);
        engine.increasePosition(BTC, true, 100_000e6, 900_000e18, type(uint256).max);
    }

    function test_revert_stalePrice() public {
        vm.warp(block.timestamp + 10 minutes);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PriceOracle.StalePrice.selector, BTC));
        engine.increasePosition(BTC, true, 1_000e6, 10_000e18, type(uint256).max);
    }

    function test_oracleRejectsBigJump() public {
        _setPrice(BTC, 200_000e18);
        (uint256 p,) = oracle.latest(BTC);
        assertEq(p, 100_000e18);
    }

    function test_getAccountPositions() public {
        vm.startPrank(alice);
        engine.increasePosition(BTC, true, 1_000e6, 10_000e18, type(uint256).max);
        engine.increasePosition(ETH, false, 1_000e6, 10_000e18, 0);
        vm.stopPrank();
        PerpEngine.PositionView[] memory v = engine.getAccountPositions(alice);
        assertEq(v.length, 2);
        assertEq(engine.getMarkets().length, 2);
    }

    /// Engine must always hold at least the collateral it owes open positions.
    function testFuzz_engineSolvent(uint96 coll, uint16 lev, uint32 movePct, bool up, bool isLong) public {
        coll = uint96(bound(coll, 10e6, 8_000e6));
        lev = uint16(bound(lev, 1, 100));
        movePct = uint32(bound(movePct, 0, 1_500)); // up to 15% in bps*10
        uint256 size = uint256(coll) * 1e12 * lev * 9 / 10;

        vm.prank(alice);
        engine.increasePosition(BTC, isLong, coll, size, isLong ? type(uint256).max : 0);

        uint256 m = uint256(movePct);
        uint256 newPrice = up ? 100_000e18 * (10_000 + m) / 10_000 : 100_000e18 * (10_000 - m) / 10_000;
        _forcePrice(BTC, newPrice);

        if (engine.isLiquidatable(alice, BTC, isLong)) {
            engine.liquidate(alice, BTC, isLong);
        } else {
            vm.prank(alice);
            engine.decreasePosition(BTC, isLong, size, 0, isLong ? 0 : type(uint256).max, alice);
        }
        assertEq(engine.reservedUsd(), 0);
        assertLe(usdc.balanceOf(address(engine)), 5); // only rounding dust (in protocol favour) left
    }

    function _cfgBig() internal pure returns (PerpEngine.MarketConfig memory c) {
        c = _cfg(100);
        c.maxOiPerSideUsd = 100_000_000e18;
    }
}
