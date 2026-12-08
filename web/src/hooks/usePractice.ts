import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { MARKET_SYMBOLS } from "../config/markets";
import { PROTOCOL } from "../config/specs";
import { fetchCandleRange, INTERVAL_SECONDS, type Interval } from "../lib/hyperliquid";
import { useLivePrices } from "../lib/livePrices";
import * as engine from "../lib/practice";
import type { PracticeAccount, PracticeTrade, PriceRange } from "../lib/practice";
import { useDeployment, useMarkets } from "./useProtocol";

// ---------------------------------------------------------------- the practice account, saved in this browser

const KEY = "arete.practice.v1";
const CHECKED_KEY = "arete.practice.checkedAt";
const MODE_KEY = "arete.mode";

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function read(): PracticeAccount {
  try {
    const a = JSON.parse(storage()?.getItem(KEY) ?? "null") as PracticeAccount | null;
    if (a?.v === 1 && Number.isFinite(a.balance) && Array.isArray(a.positions) && Array.isArray(a.trades)) return a;
  } catch {
    // A damaged save starts a new account.
  }
  return engine.newAccount(Date.now());
}

let account = read();
const listeners = new Set<() => void>();

function write(next: PracticeAccount) {
  account = next;
  try {
    storage()?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage is full or blocked: the account lasts until the page closes.
  }
  listeners.forEach((l) => l());
}

// Another tab traded: pick up its changes.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    account = read();
    listeners.forEach((l) => l());
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const usePracticeAccount = () => useSyncExternalStore(subscribe, () => account);

/** Each action applies PerpEngine's rules to the saved account and throws the contract's reason on failure. */
export function openPractice(symbol: string, isLong: boolean, collateralUsd: number, sizeUsd: number, price: number): PracticeTrade {
  write(engine.increase(account, symbol, isLong, collateralUsd, sizeUsd, price, Date.now()));
  return account.trades[account.trades.length - 1];
}

export function closePractice(symbol: string, isLong: boolean, sizeUsd: number, price: number): PracticeTrade {
  write(engine.decrease(account, symbol, isLong, sizeUsd, price, Date.now()));
  return account.trades[account.trades.length - 1];
}

export function addPracticeMargin(symbol: string, isLong: boolean, amountUsd: number, price: number) {
  write(engine.increase(account, symbol, isLong, amountUsd, 0, price, Date.now()));
}

export function resetPractice() {
  write(engine.newAccount(Date.now()));
}

// ---------------------------------------------------------------- practice or onchain

let preferPractice = storage()?.getItem(MODE_KEY) === "practice";
const modeListeners = new Set<() => void>();
const subscribeMode = (l: () => void) => {
  modeListeners.add(l);
  return () => void modeListeners.delete(l);
};

export function setPracticeMode(on: boolean) {
  preferPractice = on;
  try {
    storage()?.setItem(MODE_KEY, on ? "practice" : "onchain");
  } catch {
    // Not saved; the choice lasts for this visit.
  }
  modeListeners.forEach((l) => l());
}

/** Practice is the only mode until Arete is deployed on the selected network; after that it is a choice. */
export function usePracticeMode() {
  const onchainAvailable = Boolean(useDeployment());
  const prefer = useSyncExternalStore(subscribeMode, () => preferPractice);
  return { practice: !onchainAvailable || prefer, onchainAvailable };
}

/** Re-renders every `ms` while enabled, for figures that age (stale prices, accruing fees). */
export function useNow(ms: number, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, enabled]);
  return now;
}

/** The markets the trade screen shows: onchain, or practice markets priced live from Hyperliquid. */
export function useTradeMarkets(enabled = true) {
  const { practice } = usePracticeMode();
  const onchain = useMarkets();
  const live = useLivePrices(enabled && practice);
  const tick = useNow(5_000, enabled && practice);
  const practiceMarkets = useMemo(
    () => MARKET_SYMBOLS.map((s) => engine.practiceMarket(s, live.mids[s] ?? 0, live.updatedAt, Math.max(tick, live.updatedAt))),
    [live, tick],
  );
  return practice
    ? { markets: practiceMarkets, isError: false, practice, connected: live.connected, updatedAt: live.updatedAt }
    : { markets: onchain.markets, isError: onchain.isError, practice, connected: true, updatedAt: 0 };
}

// ---------------------------------------------------------------- liquidations

/** A gap this long without a price check (page closed, computer asleep) is replayed from candles. */
const GAP_MS = 90_000;
const DAY_MS = 86_400_000;
let checkedAt = Number(storage()?.getItem(CHECKED_KEY)) || 0;
let checkedSaved = 0;

function markChecked(now: number) {
  checkedAt = now;
  if (now - checkedSaved < 5_000) return;
  checkedSaved = now;
  try {
    storage()?.setItem(CHECKED_KEY, String(now));
  } catch {
    // Not saved: the next visit replays a little more history than it needs to.
  }
}

/**
 * Positions whose liquidation price was crossed between `from` and `to`, from Hyperliquid candles. The keeper
 * liquidates onchain positions around the clock, so practice positions must not outlive a crash the page missed.
 */
async function rangesSince(from: number, to: number): Promise<PriceRange[]> {
  const positions = account.positions.filter((p) => p.feesFrom < to - GAP_MS);
  if (!positions.length) return [];
  const span = to - Math.max(from, Math.min(...positions.map((p) => p.feesFrom)));
  const interval: Interval = span <= 3 * DAY_MS ? "1m" : span <= 50 * DAY_MS ? "15m" : "1h";
  const step = INTERVAL_SECONDS[interval] * 1000;
  const symbols = [...new Set(positions.map((p) => p.symbol))];
  const candles = await Promise.all(symbols.map((s) => fetchCandleRange(s, interval, from - step, to)));
  return positions.flatMap((p) => {
    const start = Math.max(from, p.feesFrom);
    const cs = candles[symbols.indexOf(p.symbol)].filter((c) => c.time * 1000 + step > start);
    if (!cs.length) return [];
    return [{
      symbol: p.symbol, isLong: p.isLong, feesFrom: p.feesFrom,
      low: Math.min(...cs.map((c) => c.low)), high: Math.max(...cs.map((c) => c.high)),
    }];
  });
}

let replaying = false;

/**
 * Checks every practice position against the latest prices and liquidates the ones under their maintenance
 * margin. After a gap it first replays the missed price range. Returns the liquidations it made.
 */
export async function checkPractice(mids: Record<string, number>, pricesAt: number): Promise<PracticeTrade[]> {
  const now = Date.now();
  if (replaying || !account.positions.length || now - pricesAt > PROTOCOL.maxPriceAgeSec * 1000) return [];
  const out: PracticeTrade[] = [];
  if (checkedAt && now - checkedAt > GAP_MS) {
    replaying = true;
    try {
      const r = engine.sweepRanges(account, await rangesSince(checkedAt, now), now);
      if (r.liquidated.length) write(r.account);
      out.push(...r.liquidated);
    } catch {
      // Candles unavailable: carry on with live prices only.
    } finally {
      replaying = false;
    }
  }
  const r = engine.sweep(account, mids, Date.now());
  if (r.liquidated.length) write(r.account);
  markChecked(now);
  return [...out, ...r.liquidated];
}
