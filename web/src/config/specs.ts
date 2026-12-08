/**
 * Market parameters as listed by contracts/script/Deploy.s.sol. The app reads the live values from the
 * PerpEngine when Arete is deployed; these are only used before that (calculator, marketing copy).
 */
export type MarketSpec = { maxLeverage: number; feeBps: number; spreadBps: number; mmBps: number };

const tier = (maxLeverage: number, feeBps: number, spreadBps: number, mmBps: number): MarketSpec =>
  ({ maxLeverage, feeBps, spreadBps, mmBps });

export const MARKET_SPECS: Record<string, MarketSpec> = {
  BTC: tier(100, 5, 2, 50),
  ETH: tier(100, 5, 2, 50),
  SOL: tier(50, 6, 4, 100),
  HYPE: tier(50, 6, 4, 100),
  BNB: tier(50, 6, 4, 100),
  XRP: tier(50, 6, 4, 100),
  DOGE: tier(50, 7, 5, 100),
  AVAX: tier(25, 8, 6, 200),
  LINK: tier(25, 8, 6, 200),
  SUI: tier(25, 8, 6, 200),
  ADA: tier(25, 8, 6, 200),
  LTC: tier(25, 8, 6, 200),
};

/** Protocol rules enforced onchain (PriceOracle, LiquidityVault, PerpEngine defaults). */
export const PROTOCOL = {
  maxPriceAgeSec: 120,
  maxPriceJumpPct: 20,
  maxUtilizationPct: 80,
  lpMintFeePct: 0.1,
  lpRedeemFeePct: 0.1,
  minCollateralUsd: 2,
  liquidationRewardUsd: 1,
  spotFeePct: 0.3,
} as const;

export const DOCS_URL = "https://github.com/Gentle2003/Arete#readme";
export const GITHUB_URL = "https://github.com/Gentle2003/Arete";
export const X_URL = "https://x.com/areteonely";
/** Kinetiq's faucet for testnet HYPE, which pays gas on Elysium testnet. */
export const GAS_FAUCET_URL = "https://elysium.kinetiq.xyz/testnet-faucet";
