# Arete website review

December 2026. A UX and engineering review of areteonely.xyz against the leading perpetual DEXes, with what was changed as a result.

## How the leaders present themselves

Visited: Hyperliquid, GMX (site and app), Lighter, Veranta (formerly Avantis), dYdX, Variational, Gains Network. Aster blocks this region.

| | Hero | Proof | Explains the model | Shows the product | Trust and resources |
|---|---|---|---|---|---|
| **Hyperliquid** | "Infrastructure to House All Finance", one Trade button | Partner logos, 24h volume, OI, users | Security section, FAQ | Framed screenshot of the app | Docs, GitHub, Discord, Telegram, X, status page |
| **GMX** | "Trade [rotating] from your wallet", Trade now | Traders, OI, volume; "$125M in liquidity" | Benefit grid, "Guaranteed liquidity", FAQ on the pool | Chain list, pool cards with APR | Docs, GitHub, governance, roadmap |
| **Lighter** | "Trade [rotating] with zero fees", two buttons | Backers | Animated diagram of an order moving through the system | The diagram itself | Docs |
| **Veranta** | "Trade the Untradeable", one cinematic 3D object | "Trusted by 83,557 users", volume, trader profits | FAQ: "Who is on the other side of my trade?" | Interactive leverage calculator | Docs, Terms, Privacy |
| **dYdX** | "DeFi's Pro Trading Platform", two buttons | Lifetime volume, OI, markets | Comparison table against exchanges | Video tutorials | Fees page, API, blog |
| **Variational** | "One Account. Every Market.", Start Trading and Read Docs | Protocol stats | Three plain feature cards | Product video, live price cards | Docs in a two item nav |
| **Gains** | "Infinite markets. Maximum conviction.", Start trading and Open docs | Lifetime volume, markets, max leverage, years live | "How an order settles" in four layers, and where every fee goes | Full markets table | Docs, audits count, "zero exploits" |

What they share:

1. **One sentence says what it is.** Then facts, never mood: leverage, fees, markets, liquidity.
2. **They answer the four questions a first time visitor has:** what can I trade, who is on the other side, where do the fees go, why should I trust it.
3. **One visual idea per page.** Hyperliquid's particle wave, Veranta's gold bar, GMX's glow. Everything else is plain surfaces.
4. **One accent colour, used for actions.** Data is white; green and red mean up and down.
5. **One sans family, sentence case.** Mono is for numbers (Lighter is the exception, and it is strictly systematic).
6. **Docs in the top bar, and a real footer:** docs, GitHub, socials, terms, privacy, risk.
7. **The app is a tool, not a brochure.** GMX and Hyperliquid fit the whole trading screen in one window, with a thin footer and a tiny status light.

## What was wrong with Arete

### Critical: breaks trust or function

1. **The live site showed developer instructions to visitors.** Every app page said "Arete isn't deployed on Elysium Testnet yet. Deploy the contracts with `pnpm deploy:testnet`".
2. **The live home page looked broken.** All four stats showed "·" and the status bar said "ORACLE OFFLINE · BLOCK ·".
3. **The trade page was broken on phones.** It was laid out 669px wide on a 375px screen, so the order panel and chart were cut off.
4. **The main button on every app page did nothing.** "Connect wallet to trade", "Connect wallet to swap" and "Connect wallet" were disabled buttons.
5. **The trade screen did not fit a laptop.** At 1440×900 the trade button sat under the status bar and the page scrolled.
6. **Links shared on X showed no preview.** There was no share image or card metadata.

### Major: why it felt messy and unprofessional

