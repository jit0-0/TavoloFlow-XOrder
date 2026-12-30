import {
  billAmounts,
  historySearch,
  type HistorySearch,
  type BillSummary,
} from "../billing/state.ts";
import { couponDiscountCents } from "../online-order/state.ts";
import type { OrderLine } from "../orders/api.ts";
import { isUuid } from "../../lib/ids.ts";
import type { OnlineActiveOrder } from "./api.ts";
import { DELIVERY_MINUTES, PICKUP_MINUTES } from "./state.ts";

export type OrdersTab = "all" | "progress" | "history";
export type OrdersSearch = HistorySearch & {
  tab?: Exclude<OrdersTab, "all">;
  requestId?: string;
  passwordChanged?: boolean;
};

export function ordersSearch(input: Record<string, unknown>): OrdersSearch {
  if (input.tab === "history") return { tab: "history", ...historySearch(input) };
  const requestId = isUuid(input.requestId) ? input.requestId : undefined;
  return {
    tab: input.tab === "progress" ? input.tab : undefined,
    requestId,
    sessionId: !requestId && isUuid(input.sessionId) ? input.sessionId : undefined,
    passwordChanged:
      input.passwordChanged === true || input.passwordChanged === "true" || undefined,
  };
}

export function acceptChoices(delivery: boolean, reservation: boolean, onlineOnly: boolean) {
  if (reservation && onlineOnly) return [];
  return !reservation && (delivery || onlineOnly) ? DELIVERY_MINUTES : PICKUP_MINUTES;
}

export function allCancelled(order: OnlineActiveOrder) {
  return order.itemCount > 0 && order.newItemCount === 0 && order.readyItemCount === 0;
}

export function needsReview(order: OnlineActiveOrder) {
  return (
    order.itemCount > order.newItemCount + order.readyItemCount ||
    (order.paidCents !== null && order.paidCents > order.totalAmountCents)
  );
}

// Only the server removes closed orders. An elapsed target can still be active between polls;
// reservations not yet released to the kitchen stay after active orders.
export function inProgress(orders: readonly OnlineActiveOrder[]) {
  return [...orders].sort((a, b) => {
    if (a.awaitingPreparation !== b.awaitingPreparation)
      return Number(a.awaitingPreparation) - Number(b.awaitingPreparation);
    return Date.parse(a.estimatedAt) - Date.parse(b.estimatedAt);
  });
}

// Preview only. The server recomputes the discounted subtotal and drops the last delivery fee.
export function totalAfterCancellation(
  bill: BillSummary,
  item: Pick<OrderLine, "unitPriceCents" | "quantity">,
) {
  if (bill.itemCount === bill.cancelledItemCount + 1) return 0;
  const { items, coupon, fee } = billAmounts(bill);
  const remaining = items - item.unitPriceCents * item.quantity;
  return remaining - (coupon ? couponDiscountCents(remaining, coupon.percentOff) : 0) + (fee ?? 0);
}
