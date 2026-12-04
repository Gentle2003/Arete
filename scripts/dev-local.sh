#!/usr/bin/env bash
# One-command local stack: anvil chain + contract deploy + price/liquidation keeper + web app.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .dev-logs

cleanup() { kill $(jobs -p) 2>/dev/null || true; }
trap cleanup EXIT INT TERM

if ! curl -s -X POST -H 'Content-Type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}' http://127.0.0.1:8545 >/dev/null; then
  echo "▸ starting anvil"
  anvil --auto-impersonate --chain-id 31337 --port 8545 --silent > .dev-logs/anvil.log 2>&1 &
  for _ in $(seq 1 50); do
    curl -s -X POST -H 'Content-Type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}' http://127.0.0.1:8545 >/dev/null && break
    sleep 0.2
  done
  echo "▸ deploying contracts"
  (cd contracts && forge build --silent)
  pnpm --filter keeper snapshot
  bash scripts/deploy.sh local > .dev-logs/deploy.log 2>&1 || { cat .dev-logs/deploy.log; exit 1; }
else
  echo "▸ anvil already running — reusing existing deployment"
fi

echo "▸ starting keeper (logs: .dev-logs/keeper.log)"
pnpm --filter keeper start -- --network local > .dev-logs/keeper.log 2>&1 &

echo "▸ starting web on http://localhost:5173"
pnpm --filter web dev
