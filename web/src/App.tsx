import { useEffect, useState } from "react";
import { useChainId, useChains } from "wagmi";
import { Header, type Page } from "./components/Header";
import { Toasts } from "./components/Toasts";
import { useDeployment } from "./hooks/useProtocol";
import { Trade } from "./pages/Trade";
import { Swap } from "./pages/Swap";
import { Earn } from "./pages/Earn";
import { Landing } from "./pages/Landing";
import { Dashboard } from "./pages/Dashboard";
import { Leaderboard } from "./pages/Leaderboard";
import { Markets } from "./pages/Markets";
import { Footer, StatusBar } from "./components/Footer";

const PAGES: Page[] = ["home", "trade", "markets", "swap", "earn", "dashboard", "leaderboard"];

function readHash(): { page: Page; symbol: string } {
  const [p, s] = window.location.hash.replace("#", "").split("/");
  const page: Page = PAGES.includes(p as Page) ? (p as Page) : p ? "trade" : "home";
  return { page, symbol: (s || "BTC").toUpperCase() };
}

export function App() {
  const [{ page, symbol }, setRoute] = useState(readHash);
  const dep = useDeployment();
  const chainId = useChainId();
  const chain = useChains().find((c) => c.id === chainId);

  useEffect(() => {
    const h = () => setRoute(readHash());
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);

  const navigate = (p: Page) => {
    setRoute((r) => ({ ...r, page: p }));
    window.scrollTo({ top: 0 });
  };
  const selectMarket = (s: string) => {
    window.location.hash = `trade/${s}`;
  };

  return (
    <div className="app">
      <Header page={page} onNavigate={navigate} />
      <main className={page === "home" ? "home-main" : ""}>
        {page === "home" ? (
          <Landing />
        ) : page === "markets" ? (
          <Markets />
        ) : !dep ? (
          <div className="notice">
            <h2>Arete isn't deployed on {chain?.name ?? "this network"} yet</h2>
            <p className="muted">
              Deploy the contracts with <code>pnpm deploy:testnet</code> (Elysium testnet) or <code>pnpm dev</code> (local chain),
              or switch to a network where Arete is live.
            </p>
          </div>
        ) : page === "trade" ? (
          <Trade symbol={symbol} onSelect={selectMarket} />
        ) : page === "swap" ? (
          <Swap />
        ) : page === "earn" ? (
          <Earn />
        ) : page === "dashboard" ? (
          <Dashboard onSelectMarket={selectMarket} />
        ) : (
          <Leaderboard />
        )}
      </main>
      <Footer />
      <StatusBar />
      <Toasts />
    </div>
  );
}
