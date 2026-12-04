import { useQuery } from "@tanstack/react-query";
import { erc20Abi, type Address, type Hex } from "viem";
import { useAccount, useChainId, useReadContract, useReadContracts } from "wagmi";
import { perpEngineAbi, liquidityVaultAbi, spotAMMAbi } from "../config/abis";
import { getDeployment } from "../config/deployments";
import { marketSymbol } from "../config/markets";
import { fetchDayStats } from "../lib/hyperliquid";
import { fromWad } from "../lib/format";

const LIVE = { refetchInterval: 2_000 } as const;

export function useDeployment() {
  const chainId = useChainId();
  return getDeployment(chainId);
}

/** Is the connected wallet on a chain where Arete is deployed? */
export function useNetworkStatus() {
  const { isConnected, chainId: walletChain } = useAccount();
  const chainId = useChainId();
  const deployed = Boolean(getDeployment(chainId));
  return { isConnected, deployed, wrongNetwork: isConnected && walletChain !== chainId };
}

export type Market = {
  id: Hex;
  symbol: string;
  price: number;
  priceWad: bigint;
  updatedAt: number;
  stale: boolean;
  maxLeverage: number;
  openFeeBps: number;
  closeFeeBps: number;
  spreadBps: number;
  mmBps: number;
  enabled: boolean;
  borrowRatePerSec: bigint;
  fundingRatePerSec: bigint;
  longOi: number;
  shortOi: number;
  maxOi: number;
};

export function useMarkets() {
  const dep = useDeployment();
  const q = useReadContract({
    address: dep?.engine,
    abi: perpEngineAbi,
    functionName: "getMarkets",
    query: { enabled: Boolean(dep), ...LIVE },
  });
  const now = Date.now() / 1000;
  const markets: Market[] = (q.data ?? []).map((m) => ({
    id: m.id,
    symbol: marketSymbol(m.id),
    price: fromWad(m.price),
    priceWad: m.price,
    updatedAt: Number(m.priceUpdatedAt),
    stale: now - Number(m.priceUpdatedAt) > 120,
    maxLeverage: m.config.maxLeverage,
    openFeeBps: m.config.openFeeBps,
    closeFeeBps: m.config.closeFeeBps,
    spreadBps: m.config.spreadBps,
    mmBps: m.config.maintenanceMarginBps,
    enabled: m.config.enabled,
    borrowRatePerSec: m.config.borrowRatePerSec,
    fundingRatePerSec: m.fundingRatePerSec,
    longOi: fromWad(m.state.longSizeUsd),
    shortOi: fromWad(m.state.shortSizeUsd),
    maxOi: fromWad(m.config.maxOiPerSideUsd),
  }));
  return { ...q, markets };
}

export function usePositions() {
  const dep = useDeployment();
  const { address } = useAccount();
  return useReadContract({
    address: dep?.engine,
    abi: perpEngineAbi,
    functionName: "getAccountPositions",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(dep && address), ...LIVE },
  });
}

export function useTokenState(token: Address | undefined, spender?: Address) {
  const { address } = useAccount();
  const enabled = Boolean(token && address);
  const q = useReadContracts({
    contracts: [
      { address: token, abi: erc20Abi, functionName: "balanceOf", args: [address!] },
      { address: token, abi: erc20Abi, functionName: "allowance", args: [address!, spender!] },
      { address: token, abi: erc20Abi, functionName: "decimals" },
    ],
    query: { enabled, ...LIVE },
  });
  return {
    balance: q.data?.[0]?.result as bigint | undefined,
    allowance: spender ? (q.data?.[1]?.result as bigint | undefined) : undefined,
    decimals: q.data?.[2]?.result as number | undefined,
    refetch: q.refetch,
  };
}

export function useVaultStats() {
  const dep = useDeployment();
  const { address } = useAccount();
  const v = { address: dep?.vault, abi: liquidityVaultAbi } as const;
  const q = useReadContracts({
    contracts: [
      { ...v, functionName: "aumUsd" },
      { ...v, functionName: "sharePriceUsd" },
      { ...v, functionName: "poolBalanceUsd" },
      { ...v, functionName: "availableToReserveUsd" },
      { ...v, functionName: "totalSupply" },
      { address: dep?.engine, abi: perpEngineAbi, functionName: "reservedUsd" },
      { address: dep?.engine, abi: perpEngineAbi, functionName: "netTraderPnlUsd" },
      { ...v, functionName: "balanceOf", args: [address ?? "0x0000000000000000000000000000000000000000"] },
      { ...v, functionName: "maxUtilizationBps" },
      { ...v, functionName: "mintFeeBps" },
      { ...v, functionName: "redeemFeeBps" },
    ],
    query: { enabled: Boolean(dep), ...LIVE },
  });
  const r = (i: number) => q.data?.[i]?.result as bigint | undefined;
  return {
    aum: fromWad(r(0)),
    sharePrice: fromWad(r(1)),
    sharePriceWad: r(1),
    poolBalance: fromWad(r(2)),
    availableToReserve: fromWad(r(3)),
    totalSupply: fromWad(r(4)),
    reserved: fromWad(r(5)),
    traderPnl: fromWad(r(6)),
    userShares: r(7),
    maxUtilizationBps: Number(r(8) ?? 0n),
    mintFeeBps: Number(r(9) ?? 0n),
    redeemFeeBps: Number(r(10) ?? 0n),
    isLoading: q.isLoading,
  };
}

export function usePools() {
  const dep = useDeployment();
  return useReadContract({
    address: dep?.amm,
    abi: spotAMMAbi,
    functionName: "getAllPools",
    query: { enabled: Boolean(dep), ...LIVE },
  });
}

export function useDayStats() {
  return useQuery({ queryKey: ["dayStats"], queryFn: fetchDayStats, refetchInterval: 30_000, retry: 1 });
}
