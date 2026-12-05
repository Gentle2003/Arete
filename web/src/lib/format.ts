import { formatUnits, parseUnits } from "viem";

export const WAD = 10n ** 18n;

export const fromWad = (v: bigint | undefined): number => (v === undefined ? 0 : Number(formatUnits(v, 18)));
export const fromUnits = (v: bigint | undefined, decimals: number): number =>
  v === undefined ? 0 : Number(formatUnits(v, decimals));

/** Parse user input safely; returns 0n for empty/invalid. */
export function safeParse(value: string, decimals: number): bigint {
  const v = value.trim();
  if (!v || !/^\d*\.?\d*$/.test(v) || v === ".") return 0n;
  const [i, f = ""] = v.split(".");
  try {
    return parseUnits(`${i || "0"}.${f.slice(0, decimals) || "0"}`, decimals);
  } catch {
    return 0n;
  }
}

export const toWadNumber = (n: number): bigint => safeParse(n.toFixed(18), 18);

export function fmtNum(n: number, maxDp = 2, minDp = 0): string {
  if (!Number.isFinite(n)) return "·";
  return n.toLocaleString("en-US", { maximumFractionDigits: maxDp, minimumFractionDigits: minDp });
}

export function fmtUsd(n: number, dp = 2): string {
  if (!Number.isFinite(n)) return "·";
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: dp })}`;
}

export function fmtCompactUsd(n: number): string {
  if (!Number.isFinite(n)) return "·";
  return `$${Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n)}`;
}

export function fmtPrice(n: number, dp?: number): string {
  if (!Number.isFinite(n) || n === 0) return "·";
  const d = dp ?? (n >= 1000 ? 1 : n >= 10 ? 3 : n >= 1 ? 4 : 6);
  return n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
}

export function fmtPct(n: number, dp = 2, signed = true): string {
  if (!Number.isFinite(n)) return "·";
  return `${signed && n > 0 ? "+" : ""}${n.toFixed(dp)}%`;
}

export const shortAddr = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");

/** Funding/borrow per-second 1e18 rate → % per hour. */
export const ratePerSecToPctHour = (r: bigint) => (Number(r) / 1e18) * 3600 * 100;
