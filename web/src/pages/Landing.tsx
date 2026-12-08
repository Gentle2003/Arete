import { useEffect, useState, type ReactNode } from "react";
import {
  Activity, ArrowLeftRight, Crosshair, Gauge, Layers, Plus, Receipt, Scale, ShieldAlert, ShieldCheck, Timer, Wallet,
  type LucideIcon,
} from "lucide-react";
import { useChainId, useChains } from "wagmi";
import { MARKET_META } from "../config/markets";
import { DOCS_URL, GAS_FAUCET_URL, GITHUB_URL, MARKET_SPECS, PROTOCOL, X_URL } from "../config/specs";
import { summarize, useTradeHistory } from "../hooks/useHistory";
import { useMarketRows, type MarketRow } from "../hooks/useMarketRows";
import { useDeployment, useMarkets, useVaultStats } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtNum, fmtPct, fmtPrice, fmtUsd } from "../lib/format";
import { START_BALANCE } from "../lib/practice";
import { GithubLogo, TokenIcon, XLogo } from "../components/TokenIcon";
import { Sparkline } from "../components/Sparkline";
import { Hero3D } from "../components/landing/Hero3D";
import { TradePreview } from "../components/landing/TradePreview";

const HERO_PHRASES = ["with 100x leverage", "onchain on Elysium", "BTC, ETH and SOL", "spot and perpetuals", "12 crypto markets"];

// Figures used in the copy, taken from the market list so the page never disagrees with the contracts.
const SPECS = Object.values(MARKET_SPECS);
const MARKET_COUNT = SPECS.length;
const MAX_LEV = Math.max(...SPECS.map((s) => s.maxLeverage));
const MIN_FEE = Math.min(...SPECS.map((s) => s.feeBps)) / 100;
const MAX_FEE = Math.max(...SPECS.map((s) => s.feeBps)) / 100;
const MIN_SPREAD = Math.min(...SPECS.map((s) => s.spreadBps)) / 100;
const MAX_SPREAD = Math.max(...SPECS.map((s) => s.spreadBps)) / 100;

const FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Wallet, title: "Trade from your wallet",
    body: "There is no account to open and nothing to deposit with a company. Collateral is held by the Arete contracts and every action is a transaction you sign." },
  { icon: Crosshair, title: "Oracle priced fills",
    body: `Market orders fill at the onchain oracle price plus a fixed spread from ${MIN_SPREAD}%, so a fill never depends on order book depth.` },
  { icon: Gauge, title: `Up to ${MAX_LEV}x leverage`,
    body: "BTC and ETH up to 100x. SOL, HYPE, BNB, XRP and DOGE up to 50x. AVAX, LINK, SUI, ADA and LTC up to 25x." },
  { icon: Layers, title: "Isolated margin",
    body: "Each position has its own collateral, so a liquidation on one market never touches your other positions or your wallet." },
  { icon: Receipt, title: "Costs shown up front",
    body: `Open and close fees of ${MIN_FEE}% to ${MAX_FEE}%, the spread, the hourly borrow rate and your liquidation price are shown before you confirm.` },
  { icon: ArrowLeftRight, title: "Spot swaps",
    body: "Swap USDC for WBTC, WETH, WSOL and WHYPE in onchain pools. Pairs without a direct pool route through USDC." },
];

const FAUCET_LINK = <a className="link" href={GAS_FAUCET_URL} target="_blank" rel="noopener noreferrer">Elysium faucet</a>;

const STEPS: [string, ReactNode][] = [
  ["Connect a wallet", <>Use MetaMask, Rabby or any EVM wallet. On testnet, get free HYPE for gas from the {FAUCET_LINK}, then press Get test tokens for test USDC.</>],
  ["Choose a market and size", `Go long or short on one of ${MARKET_COUNT} markets, set your collateral and leverage, and check the liquidation price before you confirm.`],
  ["Fill at the oracle price", "Your order fills against the USDC pool at the onchain oracle price plus a small fixed spread, in a single transaction."],
  ["Close when you choose", "Close all or part of a position at any time. Your collateral and any profit are paid straight back to your wallet."],
];

