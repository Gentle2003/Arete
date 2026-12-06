import { useEffect, useState } from "react";
import type { Page } from "../components/Header";

export const PAGES: Page[] = ["home", "trade", "markets", "swap", "earn", "dashboard", "leaderboard"];

export type Route = { page: Page; symbol: string };

/** "/" is home, "/trade/BTC" is the BTC market, unknown paths fall back to home. */
function parse(path: string): Route {
  const [p, s] = path.replace(/^\/+|\/+$/g, "").split("/");
  const page: Page = PAGES.includes(p as Page) ? (p as Page) : "home";
  return { page, symbol: (s || "BTC").toUpperCase() };
}

export const pathFor = (page: Page, symbol?: string) =>
  page === "home" ? "/" : symbol ? `/${page}/${symbol}` : `/${page}`;

/** Turns links shared in the old format (/#trade/BTC) into the clean path, without adding a history entry. */
function upgradeHashUrl() {
  const h = window.location.hash.replace(/^#\/?/, "");
  if (h && PAGES.includes(h.split("/")[0] as Page)) {
    window.history.replaceState(null, "", `/${h === "home" ? "" : h}`);
  }
}

export function navigate(path: string) {
  if (path === window.location.pathname) return;
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

/**
 * The current route, kept in sync with the address bar. Clicks on same-site links ("/trade") are
 * handled here, so pages use plain anchors and the browser never reloads.
 */
export function useRoute(): Route {
  const [route, setRoute] = useState(() => {
    upgradeHashUrl();
    return parse(window.location.pathname);
  });

  useEffect(() => {
    const onPop = () => setRoute(parse(window.location.pathname));
    const onHash = () => {
      upgradeHashUrl();
      onPop();
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a");
      const href = a?.getAttribute("href");
      if (!a || !href || !href.startsWith("/") || href.startsWith("//") || a.target || a.hasAttribute("download")) return;
      e.preventDefault();
      navigate(href);
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, []);

  return route;
}
