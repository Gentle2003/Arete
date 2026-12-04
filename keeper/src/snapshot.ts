// Writes current prices to contracts/deployments/initial-prices.json so a fresh deployment starts
// at market prices (the oracle rejects large jumps, so seeding from stale defaults would block updates).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchMids, toWad } from "./prices.ts";

const out = join(dirname(fileURLToPath(import.meta.url)), "../../contracts/deployments/initial-prices.json");

try {
  const mids = await fetchMids();
  const json: Record<string, string> = {};
  for (const [s, p] of Object.entries(mids)) json[s] = toWad(p).toString();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(json, null, 2));
  console.log(`snapshot: wrote ${Object.keys(json).length} prices`);
} catch (e) {
  console.warn(`snapshot: could not fetch prices (${(e as Error).message}); deploy will use fallbacks`);
}