const RULES: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Timer, title: "Stale prices are refused",
    body: `A trade reverts if its oracle price is more than ${PROTOCOL.maxPriceAgeSec} seconds old, so nobody trades on an outdated price.` },
  { icon: Activity, title: "Price jumps are capped",
    body: `The oracle skips any update that moves a price more than ${PROTOCOL.maxPriceJumpPct}% away from the last fresh price.` },
  { icon: Scale, title: "Pool exposure is limited",
    body: `Open positions can reserve at most ${PROTOCOL.maxUtilizationPct}% of the pool, and every market caps the open interest on each side.` },
  { icon: ShieldCheck, title: "Anyone can liquidate",
    body: `A position below its maintenance margin can be closed by anyone for a $${PROTOCOL.liquidationRewardUsd} reward. The rest of its collateral goes to the pool.` },
];

/** One line of the hero headline that slides to the next phrase every few seconds. */
function RotatingPhrase({ phrases }: { phrases: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % phrases.length), 2600);
    return () => clearInterval(t);
  }, [phrases.length]);
  return (
    <span className="rot">
      {phrases.map((p, n) => (
        <span key={p} className={`rot-item ${n === i ? "on" : n === (i - 1 + phrases.length) % phrases.length ? "out" : ""}`}
          aria-hidden={n !== i}>{p}</span>
      ))}
    </span>
  );
}

