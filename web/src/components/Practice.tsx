import { useEffect, useState } from "react";
import { MARKET_META } from "../config/markets";
import { checkPractice, resetPractice, setPracticeMode, usePracticeAccount, usePracticeMode } from "../hooks/usePractice";
import type { Market } from "../hooks/useProtocol";
import { useToasts } from "../hooks/useTx";
import { fmtPrice, fmtUsd } from "../lib/format";
import { useLivePrices } from "../lib/livePrices";
import { accountValue, START_BALANCE } from "../lib/practice";

/** The strip across the top of the trade screen in practice mode: what it is, the account, and the way out. */
export function PracticeBanner({ markets }: { markets: Market[] }) {
  const account = usePracticeAccount();
  const { onchainAvailable } = usePracticeMode();
  const { push } = useToasts();
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4_000);
    return () => clearTimeout(t);
  }, [confirming]);

  const prices = Object.fromEntries(markets.map((m) => [m.symbol, m.price]));
  const value = accountValue(account, prices, Date.now());
  const pnl = value - START_BALANCE;

  const reset = () => {
    if (!confirming) return setConfirming(true);
    resetPractice();
    setConfirming(false);
    push({ title: "Practice account reset", body: `Your practice balance is back to ${fmtUsd(START_BALANCE)}.`, kind: "success" });
  };

  return (
    <div className="practice-banner" role="note">
      <div className="pb-copy">
        <span className="pb-title"><span className="status-dot gold" /> Practice mode</span>
        <span className="pb-text">Simulated trades at live Hyperliquid prices. Nothing is onchain.</span>
      </div>
      <dl className="pb-stats">
        <div><dt>Balance</dt><dd className="num">{fmtUsd(account.balance)}</dd></div>
        <div><dt>Account value</dt><dd className="num">{fmtUsd(value)}</dd></div>
        <div><dt>PnL</dt><dd className={`num ${pnl > 0.005 ? "pos" : pnl < -0.005 ? "neg" : ""}`}>{fmtUsd(pnl)}</dd></div>
      </dl>
      <div className="pb-actions">
        <button className={`btn sm ${confirming ? "warn" : "ghost"}`} onClick={reset} title={`Close everything and start again with ${fmtUsd(START_BALANCE)}`}>
          {confirming ? "Confirm reset" : "Reset"}
        </button>
        {onchainAvailable && <button className="btn secondary sm" onClick={() => setPracticeMode(false)}>Trade onchain</button>}
      </div>
    </div>
  );
}

/**
 * Liquidates practice positions as the keeper would onchain, on every price update, on any page.
 * Mounted only while the practice account has open positions.
 */
export function PracticeWatcher() {
  const live = useLivePrices();
  const { push } = useToasts();

  useEffect(() => {
    if (!live.updatedAt) return;
    void checkPractice(live.mids, live.updatedAt).then((trades) => {
      for (const t of trades) {
        push({
          title: `${t.symbol} ${t.isLong ? "long" : "short"} liquidated`,
          body: `Practice position closed at ${fmtPrice(t.price, MARKET_META[t.symbol]?.priceDecimals)}. Its ${fmtUsd(t.collateralUsd)} of collateral is lost, as it would be onchain.`,
          kind: "error",
        });
      }
    });
  }, [live, push]);

  return null;
}
