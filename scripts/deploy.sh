#!/usr/bin/env bash
# Usage: scripts/deploy.sh <local|elysium_testnet>
set -euo pipefail
cd "$(dirname "$0")/../contracts"
NETWORK="${1:-local}"

if [[ "$NETWORK" == "local" ]]; then
  # Anvil's first default dev account — a publicly known key that only works on a local chain.
  export DEPLOYER_PRIVATE_KEY="${DEPLOYER_PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}"
  RPC="http://127.0.0.1:8545"
else
  [[ -f ../.env ]] && set -a && source ../.env && set +a
  # Treat empty optional values as unset so forge's envOr falls back to defaults.
  for v in KEEPER_ADDRESS KEEPER_PRIVATE_KEY VAULT_SEED_USDC POOL_SEED_USD; do
    [[ -z "${!v:-}" ]] && unset "$v"
  done
  # Wallets export keys with or without the 0x prefix; forge and cast need it.
  for v in DEPLOYER_PRIVATE_KEY KEEPER_PRIVATE_KEY; do
    if [[ -n "${!v:-}" && "${!v}" != 0x* ]]; then export "$v=0x${!v}"; fi
  done
  if [[ -z "${DEPLOYER_PRIVATE_KEY:-}" ]]; then
    echo "✗ DEPLOYER_PRIVATE_KEY is not set. Add it to .env (see .env.example)." >&2
    exit 1
  fi
  : "${ELYSIUM_TESTNET_RPC:=https://testnet-rpc.elysium.kinetiq.xyz}"
  export ELYSIUM_TESTNET_RPC
  RPC="$ELYSIUM_TESTNET_RPC"
  EXPECTED_CHAIN="${EXPECTED_CHAIN_ID:-99801}"

  # Derive the keeper address from its key when only the key is given.
  if [[ -z "${KEEPER_ADDRESS:-}" && -n "${KEEPER_PRIVATE_KEY:-}" ]]; then
    export KEEPER_ADDRESS="$(cast wallet address --private-key "$KEEPER_PRIVATE_KEY")"
  fi

  # ---- preflight
  CHAIN_ID="$(cast chain-id --rpc-url "$RPC")"
  if [[ "$CHAIN_ID" != "$EXPECTED_CHAIN" ]]; then
    echo "✗ RPC reports chain $CHAIN_ID, expected $EXPECTED_CHAIN (Kinetiq Elysium testnet)." >&2
    exit 1
  fi
  DEPLOYER="$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")"
  BAL_WEI="$(cast balance "$DEPLOYER" --rpc-url "$RPC")"
  MIN_WEI="${MIN_DEPLOY_BALANCE_WEI:-50000000000000000}" # 0.05 HYPE
  echo "▸ network   Elysium testnet ($CHAIN_ID)"
  echo "▸ deployer  $DEPLOYER — $(cast from-wei "$BAL_WEI") HYPE"
  echo "▸ keeper    ${KEEPER_ADDRESS:-$DEPLOYER}"
  if python3 -c "import sys; sys.exit(0 if int('$BAL_WEI') >= int('$MIN_WEI') else 1)"; then :; else
    echo "✗ Deployer needs at least $(cast from-wei "$MIN_WEI") HYPE for gas. Fund it from the Elysium testnet faucet." >&2
    exit 1
  fi
  if [[ -f "../web/src/config/deployments/$CHAIN_ID.json" && "${FORCE:-0}" != "1" ]]; then
    echo "✗ A deployment for chain $CHAIN_ID already exists. Re-run with FORCE=1 to replace it." >&2
    exit 1
  fi
fi

forge build --silent
forge script script/Deploy.s.sol:Deploy --rpc-url "$RPC" --broadcast --slow
node ../scripts/export-abis.mjs

if [[ "$NETWORK" != "local" ]]; then
  echo
  echo "✓ Arete is deployed on chain $CHAIN_ID. Next:"
  echo "  1. Start the keeper now and keep it running: pnpm keeper:testnet"
  echo "  2. Publish the site: commit web/src/config/deployments/$CHAIN_ID.json and push it to main."
fi
