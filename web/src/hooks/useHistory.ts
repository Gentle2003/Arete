import { useQuery } from "@tanstack/react-query";
import type { Address, Hex, PublicClient } from "viem";
import { useChainId, usePublicClient } from "wagmi";
import { perpEngineAbi } from "../config/abis";
import { marketSymbol } from "../config/markets";
import { fromWad } from "../lib/format";
import { useDeployment } from "./useProtocol";

export type TradeAction = "Open" | "Increase" | "Decrease" | "Close" | "Liquidated";

export type TradeEvent = {
  id: string;
  block: bigint;
  hash: Hex;
  time?: number;
  account: Address;
  symbol: string;
  isLong: boolean;
  action: "increase" | "decrease" | "liquidate";
  sizeUsd: number;
  price: number;
  feeUsd: number;
  /** Realised PnL (decrease) or lost collateral (liquidation, negative). */
  pnlUsd: number;
  collateralUsd: number;
};

/**
 * Everything the PerpEngine has emitted since deployment, fetched incrementally from the chain.
 * There is no indexer: the logs are read straight from the RPC and cached per chain in memory.
 */
type Cache = { toBlock: bigint; events: TradeEvent[]; times: Map<bigint, number> };
const cache = new Map<string, Cache>();
const CHUNK = 50_000n;

async function load(client: PublicClient, engine: Address, fromBlock: bigint, key: string) {
  const c: Cache = cache.get(key) ?? { toBlock: fromBlock - 1n, events: [], times: new Map() };
  const head = await client.getBlockNumber();
  // A restarted local chain rewinds the head: start again.
  if (head < c.toBlock) { c.toBlock = fromBlock - 1n; c.events = []; c.times.clear(); }

  for (let start = c.toBlock + 1n; start <= head; start += CHUNK) {
    const end = start + CHUNK - 1n > head ? head : start + CHUNK - 1n;
    const logs = await client.getContractEvents({ address: engine, abi: perpEngineAbi, fromBlock: start, toBlock: end });
    for (const l of logs) {
      const base = { id: `${l.transactionHash}-${l.logIndex}`, block: l.blockNumber!, hash: l.transactionHash! };
      if (l.eventName === "PositionIncreased") {
        const a = l.args;
        c.events.push({ ...base, account: a.account!, symbol: marketSymbol(a.marketId!), isLong: a.isLong!, action: "increase" as const,
          sizeUsd: fromWad(a.sizeDeltaUsd), price: fromWad(a.price), feeUsd: fromWad(a.feeUsd), pnlUsd: 0, collateralUsd: fromWad(a.collateralDeltaUsd) });
      } else if (l.eventName === "PositionDecreased") {
        const a = l.args;
        c.events.push({ ...base, account: a.account!, symbol: marketSymbol(a.marketId!), isLong: a.isLong!, action: "decrease" as const,
          sizeUsd: fromWad(a.sizeDeltaUsd), price: fromWad(a.price), feeUsd: fromWad(a.feeUsd),
          pnlUsd: Number(a.realizedPnlUsd ?? 0n) / 1e18, collateralUsd: fromWad(a.amountOutUsd) });
      } else if (l.eventName === "PositionLiquidated") {
        const a = l.args;
        c.events.push({ ...base, account: a.account!, symbol: marketSymbol(a.marketId!), isLong: a.isLong!, action: "liquidate" as const,
          sizeUsd: fromWad(a.sizeUsd), price: fromWad(a.price), feeUsd: fromWad(a.rewardUsd),
          pnlUsd: -fromWad(a.collateralUsd), collateralUsd: fromWad(a.collateralUsd) });
      }
    }
    c.toBlock = end;
  }

  // Timestamps for the most recent events only (one block read each, cached).
  const recent = c.events.slice(-60).map((e) => e.block).filter((b) => !c.times.has(b));
  await Promise.all(
    [...new Set(recent)].map(async (b) => {
      const blk = await client.getBlock({ blockNumber: b });
      c.times.set(b, Number(blk.timestamp));
    }),
  );
  for (const e of c.events) e.time = c.times.get(e.block);

  cache.set(key, c);
  return [...c.events];
}

export function useTradeHistory() {
  const dep = useDeployment();
  const chainId = useChainId();
  const client = usePublicClient();
  return useQuery({
    queryKey: ["tradeHistory", chainId, dep?.engine],
    queryFn: () => load(client as PublicClient, dep!.engine, BigInt(dep!.deployedAtBlock ?? 0), `${chainId}:${dep!.engine}`),
    enabled: Boolean(dep && client),
    refetchInterval: 6_000,
    staleTime: 3_000,
  });
}

/** Lifetime totals derived from the event log. */
export function summarize(events: TradeEvent[]) {
  let volume = 0, fees = 0, liquidations = 0, trades = 0;
  const users = new Set<string>();
  for (const e of events) {
    if (e.action !== "liquidate") { volume += e.sizeUsd; trades++; }
    else liquidations++;
    fees += e.action === "liquidate" ? 0 : e.feeUsd;
    users.add(e.account.toLowerCase());
  }
  return { volume, fees, liquidations, trades, users: users.size };
}

export type LeaderRow = { account: Address; pnl: number; volume: number; trades: number; wins: number; closes: number; liquidations: number };

export function leaderboard(events: TradeEvent[]): LeaderRow[] {
  const m = new Map<string, LeaderRow>();
  for (const e of events) {
    const k = e.account.toLowerCase();
    const r = m.get(k) ?? { account: e.account, pnl: 0, volume: 0, trades: 0, wins: 0, closes: 0, liquidations: 0 };
    if (e.action === "liquidate") { r.pnl += e.pnlUsd; r.liquidations++; r.closes++; }
    else {
      r.volume += e.sizeUsd; r.trades++; r.pnl -= e.feeUsd;
      if (e.action === "decrease") { r.pnl += e.pnlUsd; r.closes++; if (e.pnlUsd > 0) r.wins++; }
    }
    m.set(k, r);
  }
  return [...m.values()];
}
