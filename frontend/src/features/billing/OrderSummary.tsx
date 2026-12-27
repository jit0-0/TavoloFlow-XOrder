import { CircleCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/format";
import type { SessionChannel } from "@/lib/session-label";
import { staffMessages } from "@/lib/staff-messages";
import type { Preparation } from "@/lib/staff-time";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import { billingMessages } from "./messages";
import { pendingRefund } from "./state";

export function OrderStatus({
  phase,
  channel,
  count,
  empty = false,
}: {
  phase: Preparation;
  channel: SessionChannel;
  count: number;
  empty?: boolean;
}) {
  const language = useStaffLanguage();
  const m = staffMessages[language];
  const b = billingMessages[language];
  if (empty) return <Badge variant="outline">{b.empty}</Badge>;
  if (phase === "scheduled") return <Badge variant="info">{m.appointment}</Badge>;
  if (phase === "preparing") return <Badge variant="warning">{m.waitingDishes(count)}</Badge>;
  if (phase === "cancelled") return <Badge variant="outline">{b.cancelled}</Badge>;
  return (
    <Badge variant="success">
      {channel === "PICKUP"
        ? m.pickupReady
        : channel === "DELIVERY"
          ? m.deliveryReady
          : m.readyBills}
    </Badge>
  );
}

// The same amount to collect (or to leave alone) wherever an open order appears.
export function OrderPayment({
  paid,
  total,
  detail = false,
}: {
  paid: number | null;
  total: number;
  detail?: boolean;
}) {
  const language = useStaffLanguage();
  const m = billingMessages[language].online;
  const c = staffMessages[language];
  const refund = paid === null ? 0 : pendingRefund(paid, total);
  const money = formatMoney(total, language);
  return (
    <span className="block min-w-0 space-y-1 text-sm tabular-nums">
      {paid !== null && (
        <span className="flex items-start gap-1.5 font-semibold text-success-soft-foreground">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0 wrap-anywhere">
            {m.paidOnline(formatMoney(paid, language))}
            <span className="block font-medium">{c.doNotCollect}</span>
          </span>
        </span>
      )}
      {(paid === null || refund > 0 || detail) && (
        <span className="block">
          <span className="block font-medium">
            {paid !== null ? m.billTotal : total === 0 ? c.unpaidZero : m.totalDue}
          </span>
          <span
            className={cn(
              "block leading-tight font-bold wrap-anywhere",
              detail ? "text-3xl" : "text-xl",
            )}
          >
            {money}
          </span>
        </span>
      )}
      {refund > 0 && (
        <span className="block rounded-lg bg-warning-soft px-2.5 py-1.5 font-semibold wrap-anywhere text-warning-soft-foreground">
          {m.refundOnClose(formatMoney(refund, language))}
        </span>
      )}
    </span>
  );
}
