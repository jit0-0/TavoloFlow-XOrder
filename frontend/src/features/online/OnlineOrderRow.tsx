import { useEffect, useRef, type ReactNode } from "react";
import { Bike, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { billingMessages } from "@/features/billing/messages";
import { formatMoney } from "@/lib/format";
import { appointmentTime, orderTime, staffTime } from "@/lib/staff-time";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import type { OnlinePendingRequest, OnlineActiveOrder } from "./api";
import { onlineOrdersMessages } from "./messages";
import { formatCountdown, requestTimes, showsCountdown, URGENT_SECONDS } from "./state";
import { allCancelled, needsReview } from "./workspace";
import { paymentLabel, workspaceMessages } from "./workspace-messages";

export function OnlineOrderRow({
  order,
  selected,
  locate,
  now,
  select,
  action,
}: {
  order: OnlinePendingRequest | OnlineActiveOrder;
  selected: boolean;
  locate?: boolean;
  now: number;
  select: () => void;
  action?: ReactNode;
}) {
  const language = useStaffLanguage();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!locate) return;
    // Let navigation finish and the previous detail sheet release its scroll lock.
    const frame = requestAnimationFrame(() => {
      button.current?.focus({ preventScroll: true });
      button.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [locate]);
  const m = onlineOrdersMessages[language];
  const w = workspaceMessages[language];
  const b = billingMessages[language];
  const pending = "id" in order;
  const channel = pending ? order.fulfillment : order.channel;
  const delivery = channel === "DELIVERY";
  const Icon = delivery ? Bike : ShoppingBag;
  const name = delivery ? order.deliveryAddress : order.customerName;
  const missingFee = pending && delivery && order.deliveryFeeCents === null;
  const seconds = pending ? requestTimes(order, now).remainingSeconds : 0;
  const time = pending
    ? showsCountdown(seconds)
      ? m.remaining(formatCountdown(seconds))
      : m.confirmBy(staffTime(order.expiresAt, language, now))
    : orderTime(channel, order, language, now);
  return (
    <article
      className={cn(
        "surface flex min-w-0 flex-wrap items-center gap-x-1 pr-3",
        (selected || locate) && "border-primary bg-accent",
        pending && "border-l-4 border-l-warning",
      )}
    >
      <button
        ref={button}
        type="button"
        className="min-w-0 flex-[1_1_12rem] cursor-pointer space-y-1 rounded-xl p-3 text-left hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-pressed={selected}
        onClick={select}
      >
        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
          <span className="flex items-center gap-1.5 font-semibold">
            <Icon aria-hidden className="size-4 text-muted-foreground" />
            <span className="text-base tabular-nums">#{order.number}</span>
            {m.fulfillment[channel]}
          </span>
          <span
            className={cn(
              "min-w-0 font-semibold tabular-nums wrap-anywhere",
              !pending && order.paidCents !== null && "text-success-soft-foreground",
            )}
          >
            {paymentLabel(order, language)}
          </span>
        </span>
        {name && (
          <span
            className={cn(
              "font-medium",
              delivery ? "line-clamp-2 wrap-break-word" : "block truncate",
            )}
          >
            {name}
          </span>
        )}
        <span
          className={cn(
            "block text-sm font-medium tabular-nums",
            !pending
              ? "text-info-soft-foreground"
              : seconds < URGENT_SECONDS
                ? "font-semibold text-destructive"
                : "text-warning-soft-foreground",
          )}
        >
          {time}
        </span>
        {missingFee && <span className="block text-xs text-muted-foreground">{w.feePending}</span>}
        {pending && order.requestedPickupAt && (
          <span className="block text-sm text-info-soft-foreground">
            {appointmentTime(order.requestedPickupAt, language, now)}
          </span>
        )}
        {!pending && order.awaitingPreparation && order.kitchenStartsAt && (
          <span className="block text-sm">
            {w.prepTime(staffTime(order.kitchenStartsAt, language, now))}
          </span>
        )}
        {!pending && needsReview(order) && (
          <span className="block text-sm font-medium text-warning-soft-foreground">
            {allCancelled(order) ? b.cancelled : w.review}
          </span>
        )}
      </button>
      {action}
    </article>
  );
}

export function FinishButton({
  order,
  disabled,
  onClick,
}: {
  order: OnlineActiveOrder;
  disabled: boolean;
  onClick: () => void;
}) {
  const language = useStaffLanguage();
  const w = workspaceMessages[language];
  const cancelled = allCancelled(order);
  const label = cancelled
    ? order.paidCents !== null
      ? billingMessages[language].online.refundAndClose(formatMoney(order.paidCents, language))
      : w.void
    : w.complete;
  return (
    <Button
      variant={cancelled ? "outline" : "success"}
      className="my-2 ml-auto max-w-full px-3 wrap-anywhere whitespace-normal"
      disabled={disabled}
      aria-label={label + " #" + order.number}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}
