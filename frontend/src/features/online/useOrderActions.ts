import type { CurrentAccount } from "@/features/accounts/api";
import { useClosure } from "@/features/billing/useClosure";
import { useKitchenActions } from "@/features/kitchen/useKitchenActions";
import type { useOnlineOrders } from "./useOnlineOrders";

// Keep recovery mounted when an order moves between groups or disappears from the list.
export function useOrderActions(
  account: CurrentAccount,
  model: ReturnType<typeof useOnlineOrders>,
) {
  const closure = useClosure(account);
  const lines = useKitchenActions(account, model.activeFresh, "online");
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
  return {
    closure,
    lines,
    locked,
    clear,
  };
}
export type OrderActions = ReturnType<typeof useOrderActions>;
