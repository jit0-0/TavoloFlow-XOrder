import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { OpenedAt, OrderTime } from "@/components/order-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { OrderPayment, OrderStatus } from "@/features/billing/OrderSummary";
import { formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { checkoutLabel } from "@/lib/staff-messages";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import type { OnlineActiveOrder } from "./api";
import { ContactActions, DeliveryAddress } from "./DeliveryAddress";
import { onlineOrdersMessages } from "./messages";
import { pickupMessages } from "./pickup-messages";
import { activeProgress, canCancelPickup, canReviewOnline } from "./state";

// STAFF can call and check the address here. Only the owner can follow the link to the bill.
export function ActiveOrderCard({
  order,
  now,
  role,
  disabled,
  onCancel,
}: {
  order: OnlineActiveOrder;
  now: number;
  role: "STAFF" | "OWNER";
  disabled: boolean;
  onCancel: () => void;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const progress = activeProgress(order);
  const pickup = pickupMessages[language];
  const phase = order.awaitingPreparation ? "scheduled" : progress;
  return (
    <article className="surface min-w-0 space-y-2.5 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-xl font-bold">
          <span className="tabular-nums">#{order.number}</span>
          <Badge variant="secondary">{m.fulfillment[order.channel]}</Badge>
        </h3>
        <OrderStatus phase={phase} channel={order.channel} count={order.newItemCount} />
      </header>
      <div>
        {order.customerName && (
          <p className="font-semibold wrap-break-word">{order.customerName}</p>
        )}
        {order.customerPhone && (
          <p className="text-sm tabular-nums">{formatPhone(order.customerPhone)}</p>
        )}
      </div>
      {phase !== "cancelled" && (
        <OrderTime ticket={order} channel={order.channel} phase={phase} now={now} />
      )}
      <OpenedAt at={order.acceptedAt} now={now} appointment={order.requestedPickupAt} />
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1 border-t pt-2.5">
        <OrderPayment paid={order.paidCents} total={order.totalAmountCents} />
        {order.deliveryFeeCents !== null && progress !== "cancelled" && (
          <span className="text-sm text-muted-foreground tabular-nums">
            {m.feeIncluded(formatMoney(order.deliveryFeeCents, language))}
          </span>
        )}
      </div>
      {order.coupon && progress !== "cancelled" && (
        <p className="text-sm text-muted-foreground wrap-break-word">
          {m.couponIncluded(order.coupon.code, order.coupon.percentOff)}
        </p>
      )}
      {order.channel === "DELIVERY" && order.deliveryAddress && (
        <DeliveryAddress address={order.deliveryAddress} notes={order.deliveryNotes} />
      )}
      <ContactActions
        phone={order.customerPhone}
        address={order.channel === "DELIVERY" ? order.deliveryAddress : null}
      />
      {canReviewOnline(role, order) && (
        <Link
          to="/staff/orders"
          search={{ sessionId: order.sessionId }}
          state={{ billFromOnline: order.sessionId }}
          className={buttonVariants({ className: "w-full font-semibold" })}
        >
          {checkoutLabel(order.channel, order.paidCents !== null, language)}
          <ChevronRight aria-hidden />
        </Link>
      )}
      {canCancelPickup(order, now) && (
        <Button
          variant="outline"
          className="w-full text-destructive"
          disabled={disabled}
          onClick={onCancel}
        >
          {pickup.cancel}
        </Button>
      )}
    </article>
  );
}
