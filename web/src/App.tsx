import { useEffect } from "react";
import { Header, type Page } from "./components/Header";
import { SiteFooter, StatusBar } from "./components/Footer";
import { ComingSoon, NotFound } from "./components/States";
import { Toasts } from "./components/Toasts";
import { ConnectProvider } from "./components/Wallet";
import { MARKET_META } from "./config/markets";
import { useDeployment, useMarkets } from "./hooks/useProtocol";
import { fmtPrice } from "./lib/format";
import { navigate, pathFor, useRoute } from "./lib/router";
import { Dashboard } from "./pages/Dashboard";
import { Earn } from "./pages/Earn";
import { Landing } from "./pages/Landing";
import { Leaderboard } from "./pages/Leaderboard";
import { Markets } from "./pages/Markets";
import { Swap } from "./pages/Swap";
import { Trade } from "./pages/Trade";

const SITE = "https://www.areteonely.xyz";

const TITLES: Record<Page, string> = {
  home: "Arete | Perpetuals and spot on Elysium",
  trade: "Trade | Arete",
  markets: "Markets | Arete",
  swap: "Spot | Arete",
  earn: "Earn | Arete",
  dashboard: "Dashboard | Arete",
  leaderboard: "Leaderboard | Arete",
  notfound: "Page not found | Arete",
};

/** Tab title and canonical link for the current route. The trade title carries the live price. */
function useDocumentMeta(page: Page, symbol: string) {
  const { markets } = useMarkets();
  const price = page === "trade" ? markets.find((m) => m.symbol === symbol)?.price : undefined;
  const title = page === "trade"
    ? `${price ? `${fmtPrice(price, MARKET_META[symbol]?.priceDecimals)} | ` : ""}${symbol}/USD | Arete`
    : TITLES[page];

  useEffect(() => { document.title = title; }, [title]);
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (link) link.href = SITE + (page === "notfound" ? "/" : page === "trade" ? pathFor("trade", symbol) : pathFor(page));
  }, [page, symbol]);
}

export function App() {
  const route = useRoute();
  const { page } = route;
  const symbol = MARKET_META[route.symbol] ? route.symbol : "BTC";
  const dep = useDeployment();
  useDocumentMeta(page, symbol);

  const selectMarket = (s: string) => navigate(pathFor("trade", s));
  const site = page === "home" || page === "notfound";

  return (
    <ConnectProvider>
      <div className={`app ${site ? "is-site" : "is-app"} page-${page}`}>
        <Header page={page} />
        <main>
          {page === "home" ? (
            <Landing />
          ) : page === "notfound" ? (
            <NotFound />
          ) : page === "markets" ? (
            <Markets />
          ) : !dep ? (
            <ComingSoon page={page} />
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
        {site ? <SiteFooter /> : <StatusBar />}
        <Toasts />
      </div>
    </ConnectProvider>
  );
}
