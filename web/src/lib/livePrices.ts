// Live mid prices for Arete's markets from Hyperliquid's public API: the same request the keeper makes before it
// pushes prices onchain. One shared poller serves every component; it starts with the first subscriber and stops
// a little after the last one leaves. (Hyperliquid's allMids websocket sends only every ten seconds or so, slower
// than the keeper's onchain updates, so polling is the closer match.)

import { useSyncExternalStore } from "react";
import { MARKET_SYMBOLS } from "../config/markets";

const INFO_URL = "https://api.hyperliquid.xyz/info";
const POLL_MS = 2_000;

export type LivePrices = {
  mids: Record<string, number>;
  /** When the last successful update arrived (ms), 0 before the first. */
  updatedAt: number;
  connected: boolean;
};

const EMPTY: LivePrices = { mids: {}, updatedAt: 0, connected: false };
let snapshot: LivePrices = EMPTY;
const listeners = new Set<() => void>();

let users = 0;
let inFlight = false;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let stopTimer: ReturnType<typeof setTimeout> | undefined;

function set(next: Partial<LivePrices>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((l) => l());
}

async function poll() {
  if (inFlight) return;
  inFlight = true;
  try {
    const res = await fetch(INFO_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "allMids" }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`price API ${res.status}`);
    const raw = (await res.json()) as Record<string, string>;
    const mids = { ...snapshot.mids };
    for (const s of MARKET_SYMBOLS) {
      const v = Number(raw[s]);
      if (v > 0) mids[s] = v;
    }
    set({ mids, updatedAt: Date.now(), connected: true });
  } catch {
    // Keep the last prices; they turn stale after two minutes, as onchain.
    if (snapshot.connected) set({ connected: false });
  } finally {
    inFlight = false;
  }
}

function start() {
  clearTimeout(stopTimer);
  if (pollTimer) return;
  void poll();
  pollTimer = setInterval(poll, POLL_MS);
}

function stop() {
  // Pages remount on navigation, and React mounts effects twice in development: keep polling briefly.
  clearTimeout(stopTimer);
  stopTimer = setTimeout(() => {
    if (users) return;
    clearInterval(pollTimer);
    pollTimer = undefined;
  }, 10_000);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (users++ === 0) start();
  return () => {
    listeners.delete(listener);
    if (--users === 0) stop();
  };
}

const noSubscribe = () => () => {};
const getSnapshot = () => snapshot;
const getEmpty = () => EMPTY;

/** Live mids for every Arete market. Pass enabled=false to skip polling. */
export function useLivePrices(enabled = true): LivePrices {
  return useSyncExternalStore(enabled ? subscribe : noSubscribe, enabled ? getSnapshot : getEmpty);
}
