import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useConfig, type Config } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { BaseError, ContractFunctionRevertedError, InsufficientFundsError, UserRejectedRequestError } from "viem";

type Toast = { id: number; title: string; body?: string; kind: "pending" | "success" | "error"; hash?: string };

const ToastCtx = createContext<{
  toasts: Toast[];
  push: (t: Omit<Toast, "id">) => number;
  update: (id: number, t: Partial<Toast>) => void;
  dismiss: (id: number) => void;
} | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts.slice(-3), { ...t, id }]);
    if (t.kind !== "pending") setTimeout(() => dismiss(id), 6_000);
    return id;
  }, [dismiss]);
  const update = useCallback((id: number, t: Partial<Toast>) => {
    setToasts((ts) => ts.map((x) => (x.id === id ? { ...x, ...t } : x)));
    if (t.kind && t.kind !== "pending") setTimeout(() => dismiss(id), 6_000);
  }, [dismiss]);
  return <ToastCtx.Provider value={{ toasts, push, update, dismiss }}>{children}</ToastCtx.Provider>;
}

export function useToasts() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("ToastProvider missing");
  return ctx;
}

/** Human-readable reason from a viem/wagmi error. */
export function errorMessage(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return "Request rejected in wallet";
    if (e.walk((x) => x instanceof InsufficientFundsError)) return "Not enough HYPE to pay gas. Get free testnet HYPE from the Elysium faucet.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert?.data?.errorName) return ERROR_TEXT[revert.data.errorName] ?? revert.data.errorName;
    return e.shortMessage;
  }
  return (e as Error)?.message ?? "Unknown error";
}

const ERROR_TEXT: Record<string, string> = {
  PriceSlippage: "Price moved beyond your slippage tolerance",
  MaxLeverageExceeded: "Leverage above the market maximum",
  CollateralTooLow: "Collateral too low (minimum $2 after fees)",
  MaxOpenInterest: "Market open interest cap reached",
  InsufficientPoolLiquidity: "Not enough pool liquidity to back this position",
  PositionLiquidatable: "Position would be liquidatable",
  StalePrice: "Oracle price is stale. Is the keeper offline?",
  FaucetCooldown: "Faucet is on cooldown (1 hour)",
  InsufficientOutput: "Output below minimum. Increase slippage",
  InsufficientLiquidity: "Insufficient liquidity",
  Slippage: "Slippage limit exceeded",
};

type WriteParams = Parameters<typeof writeContract>[1];

export function useTx() {
  const config = useConfig();
  const qc = useQueryClient();
  const { push, update } = useToasts();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (title: string, params: WriteParams): Promise<boolean> => {
      setBusy(true);
      const id = push({ title, body: "Confirm in your wallet…", kind: "pending" });
      try {
        const hash = await writeContract(config as Config, params);
        update(id, { body: "Waiting for confirmation…", hash });
        const rcpt = await waitForTransactionReceipt(config, { hash });
        if (rcpt.status !== "success") throw new Error("Transaction reverted");
        update(id, { kind: "success", body: "Confirmed" });
        await qc.invalidateQueries();
        return true;
      } catch (e) {
        update(id, { kind: "error", body: errorMessage(e) });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [config, push, update, qc],
  );

  return { run, busy };
}
