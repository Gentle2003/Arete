import { useEffect, useState, type ReactNode } from "react";
import { MARKET_META } from "../config/markets";
import { summarize, useTradeHistory } from "../hooks/useHistory";
import { useMarketRows, type MarketRow } from "../hooks/useMarketRows";
import { useDeployment, useMarkets, useVaultStats } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtNum, fmtPct, fmtPrice } from "../lib/format";
import { TokenIcon } from "../components/MarketBar";
import { Sparkline } from "../components/Sparkline";
import { Hero3D } from "../components/landing/Hero3D";

const HERO_PHRASES = ["with 100x leverage", "onchain on Elysium", "BTC, ETH and SOL", "spot and perpetuals", "12 crypto markets"];

/** One line of the hero headline that slides to the next phrase every few seconds. */
function RotatingPhrase({ phrases }: { phrases: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % phrases.length), 2600);
    return () => clearInterval(t);
  }, [phrases.length]);
  return (
    <span className="rot" aria-live="polite">
      {phrases.map((p, n) => (
        <span key={p} className={`rot-item ${n === i ? "on" : n === (i - 1 + phrases.length) % phrases.length ? "out" : ""}`}
          aria-hidden={n !== i}>{p}</span>
      ))}
    </span>
  );
}

const FAQ: [string, string][] = [
  ["What is Arete?",
    "Arete is an onchain spot and perpetual exchange on Elysium. You trade from your own wallet, and a shared USDC pool takes the other side of every perpetual trade."],
  ["What can I trade?",
    "Twelve perpetual markets: BTC and ETH up to 100x; SOL, HYPE, BNB, XRP and DOGE up to 50x; AVAX, LINK, SUI, ADA and LTC up to 25x. Spot pools cover WBTC, WETH, WSOL and WHYPE against USDC."],
  ["How does the USDC pool work?",
    "Liquidity providers deposit USDC and receive ALP. The pool earns open, close, borrow and funding fees and absorbs trader losses, and it pays trader profits. Returns are not guaranteed."],
  ["Is this live?",
    "Arete runs on Elysium testnet. Claim test USDC from the faucet in the app and every order, deposit and swap is a real onchain transaction with test tokens."],
];

