// Practice mode: PerpEngine's trading rules, run in the browser against live Hyperliquid mid prices (the feed
// the keeper pushes onchain). Every function here returns a new account and never touches a chain. Funding is
// left out: it depends on every trader's open positions, which one browser cannot know.

import { marketKey } from "../config/markets";
import { MARKET_SPECS, PROTOCOL } from "../config/specs";
import type { Market } from "../hooks/useProtocol";
import { toWadNumber } from "./format";
import { BPS, execPrice } from "./perp";

export const START_BALANCE = 10_000;
const MAX_TRADES = 200;

/** PerpEngine's borrow rate as Deploy.s.sol sets it: about 10% a year on position size. */
const BORROW_RATE_WAD = 3_170_979_198n;
const BORROW_PER_MS = Number(BORROW_RATE_WAD) / 1e18 / 1000;

export type PracticePosition = {
  symbol: string;
  isLong: boolean;
  sizeUsd: number;
  sizeTokens: number;
  collateralUsd: number;
  /** Borrow fees accrue from this time (ms). Every change to the position settles them, as onchain. */
  feesFrom: number;
  openedAt: number;
};

/** The same fields as an onchain trade event, so one table can show both. */
export type PracticeTrade = {
  id: string;
  /** Unix seconds. */
  time: number;
  symbol: string;
  isLong: boolean;
  action: "increase" | "decrease" | "liquidate";
  sizeUsd: number;
  price: number;
  feeUsd: number;
  /** Realised PnL before fees (decrease) or lost collateral (liquidation, negative). */
  pnlUsd: number;
  collateralUsd: number;
};

export type PracticeAccount = {
  v: 1;
  balance: number;
  positions: PracticePosition[];
  trades: PracticeTrade[];
  startedAt: number;
};

export const ERR = {
  stale: "Price is stale, try again shortly",
  balance: "Not enough practice USDC",
  collateral: `Collateral too low (minimum $${PROTOCOL.minCollateralUsd} after fees)`,
  leverage: "Leverage above the market maximum",
  liquidatable: "Position would be liquidatable",
  none: "No open position",
} as const;

export const newAccount = (now: number): PracticeAccount =>
  ({ v: 1, balance: START_BALANCE, positions: [], trades: [], startedAt: now });

/** A market as the trade screens expect it, with the parameters the contracts list (see MARKET_SPECS). */
export function practiceMarket(symbol: string, price: number, updatedAtMs: number, nowMs: number): Market {
  const s = MARKET_SPECS[symbol];
  return {
    id: marketKey(symbol),
    symbol,
    price,
    priceWad: price ? toWadNumber(price) : 0n,
    updatedAt: Math.floor(updatedAtMs / 1000),
    stale: !price || nowMs - updatedAtMs > PROTOCOL.maxPriceAgeSec * 1000,
    maxLeverage: s.maxLeverage,
    openFeeBps: s.feeBps,
    closeFeeBps: s.feeBps,
    spreadBps: s.spreadBps,
    mmBps: s.mmBps,
    enabled: true,
    borrowRatePerSec: BORROW_RATE_WAD,
    fundingRatePerSec: 0n,
    longOi: 0,
    shortOi: 0,
    maxOi: Number.POSITIVE_INFINITY,
  };
}

function spec(symbol: string) {
  const s = MARKET_SPECS[symbol];
  if (!s) throw new Error("Unknown market");
  return s;
}

const find = (a: PracticeAccount, symbol: string, isLong: boolean) =>
  a.positions.find((p) => p.symbol === symbol && p.isLong === isLong);

export const pendingFees = (p: PracticePosition, now: number) => p.sizeUsd * BORROW_PER_MS * Math.max(0, now - p.feesFrom);

/** PnL of the whole position at an exit price (spread applied), capped at its size like the contract. */
function pnlAt(p: PracticePosition, exit: number) {
  const value = p.sizeTokens * exit;
  return Math.min(p.isLong ? value - p.sizeUsd : p.sizeUsd - value, p.sizeUsd);
}

/** Equity left after closing everything at `price` with `fees` owed: PerpEngine._remainingUsd. */
function remaining(p: PracticePosition, price: number, fees: number) {
  const s = spec(p.symbol);
  return p.collateralUsd - fees - (p.sizeUsd * s.feeBps) / BPS + pnlAt(p, execPrice(price, s.spreadBps, p.isLong, false));
}

const maintenance = (p: PracticePosition) => (p.sizeUsd * spec(p.symbol).mmBps) / BPS;

export const isLiquidatable = (p: PracticePosition, price: number, now: number) =>
  remaining(p, price, pendingFees(p, now)) < maintenance(p);

