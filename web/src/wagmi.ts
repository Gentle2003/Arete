import { createConfig, http } from "wagmi";
import { injected, mock } from "wagmi/connectors";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import type { Address } from "viem";
import { elysiumTestnet, localChain } from "./config/chains";
import { deployments } from "./config/deployments";

// The local chain + dev wallet only exist in `vite dev`; production builds target Elysium only.
export const hasLocalDeployment = import.meta.env.DEV && Boolean(deployments[localChain.id]);

/**
 * Local-only "dev wallet": a random address that anvil (run with --auto-impersonate) signs for.
 * No private key is used or stored, it only works against a local anvil node.
 */
function devAddress(): Address {
  const k = "arete.devWallet";
  let a = localStorage.getItem(k) as Address | null;
  if (!a) {
    a = privateKeyToAddress(generatePrivateKey());
    localStorage.setItem(k, a);
  }
  return a;
}

// Production builds offer Elysium only. In `vite dev` the local chain is listed too, first when it has a deployment.
const chains = !import.meta.env.DEV
  ? ([elysiumTestnet] as const)
  : hasLocalDeployment
    ? ([localChain, elysiumTestnet] as const)
    : ([elysiumTestnet, localChain] as const);

export const config = createConfig({
  chains,
  connectors: [
    injected({ shimDisconnect: true }),
    ...(hasLocalDeployment
      ? [mock({ accounts: [devAddress()], features: { reconnect: true } })]
      : []),
  ],
  transports: {
    [elysiumTestnet.id]: http(),
    [localChain.id]: http("http://127.0.0.1:8545"),
  },
  pollingInterval: 2_000,
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
