import type { Address } from "viem";

export type Deployment = {
  chainId: number;
  deployedAtBlock: number;
  usdc: Address;
  oracle: Address;
  vault: Address;
  engine: Address;
  amm: Address;
  spotTokens: Record<string, Address>;
};

const files = import.meta.glob<Deployment>("./deployments/*.json", { eager: true, import: "default" });

export const deployments: Record<number, Deployment> = {};
for (const d of Object.values(files)) {
  const dep = { ...d, spotTokens: typeof d.spotTokens === "string" ? JSON.parse(d.spotTokens) : d.spotTokens };
  deployments[Number(dep.chainId)] = dep;
}

export const getDeployment = (chainId: number | undefined): Deployment | undefined =>
  chainId === undefined ? undefined : deployments[chainId];
