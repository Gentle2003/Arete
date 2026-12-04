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

1. `cp .env.example .env` and set `DEPLOYER_PRIVATE_KEY` (optionally a separate `KEEPER_PRIVATE_KEY` + `KEEPER_ADDRESS`).
2. Fund the deployer with testnet HYPE (Elysium faucet / bridge from HyperEVM testnet).
3. Deploy:

```bash
pnpm deploy:testnet
```

4. Run the keeper:

```bash
pnpm keeper:testnet
```

The deploy writes `web/src/config/deployments/99801.json`, which the app picks up automatically. Build with `pnpm --filter web build` and host `web/dist` anywhere static.

Notes:
- **Gas:** a full deploy is about 18.6M gas, roughly 0.004 HYPE at 0.2 gwei. The script refuses to run below 0.05 HYPE to leave room for Orbit L1 data fees and keeper transactions.
- **Preflight:** the script checks the RPC really is chain 99801, the deployer balance, and that it won't overwrite an existing deployment (`FORCE=1` to replace).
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