7. **No grid.** The home page had five different left edges (83, 123, 143, 257 and 351px). Pages had four different widths.
8. **Type chaos.** 20 font sizes on one page, 24 elements at 8px, three font families plus Greek, and about 35 labels in spaced out uppercase mono. Nav, buttons and table headers were all shouting.
9. **Decoration competed with content.** Meander bands, gold corner brackets on every panel, Greek section letters, roman numerals, "ARETE / 01", "ΑΡΕΤΗ · TERMINAL", a blinking cursor, orbit art, spinning rings and sparks. Each one is fine. Together they read as a theme rather than a trading venue.
10. **Gold was everything:** buttons, links, labels, borders and gradient numbers. There was no hierarchy, and gold numbers sat next to green and red profit and loss.
11. **The copy was mood, not information:** "Find your next move", "Less friction. More possibility.", "A clearer picture", "Make your move".
12. **It never explained the model.** It did not say who takes the other side of a trade, how the price is set, where the fees go or what protects the pool.
13. **It never showed the product.** The hero showed the logo, and there was no preview of the terminal.
14. **No resources.** There was no docs or GitHub link and no risk page. X was the only channel.
15. **Coins were letter blobs** ("B", "E"). Every competitor uses real logos.
16. **App pages carried the full marketing footer** plus a fixed status bar.
17. **The Earn page showed no return or earnings.** A liquidity provider had nothing to judge.
18. **The phone layout had no menu.** Links were squeezed or hidden, and the status bar wrapped to three lines over the content.

### Minor

19. On Spot, the swap card hugged the left edge and rates were inverted ("1 USDC = 0.00002172 WBTC").
20. The page title never changed, and unknown URLs silently showed the home page.
21. The stylesheet had grown by overrides: duplicate rules, and radii of 2, 4, 5, 6 and 7px despite a radius token.

## What changed

See the commit for the full diff. In summary:

- **A design system.** One spacing scale on a 4px grid, radii of 6, 8 and 12px, and one container width. The UI is in sentence case IBM Plex Sans. Plex Mono is only for numbers, and Cinzel only for page and section titles. Gold is kept for primary actions and brand moments. The stylesheet was rewritten from scratch, without layers of overrides.
- **Home page rebuilt** in the order the leaders use:
  1. Hero: the rotating headline, a launch status badge, two actions and stats.
  2. Live ticker.
  3. "Built for self custody": six benefits, each with a real number.
  4. "From wallet to position in four steps", next to a "Try a trade" calculator. It uses the live price and the real fee, spread and liquidation rules, and "Open this trade" carries the numbers into the order form.
  5. Markets, with Popular and Top gainers.
  6. The pool: who pays it, the risk, and live size, ALP price and fees earned once it is live.
  7. Safeguards written into the contracts, plus a plain note that this is unaudited testnet software.
  8. FAQ, starting with "Who is on the other side of my trade?".
  9. Closing call to action and a full footer with product, resources, community and a risk notice.
- **Hero stats** show live numbers once there is real activity, and product facts before that, so a new testnet never shows "1 trader" or "·".
- **Not deployed state** is a proper "Trading opens soon" screen. The deploy commands only appear in local development, and the live site offers Elysium only.
- **Connect wallet** buttons open the wallet menu from anywhere.
- **The trade screen** fits a 1440×900 window. Tablets keep the chart and order form side by side, and phones stack them, with swipes over the chart scrolling the page.
- **App pages** use a thin status bar showing live, stale or launching soon. The marketing footer is on the home page only.
- **Phones:** a full screen menu, tables that fit the screen, empty table messages that stay in view, and the Earn deposit form placed right under the pool stats.
- **Speed:** the chart library loads only on the trade page, and libraries ship in separate files that browsers can keep cached between releases.
- **Real token logos**, page titles with the live price on the trade page, a 404 page, a canonical link, and a share image with X and Open Graph cards.

## Sources

- [Castle Labs perp DEX rankings](https://castlelabs.io/research/perp-dex-rankings)
- [Gate: Perp DEX 2026 by volume and architecture](https://www.gate.com/learn/articles/perp-dex-landscape-2026-volume-architecture-ranking)
- [CoinPerps: top decentralized perpetual exchanges](https://www.coinperps.com/top-decentralized-perpetual-exchanges)
- [Pixel Web Solutions: top perpetual DEXs by trading volume](https://www.pixelwebsolutions.com/top-perpetual-dexs-by-trading-volume/)
- [CoinLaunch: perp DEX list](https://coinlaunch.space/blog/perp-dex-list-best-perpetual-trading-platforms/)
- [hyperliquid.xyz](https://hyperliquid.xyz), [gmx.io](https://gmx.io), [lighter.xyz](https://lighter.xyz), [veranta.xyz](https://www.veranta.xyz), [dydx.xyz](https://dydx.xyz), [variational.io](https://variational.io), [gains.trade](https://gains.trade)
