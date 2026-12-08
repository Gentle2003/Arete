import { useChainId, useChains } from "wagmi";
import { X_URL } from "../config/specs";
import { Logo, type Page } from "./Header";
import { XLogo } from "./TokenIcon";

const OPENING: Partial<Record<Page, string>> = {
  trade: "Trading opens soon",
  swap: "Spot swaps open soon",
  earn: "The liquidity pool opens soon",
  dashboard: "The dashboard opens soon",
  leaderboard: "The leaderboard opens soon",
};

/** Shown on app pages while the contracts are not deployed on the selected network. */
export function ComingSoon({ page }: { page: Page }) {
  const chainId = useChainId();
  const chain = useChains().find((c) => c.id === chainId);
  return (
    <section className="state">
      <Logo size={56} />
      <span className="badge"><span className="status-dot warn" /> Launching on {chain?.name ?? "Elysium"}</span>
      <h1>{OPENING[page] ?? "Opening soon"}</h1>
      <p>
        Arete is being deployed to Elysium testnet. Until it goes live you can practice trading every market with
        simulated funds at live prices, and the launch will be announced on X.
      </p>
      <div className="state-actions">
        <a className="btn primary" href="/trade">Practice trading</a>
        <a className="btn secondary" href={X_URL} target="_blank" rel="noopener noreferrer"><XLogo size={13} /> Follow on X</a>
      </div>
      {import.meta.env.DEV && (
        <p className="dev-note">
          Developer note: start a local chain with <code>pnpm dev</code>, or deploy with <code>pnpm deploy:testnet</code>.
        </p>
      )}
    </section>
  );
}

export function NotFound() {
  return (
    <section className="state">
      <span className="state-code">404</span>
      <h1>Page not found</h1>
      <p>The link may be out of date, or the page has moved.</p>
      <div className="state-actions">
        <a className="btn primary" href="/">Go to the home page</a>
        <a className="btn secondary" href="/markets">Browse markets</a>
      </div>
    </section>
  );
}
