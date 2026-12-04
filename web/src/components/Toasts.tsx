import { useChainId, useChains } from "wagmi";
import { useToasts } from "../hooks/useTx";

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  const chainId = useChainId();
  const explorer = useChains().find((c) => c.id === chainId)?.blockExplorers?.default.url;
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          <div className="toast-title">
            {t.kind === "pending" && <span className="spinner" />}
            {t.title}
          </div>
          {t.body && <div className="toast-body">{t.body}</div>}
          {t.hash && explorer && (
            <a className="toast-link" href={`${explorer}/tx/${t.hash}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              View transaction ↗
            </a>
          )}
        </div>
      ))}
    </div>
  );
}
