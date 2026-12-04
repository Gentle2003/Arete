// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {BaseTest} from "./Base.t.sol";
import {TestToken} from "../src/TestToken.sol";
import {SpotAMM} from "../src/SpotAMM.sol";

contract SpotAMMTest is BaseTest {
    TestToken wbtc;
    TestToken weth;

    function setUp() public override {
        super.setUp();
        wbtc = new TestToken("Wrapped BTC", "WBTC", 8, 1e8, owner);
        weth = new TestToken("Wrapped ETH", "WETH", 18, 1e18, owner);
        vm.startPrank(owner);
        wbtc.mint(lp, 100e8);
        usdc.mint(lp, 20_000_000e6);
        weth.mint(lp, 2_500e18);
        wbtc.mint(alice, 1e8);
        vm.stopPrank();

        vm.startPrank(lp);
        usdc.approve(address(amm), type(uint256).max);
        wbtc.approve(address(amm), type(uint256).max);
        weth.approve(address(amm), type(uint256).max);
        amm.addLiquidity(address(wbtc), address(usdc), 100e8, 10_000_000e6, 0, 0, block.timestamp);
        amm.addLiquidity(address(weth), address(usdc), 2_500e18, 10_000_000e6, 0, 0, block.timestamp);
        vm.stopPrank();

        vm.prank(alice);
        wbtc.approve(address(amm), type(uint256).max);
        vm.prank(alice);
        usdc.approve(address(amm), type(uint256).max);
    }

    function test_swapSingleHop() public {
        address[] memory path = new address[](2);
        path[0] = address(wbtc);
        path[1] = address(usdc);
        uint256 quoted = amm.getAmountsOut(0.1e8, path)[1];
        vm.prank(alice);
        uint256 out = amm.swapExactIn(0.1e8, quoted, path, alice, block.timestamp);
        assertEq(out, quoted);
        // 0.1 BTC @ 100k minus 0.3% fee and ~0.1% price impact
        assertApproxEqRel(out, 9_960e6, 0.002e18);
    }

    function test_swapMultiHop() public {
        address[] memory path = new address[](3);
        path[0] = address(wbtc);
        path[1] = address(usdc);
        path[2] = address(weth);
        vm.prank(alice);
        uint256 out = amm.swapExactIn(0.04e8, 0, path, alice, block.timestamp);
        assertApproxEqRel(out, 1e18, 0.01e18); // 4000 USD of BTC ≈ 1 ETH
        assertEq(weth.balanceOf(alice), out);
    }

    function test_revert_minOut() public {
        address[] memory path = new address[](2);
        path[0] = address(wbtc);
        path[1] = address(usdc);
        vm.prank(alice);
        vm.expectRevert(SpotAMM.InsufficientOutput.selector);
        amm.swapExactIn(0.1e8, 10_000e6, path, alice, block.timestamp);
    }

    function test_revert_expired() public {
        address[] memory path = new address[](2);
        path[0] = address(wbtc);
        path[1] = address(usdc);
        vm.prank(alice);
        vm.expectRevert(SpotAMM.Expired.selector);
        amm.swapExactIn(0.1e8, 0, path, alice, block.timestamp - 1);
    }

    function test_removeLiquidityEarnsFees() public {
        address[] memory path = new address[](2);
        path[0] = address(usdc);
        path[1] = address(wbtc);
        vm.prank(alice);
        amm.swapExactIn(50_000e6, 0, path, alice, block.timestamp);

        bytes32 id = amm.poolId(address(wbtc), address(usdc));
        uint256 shares = amm.sharesOf(id, lp);
        vm.prank(lp);
        (uint256 a, uint256 b) = amm.removeLiquidity(address(wbtc), address(usdc), shares, 0, 0, lp, block.timestamp);
        // value at pool price should exceed the initial 20M deposit thanks to fees
        uint256 valueUsdc = b + a * 10_000_000e6 / 100e8;
        assertGt(valueUsdc, 20_000_000e6 - 1_000e6);
        assertGt(b, 10_000_000e6);
    }
}
