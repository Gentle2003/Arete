import { MARKET_META, MARKET_SYMBOLS } from "../config/markets";
import { useTradeHistory, summarize } from "../hooks/useHistory";
import { useDayStats, useDeployment, useMarkets, useVaultStats } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtNum, fmtPct, fmtPrice } from "../lib/format";
import { TokenIcon } from "../components/MarketBar";
import { Logo } from "../components/Header";

const MAX_LEV: Record<string, number> = {
  BTC: 100, ETH: 100, SOL: 50, HYPE: 50, BNB: 50, XRP: 50, DOGE: 50, AVAX: 25, LINK: 25, SUI: 25, ADA: 25, LTC: 25,
};

export function Landing() {
  const dep = useDeployment();
  const { markets } = useMarkets();
  const vault = useVaultStats();
  const { data: day } = useDayStats();
  const { data: events } = useTradeHistory();
  const totals = summarize(events ?? []);
  const oi = markets.reduce((s, m) => s + m.longOi + m.shortOi, 0);
  const live = Boolean(dep);

  const ticker = MARKET_SYMBOLS.map((sym) => {
    const onChain = markets.find((m) => m.symbol === sym);
    const d = day?.[sym];
    const price = onChain?.price || d?.markPx || 0;
    const ch = d?.prevDayPx ? ((price - d.prevDayPx) / d.prevDayPx) * 100 : NaN;
    return { sym, price, ch, lev: onChain?.maxLeverage ?? MAX_LEV[sym] };
  });

  return (
    <div className="landing">
      <section className="hero">
        <img className="hero-banner" src="/banner.webp" alt="Arete — built on Elysium" />
        <div className="hero-copy">
          <div className="eyebrow">Decentralized perpetual &amp; spot exchange</div>
          <h1>
            Trade top crypto with up to <span className="gold-text">100x leverage</span>, straight from your wallet.
          </h1>
          <p className="lead">
            BTC, ETH, SOL, HYPE and eight more markets, settled on-chain on Elysium. No sign-ups and no custody:
            your collateral never leaves the protocol's contracts.
          </p>
          <div className="hero-cta">
            <a className="btn primary lg" href="#trade">Launch app</a>
            <a className="btn ghost lg" href="#earn">Earn with ALP</a>
          </div>
        </div>
      </section>

      <section className="stats-strip">
        <HeroStat label="Total trading volume" value={live ? fmtCompactUsd(totals.volume) : "—"} />
        <HeroStat label="Open interest" value={live ? fmtCompactUsd(oi) : "—"} />
        <HeroStat label="Liquidity pool (ALP)" value={live ? fmtCompactUsd(vault.aum) : "—"} />
        <HeroStat label="Total traders" value={live ? fmtNum(totals.users, 0) : "—"} />
      </section>

      <div className="ticker" aria-label="Markets">
        <div className="ticker-track">
          {[...ticker, ...ticker].map((t, i) => (
            <a key={`${t.sym}-${i}`} className="tick" href={`#trade/${t.sym}`}>
              <TokenIcon symbol={t.sym} size={20} />
              <b>{t.sym}</b>
              <span>{t.price ? fmtPrice(t.price, MARKET_META[t.sym].priceDecimals) : "—"}</span>
              <span className={t.ch >= 0 ? "pos" : "neg"}>{Number.isNaN(t.ch) ? "" : fmtPct(t.ch)}</span>
            </a>
          ))}
        </div>
      </div>

      <section className="section">
        <h2 className="section-title">Why trade on <span className="gold-text">Arete</span></h2>
        <div className="feature-grid">
          <Feature icon="⚡" title="Up to 100x leverage">
            BTC and ETH up to 100x, majors up to 50x, and the long tail up to 25x. Isolated margin per position.
          </Feature>
          <Feature icon="◈" title="Self-custodial">
            Connect any EVM wallet and trade. Positions live in open smart contracts, not on an exchange's books.
          </Feature>
          <Feature icon="◎" title="Low, transparent fees">
            0.05% to open or close on BTC and ETH, a small spread and an hourly borrow fee. Every fee is on-chain.
          </Feature>
          <Feature icon="⛨" title="Fair liquidations">
            Mark prices come from an on-chain oracle with staleness and deviation guards, so a single wick on one venue
            can't liquidate you.
          </Feature>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">One protocol, three ways to use it</h2>
        <div className="product-grid">
          <Product href="#trade" title="Perpetuals" tag="Up to 100x" cta="Trade perps">
            Go long or short on 12 markets with USDC collateral. Live chart, liquidation price and PnL as you type.
          </Product>
          <Product href="#swap" title="Spot" tag="0.30% fee" cta="Swap tokens">
            Swap WBTC, WETH, WSOL and WHYPE against USDC with multi-hop routing through on-chain pools.
          </Product>
          <Product href="#earn" title="Earn" tag="ALP" cta="Provide liquidity">
            Deposit USDC into the pool that backs every trade and collect open, close, borrow and funding fees.
          </Product>
        </div>
      </section>

      <section className="section elysium">
        <div className="elysium-copy">
          <div className="eyebrow">Built on Elysium</div>
          <h2>Fast, cheap and secured by HyperEVM</h2>
          <p className="muted">
            Elysium is Kinetiq's Arbitrum Orbit chain that settles to HyperEVM. Gas is paid in HYPE and costs a fraction
            of a cent, so you can adjust margin or close a position at any time without thinking about fees.
          </p>
          <ul className="checks">
            <li>Fast L2 blocks for responsive order execution</li>
            <li>HYPE as the gas token</li>
            <li>Settlement to HyperEVM</li>
          </ul>
        </div>
        <div className="elysium-art">
          <Logo size={220} />
        </div>
      </section>

      <section className="cta-band">
        <h2>Ready to trade?</h2>
        <p className="muted">Testnet is live. Claim test USDC from the faucet and open your first position in under a minute.</p>
        <a className="btn primary lg" href="#trade">Launch app</a>
      </section>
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

function Feature({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div className="feature">
      <div className="feature-icon">{icon}</div>
      <h3>{title}</h3>
      <p className="muted">{children}</p>
    </div>
  );
}

function Product({ href, title, tag, cta, children }: { href: string; title: string; tag: string; cta: string; children: React.ReactNode }) {
  return (
    <a className="product" href={href}>
      <div className="product-head">
        <h3>{title}</h3>
        <span className="chip">{tag}</span>
      </div>
      <p className="muted">{children}</p>
      <span className="product-cta">{cta} →</span>
    </a>
  );
}