export function Landing() {
  const dep = useDeployment();
  const rows = useMarketRows();
  const { markets } = useMarkets();
  const vault = useVaultStats();
  const { data: events } = useTradeHistory();
  const totals = summarize(events ?? []);
  const oi = markets.reduce((s, m) => s + m.longOi + m.shortOi, 0);
  const live = Boolean(dep);
  const [tab, setTab] = useState<"Popular" | "Gainers">("Popular");
  const [faq, setFaq] = useState<number | null>(0);

  const featured = tab === "Gainers"
    ? [...rows].filter((r) => !Number.isNaN(r.change)).sort((a, b) => b.change - a.change).slice(0, 5)
    : rows.slice(0, 5);

  return (
    <div className="landing">
      <section className="hero container">
        <Hero3D />
        <h1 className="hero-title">
          Trade <RotatingPhrase phrases={HERO_PHRASES} />
          <br />
          from your wallet
        </h1>
        <div className="hero-bottom">
          <div className="hero-action">
            <a className="btn primary lg" href="#trade">Start trading</a>
            <p className="hero-sub">
              Onchain spot and perpetual exchange on Elysium. Self custody, shared USDC liquidity and low fees.
            </p>
          </div>
          <div className="hero-stats">
            <HeroStat label="Traders" value={live ? fmtNum(totals.users, 0) : "·"} />
            <HeroStat label="Open interest" value={live ? fmtCompactUsd(oi) : "·"} />
            <HeroStat label="Total volume" value={live ? fmtCompactUsd(totals.volume) : "·"} />
            <HeroStat label="Liquidity pool" value={live ? fmtCompactUsd(vault.aum) : "·"} />
          </div>
        </div>
      </section>

      <CoinTicker rows={rows} />

      <section className="container section" id="markets-preview">
        <div className="section-top">
          <div>
            <SectionLabel n="Α">THE OPPORTUNITY</SectionLabel>
            <h2>Find your next move.</h2>
          </div>
          <a className="text-link" href="#markets">Explore all markets</a>
        </div>
        <div className="seg">
          {(["Popular", "Gainers"] as const).map((t) => (
            <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        <div className="panel table-wrap">
          <table className="market-table">
            <thead>
              <tr><th>Market</th><th>Price</th><th>24h change</th><th className="spark-col">24h trend</th><th>Leverage</th><th /></tr>
            </thead>
            <tbody>
              {featured.map((r) => (
                <tr key={r.symbol}>
                  <td>
                    <span className="mkt-cell"><TokenIcon symbol={r.symbol} size={26} />
                      <span><b>{r.symbol}</b><span className="muted"> / USD</span><div className="muted sm">{r.name}</div></span>
                    </span>
                  </td>
                  <td className="num">{fmtPrice(r.price, MARKET_META[r.symbol].priceDecimals)}</td>
                  <td className={`num ${r.change >= 0 ? "pos" : "neg"}`}>{Number.isNaN(r.change) ? "·" : fmtPct(r.change)}</td>
                  <td className="spark-col"><Sparkline symbol={r.symbol} /></td>
                  <td><span className="chip">Up to {r.maxLeverage}x</span></td>
                  <td className="right"><a className="text-link" href={`#trade/${r.symbol}`}>Trade</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="features-band">
        <div className="container section">
          <SectionLabel n="Β">BUILT DIFFERENT</SectionLabel>
          <div className="features-heading">
            <h2>Less friction.<br /><span className="muted">More possibility.</span></h2>
            <p className="muted">A trading terminal built around you. Not the other way around.</p>
          </div>
          <div className="feature-grid">
            <Feature n="Ι" tag="CONTROL" title={<>Your wallet.<br />Your keys.</>} href="#trade" cta="Explore trading">
              Trade directly from your own wallet. Collateral sits in open smart contracts, never on an exchange's books.
            </Feature>
            <Feature n="ΙΙ" tag="FLEXIBILITY" title={<>One platform.<br />Every perspective.</>} href="#markets" cta="Find your market">
              Go spot. Go long. Go short. Twelve perpetual markets with up to 100x leverage and isolated margin.
            </Feature>
            <Feature n="ΙΙΙ" tag="PARTICIPATION" title={<>Put your USDC<br />to work.</>} href="#earn" cta="Explore the pool">
              Provide liquidity to the pool behind every trade and earn a share of open, close, borrow and funding fees.
            </Feature>
          </div>
        </div>
      </section>

      <section className="container section liquidity-section">
        <div className="liquidity-art" aria-hidden="true">
          <div className="vault-orbit orbit-one" />
          <div className="vault-orbit orbit-two" />
          <div className="vault-core">
            <TokenIcon symbol="USDC" size={54} />
            <span>USDC</span>
            <small>THE LIQUIDITY LAYER</small>
          </div>
          <span className="orbit-label orbit-label-top">SPOT</span>
          <span className="orbit-label orbit-label-bottom">PERPETUALS</span>
        </div>
        <div className="liquidity-copy">
          <SectionLabel n="Γ">A SHARED FOUNDATION</SectionLabel>
          <h2>Behind every move,<br />there's liquidity.</h2>
          <p className="muted">
            A USDC pool at the heart of Arete. Provide liquidity, support the markets and take part in pool earnings.
          </p>
          {live && (
            <div className="liq-live">
              <div><small>Pool value</small><b>{fmtCompactUsd(vault.aum)}</b></div>
              <div><small>ALP price</small><b>${fmtNum(vault.sharePrice, 4, 4)}</b></div>
            </div>
          )}
          <a className="btn primary lg" href="#earn">Explore liquidity</a>
          <span className="muted xs">Providing liquidity involves risk. Returns are not guaranteed.</span>
        </div>
      </section>

      <section className="container section faq-section">
        <div>
          <SectionLabel n="Δ">GOOD TO KNOW</SectionLabel>
          <h2>A clearer picture.</h2>
          <p className="muted">A few things before your next move.</p>
        </div>
        <div className="faq-list">
          {FAQ.map(([q, a], i) => (
            <div key={q} className={`faq-item ${faq === i ? "open" : ""}`}>
              <button onClick={() => setFaq(faq === i ? null : i)} aria-expanded={faq === i}>
                <span><span className="faq-n">{String(i + 1).padStart(2, "0")}</span>{q}</span>
                <span className="faq-caret">▾</span>
              </button>
              {faq === i && <p className="muted">{a}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="container closing-cta">
        <div>
          <SectionLabel n="Ω">YOUR NEXT CHAPTER</SectionLabel>
          <h2>Make your move.</h2>
          <p className="muted">A new standard of onchain trading.</p>
        </div>
        <a className="closing-arrow" href="#trade" aria-label="Open the trading terminal">↗</a>
      </section>
    </div>
  );
}

/** Endless, seamless horizontal scroll of every listed coin. */
export function CoinTicker({ rows }: { rows: MarketRow[] }) {
  const items = rows.map((r) => (
    <a key={r.symbol} className="tick" href={`#trade/${r.symbol}`}>
      <TokenIcon symbol={r.symbol} size={22} />
      <b>{r.symbol}</b>
      <span className="muted">/ USD</span>
      <span className="num">{r.price ? fmtPrice(r.price, MARKET_META[r.symbol].priceDecimals) : "·"}</span>
      <span className={`num ${r.change >= 0 ? "pos" : "neg"}`}>{Number.isNaN(r.change) ? "" : fmtPct(r.change)}</span>
      <span className="tick-sep">◆</span>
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

export function SectionLabel({ n, children }: { n: string; children: ReactNode }) {
  return (
    <div className="section-label">
      <span className="sl-n">{n}</span>
      {children}
    </div>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="hero-stat">
      <div className="hero-stat-value">{value}</div>
      <div className="muted">{label}</div>
    </div>
  );
}

function Feature({ n, tag, title, href, cta, children }: { n: string; tag: string; title: ReactNode; href: string; cta: string; children: ReactNode }) {
  return (
    <article className="feature">
      <div className="feature-index"><span className="feature-n">{n}</span> / {tag}</div>
      <h3>{title}</h3>
      <p className="muted">{children}</p>
      <a className="text-link" href={href}>{cta}</a>
    </article>
  );
}
