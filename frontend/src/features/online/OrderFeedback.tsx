import { Notice } from "@/components/notice";
import { Button } from "@/components/ui/button";
import { billingMessages } from "@/features/billing/messages";
import { kitchenMessages } from "@/features/kitchen/messages";
import { shortId } from "@/lib/format";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import type { OrderActions } from "./useOrderActions";
import type { useOnlineOrders } from "./useOnlineOrders";

export function OrderFeedback({
  actions,
  model,
}: {
  actions: OrderActions;
  model: ReturnType<typeof useOnlineOrders>;
}) {
  const language = useStaffLanguage();
  const b = billingMessages[language];
  const k = kitchenMessages[language];
  const { closure, lines } = actions;
  return (
    <div className="sticky top-[var(--staff-banner-height,0px)] z-10 max-h-[30dvh] space-y-2 overflow-y-auto empty:hidden in-[[data-slot=detail-scroll]]:top-0 lg:in-[[data-slot=detail-scroll]]:top-12">
      {model.notice && !model.notice.requestId && (
        <Notice tone={model.notice.tone}>{model.notice.text}</Notice>
      )}
      {closure.notice && <Notice tone="success">{closure.notice}</Notice>}
      {closure.error && <Notice tone="error">{closure.error}</Notice>}
      {lines.notice && <Notice tone="success">{lines.notice}</Notice>}
      {lines.error && <Notice tone="error">{lines.error}</Notice>}
      {(lines.storageWarning || closure.storageWarning) && (
        <Notice tone="warning">{b.storageWarning}</Notice>
      )}
      {closure.pending
        .filter((p) => !closure.busy.includes(p.sessionId))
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
            {b.online.pending(shortId(p.sessionId))}
          </Notice>
        ))}
      {lines.pending.map((p) => (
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
          {k.pendingAction(p.kind, shortId(p.orderId), p.itemId && shortId(p.itemId))}
        </Notice>
      ))}
    </div>
  );
}
