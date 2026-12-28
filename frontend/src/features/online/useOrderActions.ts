import { useState } from "react";
import type { CurrentAccount } from "@/features/accounts/api";
import { useClosure } from "@/features/billing/useClosure";
import { useKitchenActions } from "@/features/kitchen/useKitchenActions";
import type { BillSummary } from "@/features/billing/state";
import type { useOnlineOrders } from "./useOnlineOrders";

// Keep recovery mounted when an order moves between groups or disappears from the list.
export function useOrderActions(
  account: CurrentAccount,
  model: ReturnType<typeof useOnlineOrders>,
) {
  const closure = useClosure(account);
  const lines = useKitchenActions(account, model.activeFresh, "online");
  const [target, setTarget] = useState<{
    id: string;
    bill?: BillSummary;
    noShow: boolean;
    resumeAfter: number;
  } | null>(null);
  function locked(id: string) {
    return (
      !!model.busy ||
      closure.busy.includes(id) ||
      closure.pending.some((p) => p.sessionId === id) ||
      lines.lockedSession(id)
    );
  }
  function clear() {
    model.clearNotice();
    closure.clearFeedback();
    lines.clearFeedback();
  }
  function confirm(id: string, bill?: BillSummary, noShow = false) {
    if (!model.activeFresh || locked(id)) return;
    clear();
    setTarget({ id, bill, noShow, resumeAfter: model.view.resumeAfter });
  }
  return {
    closure,
    lines,
    locked,
    clear,
    confirm,
    target: target?.resumeAfter === model.view.resumeAfter ? target : null,
    dismiss: () => setTarget(null),
  };
}
export type OrderActions = ReturnType<typeof useOrderActions>;
