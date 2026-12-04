import { hexToString, stringToHex, type Hex } from "viem";

export type MarketMeta = {
  symbol: string;
  name: string;
  color: string;
  /** decimals to show for prices */
  priceDecimals: number;
};

export const MARKET_META: Record<string, MarketMeta> = {
  BTC: { symbol: "BTC", name: "Bitcoin", color: "#F7931A", priceDecimals: 1 },
  ETH: { symbol: "ETH", name: "Ethereum", color: "#8A92B2", priceDecimals: 2 },
  SOL: { symbol: "SOL", name: "Solana", color: "#14F195", priceDecimals: 3 },
  HYPE: { symbol: "HYPE", name: "Hyperliquid", color: "#97FCE4", priceDecimals: 3 },
  BNB: { symbol: "BNB", name: "BNB", color: "#F3BA2F", priceDecimals: 2 },
  XRP: { symbol: "XRP", name: "XRP", color: "#B4BCC8", priceDecimals: 4 },
  DOGE: { symbol: "DOGE", name: "Dogecoin", color: "#C2A633", priceDecimals: 5 },
  AVAX: { symbol: "AVAX", name: "Avalanche", color: "#E84142", priceDecimals: 3 },
  LINK: { symbol: "LINK", name: "Chainlink", color: "#2A5ADA", priceDecimals: 3 },
  SUI: { symbol: "SUI", name: "Sui", color: "#6FBCF0", priceDecimals: 4 },
  ADA: { symbol: "ADA", name: "Cardano", color: "#3468D1", priceDecimals: 4 },
  LTC: { symbol: "LTC", name: "Litecoin", color: "#A6A9AA", priceDecimals: 2 },
};

export const MARKET_SYMBOLS = Object.keys(MARKET_META);

export const marketKey = (symbol: string): Hex => stringToHex(symbol, { size: 32 });
export const marketSymbol = (id: Hex): string => hexToString(id, { size: 32 }).replace(/\0/g, "");
