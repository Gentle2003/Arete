import { parseUnits } from "viem";
import { MARKET_SYMBOLS } from "../../web/src/config/markets.ts";

const HL_INFO = "https://api.hyperliquid.xyz/info";

/** Mid prices (USD, decimal strings) for all supported markets from Hyperliquid's public API. */
export async function fetchMids(): Promise<Record<string, string>> {
  const res = await fetch(HL_INFO, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "allMids" }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`price API ${res.status}`);
  const all = (await res.json()) as Record<string, string>;
  const out: Record<string, string> = {};
  for (const s of MARKET_SYMBOLS) if (all[s]) out[s] = all[s];
  return out;
}

/** Convert a decimal USD string to the oracle's 1e18 fixed-point format. */
export function toWad(price: string): bigint {
  // trim to 18 decimals max
  const [i, f = ""] = price.split(".");
  return parseUnits(`${i}.${f.slice(0, 18) || "0"}`, 18);
}
