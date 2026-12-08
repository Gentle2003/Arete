import { useEffect } from "react";
import { Header, type Page } from "./components/Header";
import { SiteFooter, StatusBar } from "./components/Footer";
import { PracticeWatcher } from "./components/Practice";
import { ComingSoon, NotFound } from "./components/States";
import { Toasts } from "./components/Toasts";
import { ConnectProvider } from "./components/Wallet";
import { MARKET_META } from "./config/markets";
import { setPracticeMode, usePracticeAccount, usePracticeMode, useTradeMarkets } from "./hooks/usePractice";
import { useDeployment } from "./hooks/useProtocol";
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

/**
 * Tab title and canonical link for the current route. The trade title carries the live price, so this is its
 * own component: price updates re-render it alone, not the whole app.
 */
function DocumentMeta({ page, symbol }: { page: Page; symbol: string }) {
  const { markets } = useTradeMarkets(page === "trade");
  const price = page === "trade" ? markets.find((m) => m.symbol === symbol)?.price : undefined;
  const title = page === "trade"
    ? `${price ? `${fmtPrice(price, MARKET_META[symbol]?.priceDecimals)} | ` : ""}${symbol}/USD | Arete`
    : TITLES[page];

  useEffect(() => { document.title = title; }, [title]);
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (link) link.href = SITE + (page === "notfound" ? "/" : page === "trade" ? pathFor("trade", symbol) : pathFor(page));
  }, [page, symbol]);
  return null;
}

export function App() {
  const route = useRoute();
  const { page } = route;
  const symbol = MARKET_META[route.symbol] ? route.symbol : "BTC";
  const dep = useDeployment();
  const { practice } = usePracticeMode();
  const practiceOpen = usePracticeAccount().positions.length > 0;

  // "/practice" and "/practice/ETH" open the trade screen in practice mode, a link that keeps working after launch.
  useEffect(() => {
    if (!/^\/practice(\/|$)/i.test(window.location.pathname)) return;
    setPracticeMode(true);
    window.history.replaceState(null, "", pathFor("trade", symbol));
  }, [route, symbol]);

  const selectMarket = (s: string) => navigate(pathFor("trade", s));
  const site = page === "home" || page === "notfound";

  return (
    <ConnectProvider>
      <div className={`app ${site ? "is-site" : "is-app"} page-${page}`}>
        <DocumentMeta page={page} symbol={symbol} />
        <Header page={page} />
        <main>
          {page === "home" ? (
            <Landing />
          ) : page === "notfound" ? (
            <NotFound />
          ) : page === "markets" ? (
            <Markets />
          ) : page === "trade" ? (
            <Trade symbol={symbol} onSelect={selectMarket} />
          ) : !dep ? (
            <ComingSoon page={page} />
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
        {site ? <SiteFooter /> : <StatusBar practice={page === "trade" && practice} />}
        {practiceOpen && <PracticeWatcher />}
        <Toasts />
      </div>
    </ConnectProvider>
  );
}
