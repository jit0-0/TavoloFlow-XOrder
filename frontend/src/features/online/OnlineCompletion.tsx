import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadingState } from "@/components/loading-state";
import { Notice } from "@/components/notice";
import type { CurrentAccount } from "@/features/accounts/api";
import { ClosureDialog } from "@/features/billing/ClosureDialog";
import { billingMessages } from "@/features/billing/messages";
import {
  confirmationChanged,
  onlineClosureKind,
  requiresCheck,
  type Confirmation,
} from "@/features/billing/state";
import { sessionQuery } from "@/features/dining/api";
import { errorMessage } from "@/lib/api";
import { syncIsFresh, syncIsStalled } from "@/lib/live-view";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import type { useOnlineOrders } from "./useOnlineOrders";
import type { OrderActions } from "./useOrderActions";
import { onlineOrdersMessages } from "./messages";
import { workspaceMessages } from "./workspace-messages";

// A shortcut from the list reads just this session, never every bill or every order line.
// A detail action already has a reviewed snapshot. Neither can silently adopt a later amount.
export function OnlineCompletion({
  account,
  model,
  actions,
  target,
  onClosed,
}: {
  account: CurrentAccount;
  model: ReturnType<typeof useOnlineOrders>;
  actions: OrderActions;
  target: NonNullable<OrderActions["target"]>;
  onClosed: (id: string) => void;
}) {
  const { id, noShow } = target;
  const language = useStaffLanguage();
  const m = billingMessages[language];
  const active = model.active.data?.items.find((order) => order.sessionId === id);
  const query = useQuery({
    ...sessionQuery(account, id),
    enabled: model.view.active,
    refetchOnMount: "always",
    refetchInterval: 10_000,
  });
  const [openedAt] = useState(Date.now);
  const [bill, setBill] = useState(target.bill);
  const [checked, setChecked] = useState(false);
  const { closure, dismiss } = actions;
  const current = query.data;
  if (!bill && query.isFetchedAfterMount && query.isSuccess) setBill(current);
  const kind = bill && active && onlineClosureKind(bill, active.awaitingPreparation);
  const fresh =
    model.activeFresh &&
    query.isFetchedAfterMount &&
    syncIsFresh(
      query.dataUpdatedAt,
      model.view.now,
      model.view.resumeAfter,
      model.view.active,
      query.isError,
    );
  const stalled = syncIsStalled(
    fresh,
    model.view.now,
    openedAt,
    model.view.active,
    query.isError || model.sync.active.stalled,
  );
  const busy = closure.busy.includes(id);
  if (!bill || !kind || (noShow && (kind !== "PAID" || account.role !== "OWNER"))) {
    return (
      <ConfirmDialog open title={m.online.bill} onCancel={dismiss} onConfirm={() => {}}>
        {query.isError ? (
          <Notice tone="error">{errorMessage(query.error, undefined, language)}</Notice>
        ) : bill || !active ? (
          <Notice tone="warning">{workspaceMessages[language].gone}</Notice>
        ) : (
          <LoadingState label={onlineOrdersMessages[language].loading} />
        )}
      </ConfirmDialog>
    );
  }
  const confirmation: Confirmation = {
    bill,
    kind: noShow ? "NO_SHOW" : kind,
    onlineCompletion: true,
  };
  const changed =
    !current ||
    confirmationChanged(confirmation, current) ||
    active.totalAmountCents !== bill.totalAmountCents ||
    active.newItemCount !== bill.newItemCount;
  const locked = actions.locked(id);
  async function submit() {
    if (!fresh || changed || locked || (requiresCheck(confirmation) && !checked)) return;
    const closed = await closure.close(confirmation);
    dismiss();
    if (closed) onClosed(id);
  }
  return (
    <ClosureDialog
      confirmation={confirmation}
      checked={checked}
      setChecked={setChecked}
      changed={changed}
      locked={locked}
      fresh={fresh}
      stalled={stalled}
      busy={busy}
      submit={() => void submit()}
      dismiss={dismiss}
    />
  );
}
