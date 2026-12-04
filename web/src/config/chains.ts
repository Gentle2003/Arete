import { defineChain } from "viem";
import { foundry } from "viem/chains";

/**
 * Kinetiq's Elysium testnet: an Arbitrum Orbit L2 that settles to HyperEVM. Gas is HYPE.
 * Defined by hand on purpose: viem's built-in `elysiumTestnet` is a different chain (Vulcan Forged, 1338).
 */
export const elysiumTestnet = defineChain({
  id: 99801,
  name: "Elysium Testnet",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://testnet-rpc.elysium.kinetiq.xyz"] },
  },
  blockExplorers: {
    default: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/testnet-explorer" },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
  testnet: true,
});

export const localChain = defineChain({
  ...foundry,
  name: "Local (Anvil)",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
});

export const supportedChains = [elysiumTestnet, localChain] as const;
