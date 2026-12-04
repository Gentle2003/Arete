// Client-side mirrors of PerpEngine math, used for previews only (the contract is the source of truth).

export const BPS = 10_000;

export function execPrice(price: number, spreadBps: number, isLong: boolean, isIncrease: boolean) {
  const buying = isLong === isIncrease;
  return buying ? price * (1 + spreadBps / BPS) : price * (1 - spreadBps / BPS);
}

/** Size such that size / (collateral - openFee) == leverage. */
export function sizeForLeverage(collateralUsd: number, leverage: number, openFeeBps: number) {
  return (collateralUsd * leverage) / (1 + (leverage * openFeeBps) / BPS);
}

export function estimateLiqPrice(p: {
  isLong: boolean;
  sizeUsd: number;
  collateralUsd: number; // after open fee
  entryPrice: number; // execution price
  mmBps: number;
  closeFeeBps: number;
  spreadBps: number;
}) {
  if (!p.sizeUsd || !p.entryPrice) return 0;
  const tokens = p.sizeUsd / p.entryPrice;
  const mm = (p.sizeUsd * p.mmBps) / BPS;
  const closeFee = (p.sizeUsd * p.closeFeeBps) / BPS;
  const s = p.spreadBps / BPS;
  if (p.isLong) {
    const num = p.sizeUsd + mm + closeFee - p.collateralUsd;
    return num <= 0 ? 0 : num / (tokens * (1 - s));
  }
  const num = p.collateralUsd - closeFee + p.sizeUsd - mm;
  return num <= 0 ? 0 : num / (tokens * (1 + s));
}

/** acceptablePrice (1e18) with slippage applied in the trader-unfavourable direction. */
export function acceptablePrice(priceWad: bigint, spreadBps: number, slippageBps: number, isLong: boolean, isIncrease: boolean): bigint {
  const B = BigInt(BPS);
  const buying = isLong === isIncrease;
  const exec = buying ? (priceWad * (B + BigInt(spreadBps))) / B : (priceWad * (B - BigInt(spreadBps))) / B;
  return buying ? (exec * (B + BigInt(slippageBps))) / B : (exec * (B - BigInt(slippageBps))) / B;
}