export function Landing() {
  const dep = useDeployment();
  const chainId = useChainId();
  const chain = useChains().find((c) => c.id === chainId);
  const rows = useMarketRows();
  const { markets } = useMarkets();
  const vault = useVaultStats();
  const { data: events } = useTradeHistory();
  const totals = summarize(events ?? []);
  const live = Boolean(dep);
  const oi = markets.reduce((s, m) => s + m.longOi + m.shortOi, 0);
  const utilisation = vault.poolBalance ? (vault.reserved / vault.poolBalance) * 100 : 0;

  // Activity figures only once they mean something; until then, the product's facts.
  const traction = live && (totals.users >= 100 || totals.volume >= 1_000_000);
  const heroStats: [string, string][] = traction
    ? [[fmtNum(totals.users, 0), "Traders"], [fmtCompactUsd(totals.volume), "Total volume"],
       [fmtCompactUsd(oi), "Open interest"], [fmtCompactUsd(vault.aum), "Pool liquidity"]]
    : [[String(MARKET_COUNT), "Perpetual markets"], [`${MAX_LEV}x`, "Maximum leverage"],
       [`${MIN_FEE}%`, "Lowest trading fee"], ["100%", "Of trading fees paid to the pool"]];

  return (
    <div className="landing">
      <section className="hero">
        <div className="container hero-inner">
          <Hero3D />
          <div className="hero-copy">
            <span className="badge">
              <span className={`status-dot ${live ? "ok" : "warn"}`} />
              {live ? `Live on ${chain?.name ?? "Elysium"}` : "Launching soon on Elysium testnet"}
            </span>
            <h1 className="hero-title">
              Trade <RotatingPhrase phrases={HERO_PHRASES} />
              <br />
              from your wallet
            </h1>
            <p className="hero-lead">
              Arete is an onchain exchange for crypto perpetuals and spot. You trade from your own wallet, and one shared
              USDC pool takes the other side of every position.
            </p>
            <div className="actions">
              <a className="btn primary lg" href="/trade">{live ? "Start trading" : "Practice trading"}</a>
              <a className="btn secondary lg" href="/earn">Provide liquidity</a>
            </div>
          </div>
          <dl className="hero-stats">
            {heroStats.map(([v, l]) => (
              <div key={l}><dt>{l}</dt><dd className="num">{v}</dd></div>
            ))}
          </dl>
        </div>
      </section>

      <CoinTicker rows={rows} />

      <section className="section">
        <div className="container">
          <SectionHead
            eyebrow="Why Arete"
            title="Built for self custody"
            sub="No sign up, no exchange account and no withdrawal queue. You connect a wallet, trade and close, and every step is a transaction you can verify."
          />
          <div className="feature-grid">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <article key={title} className="feature">
                <span className="feature-icon"><Icon size={20} strokeWidth={1.75} /></span>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section band">
        <div className="container">
          <SectionHead
            eyebrow="How it works"
            title="From wallet to position in four steps"
            sub="Arete prices every trade with an onchain oracle and settles it against one USDC pool, so a market can open without waiting for an order book to fill up."
          />
          <div className="how-grid">
            <ol className="steps">
              {STEPS.map(([t, b], i) => (
                <li key={t}>
                  <span className="step-n num">{i + 1}</span>
                  <div><h3>{t}</h3><p>{b}</p></div>
                </li>
              ))}
            </ol>
            <TradePreview rows={rows} />
          </div>
        </div>
      </section>

      <MarketsPreview rows={rows} />

      <section className="section band">
        <div className="container earn-split">
          <div>
            <SectionHead
              eyebrow="Earn"
              title="Earn the fees traders pay"
              sub="Deposit USDC into the Arete liquidity pool and receive ALP, a token for your share of the pool. The pool is the counterparty to every trade, so it collects every trading fee."
            />
            <ul className="points">
              <li><b>Fees from every trade.</b> Open and close fees, hourly borrow fees and net funding are paid into the pool.</li>
              <li><b>Trader losses.</b> When a position closes at a loss or is liquidated, the pool keeps the difference.</li>
              <li><b>The risk.</b> When traders profit, the pool pays them, so the ALP price can fall. Returns are not guaranteed.</li>
            </ul>
            <div className="actions">
              <a className="btn primary" href="/earn">Provide liquidity</a>
              <a className="btn ghost" href={DOCS_URL} target="_blank" rel="noopener noreferrer">Read how the pool works</a>
            </div>
          </div>
          <div className="card pool-card">
            <div className="pool-card-head">
              <TokenIcon symbol="USDC" size={36} />
              <div><b>Arete Liquidity Pool</b><span className="muted small">ALP, backed by USDC</span></div>
              <span className="badge sm"><span className={`status-dot ${live ? "ok" : "warn"}`} />{live ? "Live" : "Soon"}</span>
            </div>
            <dl className="kv-grid">
              {live ? (
                <>
                  <div><dt>Pool liquidity</dt><dd className="num">{fmtCompactUsd(vault.aum)}</dd></div>
                  <div><dt>ALP price</dt><dd className="num">{fmtUsd(vault.sharePrice, 4)}</dd></div>
                  <div><dt>Fees earned</dt><dd className="num">{fmtCompactUsd(totals.fees)}</dd></div>
                  <div><dt>Utilisation</dt><dd className="num">{fmtPct(utilisation, 1, false)}</dd></div>
                </>
              ) : (
                <>
                  <div><dt>Deposit asset</dt><dd>USDC</dd></div>
                  <div><dt>Share of trading fees</dt><dd className="num">100%</dd></div>
                  <div><dt>Deposit and withdrawal fee</dt><dd className="num">{PROTOCOL.lpMintFeePct}%</dd></div>
                  <div><dt>Maximum utilisation</dt><dd className="num">{PROTOCOL.maxUtilizationPct}%</dd></div>
                </>
              )}
            </dl>
            <p className="fine">Withdrawals are limited while open positions reserve more than {PROTOCOL.maxUtilizationPct}% of the pool.</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <SectionHead
            eyebrow="Safeguards"
            title="Rules written into the contracts"
            sub="These checks are enforced by the smart contracts on every trade, and anyone can read them in the source code."
          />
          <div className="rule-grid">
            {RULES.map(({ icon: Icon, title, body }) => (
              <article key={title} className="rule">
                <Icon size={20} strokeWidth={1.75} className="rule-icon" />
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
          <div className="note">
            <ShieldAlert size={20} strokeWidth={1.75} className="note-icon" />
            <p>
              Arete is testnet software. The contracts have not been audited yet, and the team can still adjust market
              parameters while the protocol is being tested.
            </p>
            <a className="btn secondary sm" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
              <GithubLogo size={14} /> Read the contracts
            </a>
          </div>
        </div>
      </section>

      <Faq live={live} />

      <section className="closing">
        <div className="container closing-inner">
          <h2>{live ? "Start trading on Elysium" : "Arete is coming to Elysium"}</h2>
          <p>
            {live
              ? "Connect a wallet, get free testnet HYPE for gas and test USDC, then open your first position."
              : "Practice every market today with simulated funds at live prices, and follow Arete on X to hear the moment onchain trading opens."}
          </p>
          <div className="actions center">
            <a className="btn primary lg" href="/trade">{live ? "Start trading" : "Practice trading"}</a>
            <a className="btn secondary lg" href={X_URL} target="_blank" rel="noopener noreferrer"><XLogo size={14} /> Follow on X</a>
          </div>
        </div>
      </section>
    </div>
  );
}

function SectionHead({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="section-head">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {sub && <p className="section-sub">{sub}</p>}
      </div>
      {children && <div className="section-head-aside">{children}</div>}
    </div>
  );
}

function MarketsPreview({ rows }: { rows: MarketRow[] }) {
  const [tab, setTab] = useState<"Popular" | "Top gainers">("Popular");
  const shown = tab === "Top gainers"
    ? [...rows].filter((r) => !Number.isNaN(r.change)).sort((a, b) => b.change - a.change).slice(0, 6)
    : rows.slice(0, 6);

  return (
    <section className="section">
      <div className="container">
        <SectionHead
          eyebrow="Markets"
          title={`${MARKET_COUNT} markets, one pool`}
          sub={`Every market is backed by the same USDC pool, with fees from ${MIN_FEE}% to ${MAX_FEE}% and spreads from ${MIN_SPREAD}% to ${MAX_SPREAD}%.`}
        >
          <a className="btn secondary" href="/markets">View all markets</a>
        </SectionHead>
        <div className="seg" role="tablist" aria-label="Market list">
          {(["Popular", "Top gainers"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        <div className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Market</th><th className="r">Price</th><th className="r">24h change</th>
                  <th className="r hide-md">24h trend</th><th className="r hide-sm">Max leverage</th><th className="hide-sm" />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.symbol}>
                    <td>
                      <a className="mkt" href={`/trade/${r.symbol}`}>
                        <TokenIcon symbol={r.symbol} size={28} />
                        <span><b>{r.symbol}</b><span className="muted">/USD</span><small>{r.name}</small></span>
                      </a>
                    </td>
                    <td className="r num">{fmtPrice(r.price, MARKET_META[r.symbol].priceDecimals)}</td>
                    <td className={`r num ${r.change >= 0 ? "pos" : "neg"}`}>{Number.isNaN(r.change) ? "·" : fmtPct(r.change)}</td>
                    <td className="r hide-md"><Sparkline symbol={r.symbol} /></td>
                    <td className="r num hide-sm">{r.maxLeverage}x</td>
                    <td className="r hide-sm"><a className="btn ghost sm" href={`/trade/${r.symbol}`}>Trade</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="fine">Prices are the Arete oracle price when the market is live. 24h change and trend are reference data from public markets.</p>
      </div>
    </section>
  );
}

function Faq({ live }: { live: boolean }) {
  const [open, setOpen] = useState<number | null>(0);
  const items: [string, ReactNode][] = [
    ["Who is on the other side of my trade?",
      "The Arete liquidity pool. Liquidity providers deposit USDC into one shared pool, and that pool takes the opposite side of every position. When traders lose, the pool keeps the difference. When traders win, the pool pays them."],
    ["How is the price set?",
      `A keeper posts prices from major public markets to the Arete oracle contract every few seconds. Trades fill at that onchain price plus a fixed spread, and the contracts refuse any price older than ${PROTOCOL.maxPriceAgeSec} seconds.`],
    ["What does a trade cost?",
      `An open fee and a close fee of ${MIN_FEE}% to ${MAX_FEE}% of the position size depending on the market, a fixed spread of ${MIN_SPREAD}% to ${MAX_SPREAD}%, a borrow fee of about 10% a year on the position size while it is open, and funding, which the larger side of a market pays to the smaller side.`],
    ["What can I trade?",
      "Twelve perpetual markets: BTC and ETH up to 100x, SOL, HYPE, BNB, XRP and DOGE up to 50x, and AVAX, LINK, SUI, ADA and LTC up to 25x. Spot pools pair WBTC, WETH, WSOL and WHYPE with USDC."],
    ["How does the liquidity pool earn?",
      `Every open, close and borrow fee and the net funding go to the pool, together with trader losses and the collateral left in liquidated positions after a $${PROTOCOL.liquidationRewardUsd} reward to the liquidator. The pool also pays trader profits, so returns depend on how traders perform and are not guaranteed.`],
    ["Is Arete live?",
      live
        ? <>Yes, on Elysium testnet. Testnet tokens have no value, so you can try every feature without risking real money. Get free testnet HYPE for gas from the {FAUCET_LINK}, then press Get test tokens in the app for test USDC, WBTC, WETH, WSOL and WHYPE.</>
        : "Arete is preparing to launch on Elysium testnet. Testnet tokens have no value, so anyone will be able to try every feature without risking real money. Until then, practice mode lets you trade every market with simulated funds at live prices. Follow Arete on X for the launch."],
    ["What is practice mode?",
      <>A way to try Arete without a wallet. It applies the contracts' spread, fees, leverage limits and liquidation rules to live Hyperliquid prices, with {fmtNum(START_BALANCE, 0)} practice USDC you can reset at any time. Nothing is onchain, the practice account is saved in your browser only, and funding is left out because it depends on every trader's positions. <a className="link" href="/practice">Open practice mode</a></>],
    ["What are the risks?",
      "Leverage magnifies losses, and a position that falls below its maintenance margin is liquidated and loses its collateral. Liquidity providers lose money when traders are profitable. The contracts are testnet software and have not been audited."],
  ];

  return (
    <section className="section">
      <div className="container faq">
        <div className="faq-intro">
          <span className="eyebrow">Questions</span>
          <h2>Frequently asked questions</h2>
          <p className="section-sub">
            More detail is in the <a className="link" href={DOCS_URL} target="_blank" rel="noopener noreferrer">documentation</a>, or ask
            on <a className="link" href={X_URL} target="_blank" rel="noopener noreferrer">X</a>.
          </p>
        </div>
        <div className="faq-list">
          {items.map(([q, a], i) => (
            <div key={q} className={`faq-item ${open === i ? "open" : ""}`}>
              <h3>
                <button onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} aria-controls={`faq-${i}`}>
                  <span>{q}</span>
                  <Plus size={18} className="faq-icon" aria-hidden="true" />
                </button>
              </h3>
              <div id={`faq-${i}`} className="faq-answer" hidden={open !== i}><p>{a}</p></div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Endless, seamless horizontal scroll of every listed coin. */
export function CoinTicker({ rows }: { rows: MarketRow[] }) {
  const items = rows.map((r) => (
    <a key={r.symbol} className="tick" href={`/trade/${r.symbol}`}>
      <TokenIcon symbol={r.symbol} size={20} />
      <b>{r.symbol}</b>
      <span className="num">{r.price ? fmtPrice(r.price, MARKET_META[r.symbol].priceDecimals) : "·"}</span>
      <span className={`num ${r.change >= 0 ? "pos" : "neg"}`}>{Number.isNaN(r.change) ? "" : fmtPct(r.change)}</span>
    </a>
  ));
  return (
    <div className="ticker" aria-label="Market prices">
      {/* Two identical halves; the track slides by exactly one half, so the loop has no seam. */}
      <div className="ticker-track">
        <div className="ticker-half">{items}</div>
        <div className="ticker-half" aria-hidden="true">{items}</div>
      </div>
    </div>
  );
}
