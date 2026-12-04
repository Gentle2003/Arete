// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {TestToken} from "../src/TestToken.sol";
import {PriceOracle} from "../src/PriceOracle.sol";
import {LiquidityVault} from "../src/LiquidityVault.sol";
import {PerpEngine} from "../src/PerpEngine.sol";
import {SpotAMM} from "../src/SpotAMM.sol";

/// @notice Deploys the full Arete stack (testnet tokens, oracle, vault, perp engine, spot AMM), lists
///         markets, seeds liquidity and writes addresses to ../web/src/config/deployments/<chainId>.json.
///
/// Initial oracle prices come from deployments/initial-prices.json (written by `pnpm keeper snapshot`)
/// with hard-coded fallbacks.
contract Deploy is Script {
    struct MarketSpec {
        string symbol;
        uint16 maxLeverage;
        uint16 feeBps;
        uint16 spreadBps;
        uint16 mmBps;
        uint256 maxOi;
        uint256 fallbackPrice;
    }

    struct SpotSpec {
        string symbol;
        string name;
        uint8 decimals;
        string priceKey;
        uint256 faucet;
    }

    PriceOracle oracle;
    TestToken usdc;
    string pricesJson;
    bool havePrices;

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address keeper = vm.envOr("KEEPER_ADDRESS", deployer);
        uint256 vaultSeed = vm.envOr("VAULT_SEED_USDC", uint256(5_000_000)) * 1e6;
        uint256 poolSeedUsd = vm.envOr("POOL_SEED_USD", uint256(2_000_000));

        string memory pricesPath = "deployments/initial-prices.json";
        if (vm.exists(pricesPath)) {
            pricesJson = vm.readFile(pricesPath);
            havePrices = true;
        }

        MarketSpec[] memory markets = _markets();

        vm.startBroadcast(pk);

        usdc = new TestToken("Arete Test USDC", "USDC", 6, 10_000e6, deployer);
        oracle = new PriceOracle(deployer);
        LiquidityVault vault = new LiquidityVault(usdc, deployer);
        PerpEngine engine = new PerpEngine(usdc, vault, oracle, deployer);
        SpotAMM amm = new SpotAMM();

        vault.setEngine(address(engine));
        oracle.setKeeper(keeper, true);
        if (keeper != deployer) oracle.setKeeper(deployer, true);

        // Oracle prices first so markets and pools can be seeded consistently.
        bytes32[] memory ids = new bytes32[](markets.length);
        uint256[] memory prices = new uint256[](markets.length);
        for (uint256 i; i < markets.length; ++i) {
            ids[i] = _key(markets[i].symbol);
            prices[i] = _price(markets[i].symbol, markets[i].fallbackPrice);
        }
        oracle.setPrices(ids, prices);

        for (uint256 i; i < markets.length; ++i) {
            MarketSpec memory m = markets[i];
            engine.listMarket(
                ids[i],
                PerpEngine.MarketConfig({
                    maxLeverage: m.maxLeverage,
                    openFeeBps: m.feeBps,
                    closeFeeBps: m.feeBps,
                    spreadBps: m.spreadBps,
                    maintenanceMarginBps: m.mmBps,
                    enabled: true,
                    borrowRatePerSec: 3_170_979_198, // ~10% APR on size
                    fundingFactorPerSec: 15_854_895_991, // ~50% APR at 100% skew
                    maxOiPerSideUsd: m.maxOi
                })
            );
        }

        // Seed LP vault.
        usdc.mint(deployer, vaultSeed + poolSeedUsd * 1e6 * 10);
        usdc.approve(address(vault), type(uint256).max);
        vault.deposit(vaultSeed, 0);

        // Spot tokens + USDC pools.
        SpotSpec[] memory spots = _spots();
        address[] memory spotAddrs = new address[](spots.length);
        usdc.approve(address(amm), type(uint256).max);
        for (uint256 i; i < spots.length; ++i) {
            SpotSpec memory s = spots[i];
            TestToken t = new TestToken(s.name, s.symbol, s.decimals, s.faucet, deployer);
            spotAddrs[i] = address(t);
            uint256 px = prices[_indexOf(markets, s.priceKey)];
            uint256 tokenAmt = poolSeedUsd * 1e18 * (10 ** s.decimals) / px;
            t.mint(deployer, tokenAmt);
            t.approve(address(amm), type(uint256).max);
            amm.addLiquidity(address(t), address(usdc), tokenAmt, poolSeedUsd * 1e6, 0, 0, block.timestamp + 1 hours);
        }

        vm.stopBroadcast();

        // ---- write deployment file for the web app + keeper
        string memory obj = "deployment";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeUint(obj, "deployedAtBlock", block.number);
        vm.serializeAddress(obj, "usdc", address(usdc));
        vm.serializeAddress(obj, "oracle", address(oracle));
        vm.serializeAddress(obj, "vault", address(vault));
        vm.serializeAddress(obj, "engine", address(engine));
        vm.serializeAddress(obj, "amm", address(amm));
        string memory tokensObj = "tokens";
        string memory tokensJson;
        for (uint256 i; i < spots.length; ++i) {
            tokensJson = vm.serializeAddress(tokensObj, spots[i].symbol, spotAddrs[i]);
        }
        string memory out = vm.serializeString(obj, "spotTokens", tokensJson);

        string memory path = string.concat("../web/src/config/deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(out, path);
        console2.log("Deployment written to", path);
        console2.log("PerpEngine:", address(engine));
    }

    // ------------------------------------------------------------------ specs

    function _markets() internal pure returns (MarketSpec[] memory m) {
        m = new MarketSpec[](12);
        m[0] = MarketSpec("BTC", 100, 5, 2, 50, 2_000_000e18, 95_000e18);
        m[1] = MarketSpec("ETH", 100, 5, 2, 50, 2_000_000e18, 3_500e18);
        m[2] = MarketSpec("SOL", 50, 6, 4, 100, 1_000_000e18, 200e18);
        m[3] = MarketSpec("HYPE", 50, 6, 4, 100, 1_000_000e18, 40e18);
        m[4] = MarketSpec("BNB", 50, 6, 4, 100, 750_000e18, 900e18);
        m[5] = MarketSpec("XRP", 50, 6, 4, 100, 750_000e18, 2.5e18);
        m[6] = MarketSpec("DOGE", 50, 7, 5, 100, 500_000e18, 0.3e18);
        m[7] = MarketSpec("AVAX", 25, 8, 6, 200, 300_000e18, 35e18);
        m[8] = MarketSpec("LINK", 25, 8, 6, 200, 300_000e18, 20e18);
        m[9] = MarketSpec("SUI", 25, 8, 6, 200, 300_000e18, 3.5e18);
        m[10] = MarketSpec("ADA", 25, 8, 6, 200, 300_000e18, 0.8e18);
        m[11] = MarketSpec("LTC", 25, 8, 6, 200, 300_000e18, 100e18);
    }

    function _spots() internal pure returns (SpotSpec[] memory s) {
        s = new SpotSpec[](4);
        s[0] = SpotSpec("WBTC", "Arete Test Wrapped BTC", 8, "BTC", 0.05e8);
        s[1] = SpotSpec("WETH", "Arete Test Wrapped ETH", 18, "ETH", 1e18);
        s[2] = SpotSpec("WSOL", "Arete Test Wrapped SOL", 9, "SOL", 20e9);
        s[3] = SpotSpec("WHYPE", "Arete Test Wrapped HYPE", 18, "HYPE", 100e18);
    }

    function _key(string memory symbol) internal pure returns (bytes32) {
        return bytes32(bytes(symbol));
    }

    function _price(string memory symbol, uint256 fallbackPrice) internal view returns (uint256) {
        if (!havePrices) return fallbackPrice;
        string memory k = string.concat(".", symbol);
        if (!vm.keyExistsJson(pricesJson, k)) return fallbackPrice;
        return vm.parseJsonUint(pricesJson, k);
    }

    function _indexOf(MarketSpec[] memory m, string memory symbol) internal pure returns (uint256) {
        for (uint256 i; i < m.length; ++i) {
            if (keccak256(bytes(m[i].symbol)) == keccak256(bytes(symbol))) return i;
        }
        revert("unknown market");
    }
}
