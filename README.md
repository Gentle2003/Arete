# Arete — perpetual & spot DEX on Elysium

On-chain perpetuals and spot trading on **Elysium** (Kinetiq's Arbitrum Orbit L2 that settles to HyperEVM; gas is HYPE).
You trade BTC, ETH, SOL, HYPE and 8 more top assets with up to 100x leverage, straight from your own wallet.

```
contracts/   Solidity (Foundry): oracle, LP vault, perp engine, spot AMM, testnet tokens
keeper/      Node service: pushes oracle prices, liquidates under-margined positions
web/         React + wagmi/viem trading app (Perpetuals · Spot · Earn)
scripts/     deploy + local dev orchestration
```

## How it works

| Contract | Role |
|---|---|
| `PriceOracle` | Keeper-pushed USD prices (1e18). Reads revert when a price is older than 120 s. Per-update jumps above 20% are rejected. |
| `LiquidityVault` (ALP) | USDC pool that is the counterparty to every perp. LPs earn open/close, borrow and funding fees plus trader losses, and pay trader profits. Withdrawals are blocked if they would push utilisation over 80%. |
| `PerpEngine` | Long/short positions with isolated USDC collateral. Size is in USD and tracked in index tokens, so average entry is exact. It also handles borrow fees, skew-based funding (the majority side pays), slippage-protected market orders at oracle ± spread, per-side OI caps and permissionless liquidation with a keeper reward. Profit per position is capped at its size, which is what the pool reserves. |
| `SpotAMM` | Constant-product (x·y=k) pools in a single contract with multi-hop routing (e.g. WBTC → USDC → WSOL) and a 0.30% LP fee. |
| `TestToken` | Testnet USDC/WBTC/WETH/WSOL/WHYPE with a 1-hour-cooldown public faucet. |

Markets (`script/Deploy.s.sol`): BTC & ETH 100x · SOL, HYPE, BNB, XRP, DOGE 50x · AVAX, LINK, SUI, ADA, LTC 25x.

## Practice mode

Until Arete is deployed on the selected network, the trade screen runs in practice mode. After launch it stays one click away in the order form, and `/practice` opens it directly. It applies `PerpEngine`'s rules in the browser (spread, open and close fees, borrow fee, leverage limits, maintenance margin and liquidation) to live Hyperliquid mid prices: the same `allMids` request the keeper makes, polled every 2 seconds. Each browser gets 10,000 practice USDC, saved in localStorage and resettable. Positions are liquidated as the keeper would liquidate them, including for price drops that happened while the page was closed, which are replayed from Hyperliquid candles. Funding is not simulated, because it depends on every trader's open positions.

The engine is `web/src/lib/practice.ts`, the account, mode and liquidation checks are in `web/src/hooks/usePractice.ts`, and the price feed is `web/src/lib/livePrices.ts`.

## Run locally (one command)

Requires Foundry, Node 20+ and pnpm.

```bash
pnpm install
```

```bash
pnpm dev
```

This starts anvil, deploys everything at live prices, starts the keeper and serves http://localhost:5173.
Pick **Connect wallet → Dev wallet (local chain)**, then **Faucet**. The dev wallet needs no key because anvil runs with `--auto-impersonate`.
Logs are in `.dev-logs/`.

## Deploy to Elysium testnet (chain 99801)

1. Create a new wallet used only for testnet and put its private key in `.env` as `DEPLOYER_PRIVATE_KEY` (run `cp .env.example .env` first if there is no `.env`). The key works with or without the `0x` prefix. Optionally add a second new wallet as `KEEPER_PRIVATE_KEY` for the keeper.
2. Get testnet HYPE for gas from the [Elysium faucet](https://elysium.kinetiq.xyz/testnet-faucet), or bridge it from HyperEVM testnet with the [Elysium bridge](https://elysium.kinetiq.xyz/testnet-bridge). The deployer needs at least 0.05 HYPE, and the keeper spends about 0.38 HYPE a day (see the notes).
3. Deploy:

```bash
pnpm deploy:testnet
```

4. Start the keeper right away and keep it running:

```bash
pnpm keeper:testnet
```

5. Publish: the deploy writes `web/src/config/deployments/99801.json`. Commit it and push to `main`; Vercel rebuilds the site, which then switches from "Trading opens soon" to live trading.

Notes:
- **Gas:** a full deploy is about 18.6M gas, roughly 0.002 HYPE at the current 0.1 gwei. Elysium currently charges no parent chain data fee. The script still refuses to run below 0.05 HYPE.
- **Keeper gas:** one price update for all 12 markets is about 131k gas, so the default 3 second interval costs about 0.38 HYPE a day. Set `PRICE_INTERVAL_MS` in `.env` to post less often (10000 costs about 0.11 HYPE a day). The keeper logs its balance and how many days it has left when it starts and then every hour.
- **Preflight:** the script checks the RPC really is chain 99801, the deployer balance, and that it won't overwrite an existing deployment (`FORCE=1` to replace it with new, empty contracts at new addresses).
- **Keep the keeper running.** Prices expire after 120 s, so trading and LP actions pause whenever the keeper is down. Run it on an always-on host (pm2, systemd, a container) for anything beyond a demo.
- The deploy has been rehearsed against a fork of Elysium testnet: all contracts deployed and a 20x BTC long opened successfully.

## Tests

```bash
pnpm contracts:test
```

The suite covers opening and closing positions, leverage, slippage and OI caps, liquidation and its price, borrow and funding accrual, vault AUM, the utilisation lock, stale or deviating oracle prices, AMM swaps and fees, and a fuzz test showing the engine stays solvent.

## Before mainnet (not done yet)

- **Oracle:** move from a single keeper to signed multi-source prices (e.g. Pyth/RedStone/Stork if available on Elysium) and two-step keeper-executed orders to stop latency front-running.
- **Orders:** limit, TP/SL and trigger orders (an order book plus a keeper executor).
- **Risk:** price-impact fees scaled by OI skew, per-account caps, ADL, insurance fund and protocol fee split.
- **Audit**, admin multisig with timelock, pause guardian, and real USDC and bridged assets instead of `TestToken`.
- **Spot:** arbitrage keeper or oracle-anchored pricing so pool prices track the market.
