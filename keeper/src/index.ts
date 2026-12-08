/**
 * Arete keeper: pushes oracle prices and liquidates under-margined positions.
 *
 *   pnpm keeper:local      # against anvil (uses anvil's well-known dev account #0)
 *   pnpm keeper:testnet    # against Elysium testnet (needs KEEPER_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY in .env)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, formatEther, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { elysiumTestnet, localChain } from "../../web/src/config/chains.ts";
import { marketKey, marketSymbol } from "../../web/src/config/markets.ts";
import { perpEngineAbi, priceOracleAbi } from "../../web/src/config/abis.ts";
import { fetchMids, toWad } from "./prices.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const network = args[args.indexOf("--network") + 1] ?? "local";

const ANVIL_KEY_0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // public anvil dev key
/** Gas one setPrices call for all 12 markets uses, measured on a local chain, plus a little headroom. */
const GAS_PER_UPDATE = 135_000n;

function loadEnv() {
  const p = join(root, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    // Accept KEY="value" too, the way the deploy script's shell reads the same file.
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}

/** Wallets export keys with or without the 0x prefix; viem needs it. */
const withPrefix = (k: string | undefined): Hex | undefined => (k ? (k.startsWith("0x") ? (k as Hex) : `0x${k}`) : undefined);

const chain = network === "local" ? localChain : elysiumTestnet;
if (network !== "local") loadEnv();
// Read after .env is loaded so it can be set there. Empty or tiny values fall back to safe ones,
// because every update costs gas.
const PRICE_INTERVAL_MS = Math.max(1_000, Math.round(Number(process.env.PRICE_INTERVAL_MS) || 3_000));
const rpc = network === "local" ? "http://127.0.0.1:8545" : process.env.ELYSIUM_TESTNET_RPC || chain.rpcUrls.default.http[0];
const key = network === "local" ? ANVIL_KEY_0 : withPrefix(process.env.KEEPER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY);
if (!key) throw new Error("Set KEEPER_PRIVATE_KEY (or DEPLOYER_PRIVATE_KEY) in .env");

const depPath = join(root, `web/src/config/deployments/${chain.id}.json`);
if (!existsSync(depPath)) throw new Error(`No deployment at ${depPath}. Run the deploy first.`);
const dep = JSON.parse(readFileSync(depPath, "utf8")) as { oracle: Hex; engine: Hex };

const account = privateKeyToAccount(key);
const pub = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ chain, transport: http(rpc), account });

let simulated: Record<string, number> | null = null;

async function getPrices(): Promise<Record<string, string>> {
  try {
    const mids = await fetchMids();
    simulated = null;
    return mids;
  } catch (e) {
    // Offline dev fallback: random walk from the last on-chain prices.
    if (network !== "local") throw e;
    if (!simulated) {
      simulated = {};
      const markets = await pub.readContract({ address: dep.engine, abi: perpEngineAbi, functionName: "getMarkets" });
      for (const m of markets) simulated[marketSymbol(m.id)] = Number(m.price) / 1e18;
      console.warn("keeper: price API unreachable, using simulated prices");
    }
    for (const s of Object.keys(simulated)) simulated[s] *= 1 + (Math.random() - 0.5) * 0.002;
    return Object.fromEntries(Object.entries(simulated).map(([s, p]) => [s, p.toPrecision(10)]));
  }
}

async function pushPrices() {
  const mids = await getPrices();
  const symbols = Object.keys(mids);
  const hash = await wallet.writeContract({
    address: dep.oracle,
    abi: priceOracleAbi,
    functionName: "setPrices",
    args: [symbols.map(marketKey), symbols.map((s) => toWad(mids[s]))],
  });
  const rcpt = await pub.waitForTransactionReceipt({ hash });
  if (rcpt.status !== "success") console.error("keeper: setPrices reverted", hash);
}

async function liquidateUnderwater() {
  const count = await pub.readContract({ address: dep.engine, abi: perpEngineAbi, functionName: "openPositionCount" });
  for (let offset = 0n; offset < count; offset += 200n) {
    const keys = await pub.readContract({
      address: dep.engine, abi: perpEngineAbi, functionName: "openPositionKeys", args: [offset, 200n],
    });
    for (const k of keys) {
      const [acct, marketId, isLong] = await pub.readContract({
        address: dep.engine, abi: perpEngineAbi, functionName: "positionMeta", args: [k],
      });
      const liq = await pub.readContract({
        address: dep.engine, abi: perpEngineAbi, functionName: "isLiquidatable", args: [acct, marketId, isLong],
      }).catch(() => false);
      if (!liq) continue;
      try {
        const hash = await wallet.writeContract({
          address: dep.engine, abi: perpEngineAbi, functionName: "liquidate", args: [acct, marketId, isLong],
        });
        await pub.waitForTransactionReceipt({ hash });
        console.log(`keeper: liquidated ${acct} ${marketSymbol(marketId)} ${isLong ? "LONG" : "SHORT"}`);
      } catch (e) {
        console.error("keeper: liquidation failed", (e as Error).message.split("\n")[0]);
      }
    }
  }
}

/** Logs the keeper's gas balance and roughly how long it lasts. Trading pauses if the keeper runs dry. */
async function logGasRunway() {
  const [balance, gasPrice] = await Promise.all([pub.getBalance({ address: account.address }), pub.getGasPrice()]);
  const perDay = (86_400_000n / BigInt(PRICE_INTERVAL_MS)) * GAS_PER_UPDATE * gasPrice;
  const days = perDay > 0n ? Number((balance * 10n) / perDay) / 10 : Infinity;
  const line = `keeper: ${Number(formatEther(balance)).toFixed(4)} ${chain.nativeCurrency.symbol} left, about ${days} days of price updates`;
  if (days < 1) console.warn(`${line}. Top up ${account.address} or trading will pause when it runs out.`);
  else console.log(line);
}

const isKeeper = await pub.readContract({ address: dep.oracle, abi: priceOracleAbi, functionName: "isKeeper", args: [account.address] });
if (!isKeeper) throw new Error(`${account.address} is not an authorised oracle keeper`);
console.log(`keeper: ${account.address} on ${chain.name} (${chain.id}), every ${PRICE_INTERVAL_MS}ms`);
await logGasRunway().catch(() => {});

let ticks = 0;
const ticksPerHour = Math.max(1, Math.round(3_600_000 / PRICE_INTERVAL_MS));
for (;;) {
  const started = Date.now();
  try {
    await pushPrices();
    await liquidateUnderwater();
    if (++ticks % 20 === 0) console.log(`keeper: ${ticks} ticks ok`);
    if (ticks % ticksPerHour === 0) await logGasRunway().catch(() => {});
  } catch (e) {
    console.error("keeper: tick failed:", (e as Error).message.split("\n")[0]);
  }
  await new Promise((r) => setTimeout(r, Math.max(250, PRICE_INTERVAL_MS - (Date.now() - started))));
}