/** PerpEngine._liquidationPrice: the oracle price at which equity falls to the maintenance margin. */
export function liquidationPrice(p: PracticePosition, now: number) {
  const s = spec(p.symbol);
  const fees = pendingFees(p, now);
  const closeFee = (p.sizeUsd * s.feeBps) / BPS;
  const mm = maintenance(p);
  if (p.isLong) {
    const num = p.sizeUsd + mm + fees + closeFee - p.collateralUsd;
    return num <= 0 ? 0 : num / (p.sizeTokens * (1 - s.spreadBps / BPS));
  }
  const num = p.collateralUsd - fees - closeFee + p.sizeUsd - mm;
  return num <= 0 ? 0 : num / (p.sizeTokens * (1 + s.spreadBps / BPS));
}

export type PracticeView = {
  position: PracticePosition;
  entryPrice: number;
  pnlUsd: number;
  pendingFeesUsd: number;
  liquidationPrice: number;
  leverage: number;
  /** What closing it all now would return, after fees. */
  closeValueUsd: number;
};

export function viewOf(p: PracticePosition, price: number, now: number): PracticeView {
  const s = spec(p.symbol);
  const fees = pendingFees(p, now);
  const equity = p.collateralUsd - fees;
  return {
    position: p,
    entryPrice: p.sizeUsd / p.sizeTokens,
    pnlUsd: price ? pnlAt(p, execPrice(price, s.spreadBps, p.isLong, false)) : 0,
    pendingFeesUsd: fees,
    liquidationPrice: liquidationPrice(p, now),
    leverage: equity > 0 ? p.sizeUsd / equity : Number.POSITIVE_INFINITY,
    closeValueUsd: price ? Math.max(0, remaining(p, price, fees)) : p.collateralUsd,
  };
}

/** Free balance plus what every open position would return if closed now. */
export function accountValue(a: PracticeAccount, prices: Record<string, number>, now: number) {
  return a.positions.reduce((sum, p) => sum + viewOf(p, prices[p.symbol] ?? 0, now).closeValueUsd, a.balance);
}

let seq = 0;
function withTrade(a: PracticeAccount, t: Omit<PracticeTrade, "id" | "time">, now: number): PracticeTrade[] {
  const id = `${now.toString(36)}-${(seq++).toString(36)}`;
  return [...a.trades, { ...t, id, time: Math.floor(now / 1000) }].slice(-MAX_TRADES);
}

/** Open, increase or add collateral to a position (sizeDeltaUsd 0): PerpEngine.increasePosition. */
export function increase(
  a: PracticeAccount, symbol: string, isLong: boolean, collateralUsd: number, sizeDeltaUsd: number, price: number, now: number,
): PracticeAccount {
  const s = spec(symbol);
  if (!(price > 0)) throw new Error(ERR.stale);
  if (!(collateralUsd > 0) && !(sizeDeltaUsd > 0)) throw new Error("Enter an amount");
  if (collateralUsd > a.balance + 1e-9) throw new Error(ERR.balance);
  const prev = find(a, symbol, isLong);
  if (!prev && !(sizeDeltaUsd > 0)) throw new Error(ERR.none);

  const exec = execPrice(price, s.spreadBps, isLong, true);
  const fees = prev ? pendingFees(prev, now) : 0;
  const openFee = (sizeDeltaUsd * s.feeBps) / BPS;
  const next: PracticePosition = {
    symbol,
    isLong,
    sizeUsd: (prev?.sizeUsd ?? 0) + sizeDeltaUsd,
    sizeTokens: (prev?.sizeTokens ?? 0) + sizeDeltaUsd / exec,
    collateralUsd: (prev?.collateralUsd ?? 0) + collateralUsd - fees - openFee,
    feesFrom: now,
    openedAt: prev?.openedAt ?? now,
  };
  if (next.collateralUsd < PROTOCOL.minCollateralUsd) throw new Error(ERR.collateral);
  if (next.sizeUsd > next.collateralUsd * s.maxLeverage) throw new Error(ERR.leverage);
  if (remaining(next, price, 0) < maintenance(next)) throw new Error(ERR.liquidatable);

  return {
    ...a,
    balance: Math.max(0, a.balance - collateralUsd),
    positions: prev ? a.positions.map((p) => (p === prev ? next : p)) : [...a.positions, next],
    trades: withTrade(a, { symbol, isLong, action: "increase", sizeUsd: sizeDeltaUsd, price: exec, feeUsd: openFee, pnlUsd: 0, collateralUsd }, now),
  };
}

