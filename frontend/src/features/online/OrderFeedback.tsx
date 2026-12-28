import { Notice } from "@/components/notice";
import { Button } from "@/components/ui/button";
import { billingMessages } from "@/features/billing/messages";
import { kitchenMessages } from "@/features/kitchen/messages";
import { shortId } from "@/lib/format";
import { staffMessages } from "@/lib/staff-messages";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import type { OrderActions } from "./useOrderActions";
import type { useOnlineOrders } from "./useOnlineOrders";

export function OrderFeedback({
  actions,
  model,
  detailId,
}: {
  actions: OrderActions;
  model: ReturnType<typeof useOnlineOrders>;
  detailId?: string;
}) {
  const language = useStaffLanguage();
  const b = billingMessages[language];
  const k = kitchenMessages[language];
  const { closure, lines } = actions;
  // Background checks can finish after the user has opened another order.
  const showClosure = !detailId || closure.feedbackSessionId === detailId;
  const showLines = !detailId || lines.feedbackSessionId === detailId;
  const visible = (p: { sessionId: string }) => !detailId || p.sessionId === detailId;
  function label(id: string) {
    const order = model.active.data?.items.find((item) => item.sessionId === id);
    if (!order) return;
    const m = staffMessages[language];
    return order.channel === "PICKUP" ? m.pickup(order.number) : m.delivery(order.number);
  }
  return (
    <div className="sticky top-[var(--staff-banner-height,0px)] z-10 max-h-[30dvh] space-y-2 overflow-y-auto empty:hidden in-[[data-slot=detail-scroll]]:top-0 short:static">
      {model.notice &&
        !model.notice.requestId &&
        (!detailId || model.notice.detailId === detailId) && (
          <Notice tone={model.notice.tone}>{model.notice.text}</Notice>
        )}
      {showClosure && closure.notice && <Notice tone="success">{closure.notice}</Notice>}
      {showClosure && closure.error && <Notice tone="error">{closure.error}</Notice>}
      {showLines && lines.notice && <Notice tone="success">{lines.notice}</Notice>}
      {showLines && lines.error && <Notice tone="error">{lines.error}</Notice>}
      {(lines.storageWarning || closure.storageWarning) && (
        <Notice tone="warning">{b.storageWarning}</Notice>
      )}
      {closure.pending
        .filter((p) => visible(p) && !closure.busy.includes(p.sessionId))
        .map((p) => (
          <Notice
            key={p.sessionId}
            tone="warning"
            action={
              <Button
                variant="outline"
                disabled={!model.view.active}
                onClick={() => void closure.recover(p)}
              >
                {b.online.verify}
              </Button>
            }
          >
            {b.online.pending(label(p.sessionId) ?? "#" + shortId(p.sessionId))}
          </Notice>
        ))}
      {lines.pending.filter(visible).map((p) => (
        <Notice
          key={p.orderId}
          tone="warning"
          action={
            <Button
              variant="outline"
              disabled={!model.view.active || lines.busy.includes(p.orderId)}
              onClick={() => void lines.recover(p)}
            >
              {k.verify}
            </Button>
          }
        >
          {k.pendingAction(
            p.kind,
            shortId(p.orderId),
            p.itemId && shortId(p.itemId),
            label(p.sessionId),
          )}
        </Notice>
      ))}
    </div>
  );
}