/**
 * Close all or part of a position: PerpEngine.decreasePosition with no collateral withdrawn, so a partial
 * close keeps its realised PnL in the position and a full close pays everything left to the balance.
 */
export function decrease(a: PracticeAccount, symbol: string, isLong: boolean, sizeDeltaUsd: number, price: number, now: number): PracticeAccount {
  const pos = find(a, symbol, isLong);
  if (!pos) throw new Error(ERR.none);
  if (!(price > 0)) throw new Error(ERR.stale);
  if (!(sizeDeltaUsd > 0)) throw new Error("Enter an amount");
  const s = spec(symbol);
  const full = sizeDeltaUsd >= pos.sizeUsd * (1 - 1e-9);
  const size = full ? pos.sizeUsd : sizeDeltaUsd;

  const exec = execPrice(price, s.spreadBps, isLong, false);
  const fees = pendingFees(pos, now);
  const closeFee = (size * s.feeBps) / BPS;
  const tokens = full ? pos.sizeTokens : (pos.sizeTokens * size) / pos.sizeUsd;
  const value = tokens * exec;
  const realized = Math.min(isLong ? value - size : size - value, size);
  const left = pos.collateralUsd - fees - closeFee + realized;
  if (left < 0) throw new Error(ERR.liquidatable);

  let positions = a.positions.filter((p) => p !== pos);
  if (!full) {
    const next: PracticePosition = { ...pos, sizeUsd: pos.sizeUsd - size, sizeTokens: pos.sizeTokens - tokens, collateralUsd: left, feesFrom: now };
    if (next.collateralUsd < PROTOCOL.minCollateralUsd) throw new Error(ERR.collateral);
    if (next.sizeUsd > next.collateralUsd * s.maxLeverage) throw new Error(ERR.leverage);
    if (remaining(next, price, 0) < maintenance(next)) throw new Error(ERR.liquidatable);
    positions = a.positions.map((p) => (p === pos ? next : p));
  }
  return {
    ...a,
    balance: a.balance + (full ? left : 0),
    positions,
    trades: withTrade(a, { symbol, isLong, action: "decrease", sizeUsd: size, price: exec, feeUsd: closeFee, pnlUsd: realized, collateralUsd: full ? left : 0 }, now),
  };
}

/** PerpEngine.liquidate: the position closes and its collateral is lost (a $1 reward goes to the liquidator). */
function liquidate(a: PracticeAccount, pos: PracticePosition, price: number, now: number) {
  const left = remaining(pos, price, pendingFees(pos, now));
  const reward = Math.min(PROTOCOL.liquidationRewardUsd, Math.max(left, 0), pos.collateralUsd);
  const trade: Omit<PracticeTrade, "id" | "time"> = {
    symbol: pos.symbol, isLong: pos.isLong, action: "liquidate", sizeUsd: pos.sizeUsd, price,
    feeUsd: reward, pnlUsd: -pos.collateralUsd, collateralUsd: pos.collateralUsd,
  };
  const trades = withTrade(a, trade, now);
  return { account: { ...a, positions: a.positions.filter((p) => p !== pos), trades }, trade: trades[trades.length - 1] };
}

/** Liquidates every position below its maintenance margin at these prices, as the keeper does onchain. */
export function sweep(a: PracticeAccount, prices: Record<string, number>, now: number) {
  let account = a;
  const liquidated: PracticeTrade[] = [];
  for (const p of a.positions) {
    const price = prices[p.symbol];
    if (!(price > 0) || !isLiquidatable(p, price, now)) continue;
    const r = liquidate(account, p, price, now);
    account = r.account;
    liquidated.push(r.trade);
  }
  return { account, liquidated };
}

/** The lowest and highest price a market reached while the page was closed, for one position. */
export type PriceRange = { symbol: string; isLong: boolean; feesFrom: number; low: number; high: number };

/** Liquidates positions whose liquidation price was crossed while the page was closed, at that price. */
export function sweepRanges(a: PracticeAccount, ranges: PriceRange[], now: number) {
  let account = a;
  const liquidated: PracticeTrade[] = [];
  for (const r of ranges) {
    const p = find(account, r.symbol, r.isLong);
    // Skip a position that changed since the range was measured.
    if (!p || p.feesFrom !== r.feesFrom) continue;
    const liq = liquidationPrice(p, now);
    if (!(liq > 0) || (p.isLong ? r.low > liq : r.high < liq)) continue;
    const out = liquidate(account, p, liq, now);
    account = out.account;
    liquidated.push(out.trade);
  }
  return { account, liquidated };
}
