import { billAmounts, type BillSummary } from "../billing/state.ts";
import { couponDiscountCents } from "../online-order/state.ts";
import type { OrderLine } from "../orders/api.ts";
import { isUuid } from "../../lib/ids.ts";
import type { OnlineActiveOrder } from "./api.ts";
import { DELIVERY_MINUTES, PICKUP_MINUTES } from "./state.ts";

export type OrdersTab = "all" | "progress" | "due";
export type OrdersSearch = {
  tab?: Exclude<OrdersTab, "all">;
  requestId?: string;
  sessionId?: string;
  passwordChanged?: boolean;
};

export function ordersSearch(input: Record<string, unknown>): OrdersSearch {
  const requestId = isUuid(input.requestId) ? input.requestId : undefined;
  return {
    tab: input.tab === "progress" || input.tab === "due" ? input.tab : undefined,
    requestId,
    sessionId: !requestId && isUuid(input.sessionId) ? input.sessionId : undefined,
    passwordChanged:
      input.passwordChanged === true || input.passwordChanged === "true" || undefined,
  };
}

export function acceptChoices(delivery: boolean, reservation: boolean, onlineOnly: boolean) {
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

// A deadline only changes the grouping. Release is confirmed by the active response.
export function groupOnlineOrders(orders: readonly OnlineActiveOrder[], now: number) {
  const groups: {
    progress: OnlineActiveOrder[];
    scheduled: OnlineActiveOrder[];
    due: OnlineActiveOrder[];
  } = { progress: [], scheduled: [], due: [] };
  for (const order of orders) {
    if (allCancelled(order)) groups.due.push(order);
    else if (order.awaitingPreparation) groups.scheduled.push(order);
    else if (Date.parse(order.estimatedAt) <= now) groups.due.push(order);
    else groups.progress.push(order);
  }
  for (const rows of Object.values(groups))
    rows.sort((a, b) => Date.parse(a.estimatedAt) - Date.parse(b.estimatedAt));
  return groups;
}

type StartSample = { at: number; waiting: Set<string> };

// Use the same target-time order as the list. Daily numbers alone are not unique.
export function preparationTarget(orders: readonly Pick<OnlineActiveOrder, "sessionId">[]) {
  const first = orders[0]?.sessionId;
  return {
    search: { tab: "progress" as const, sessionId: orders.length === 1 ? first : undefined },
    state: { preparationStart: orders.length > 1 ? first : undefined },
  };
}

// Only known reservations crossing the server-side boundary on consecutive fresh reads chime.
// New immediate orders and reservations that disappear through cancellation are silent.
export function preparationStarts(
  previous: StartSample | null,
  orders: readonly OnlineActiveOrder[],
  at: number,
) {
  const continuous = previous && at > previous.at && at - previous.at < 30_000;
  const waiting = new Set<string>();
  const started: OnlineActiveOrder[] = [];
  for (const order of orders) {
    if (!order.kitchenStartsAt) continue;
    if (order.awaitingPreparation) waiting.add(order.sessionId);
    else if (continuous && previous.waiting.has(order.sessionId) && !allCancelled(order))
      started.push(order);
  }
  started.sort((a, b) => Date.parse(a.estimatedAt) - Date.parse(b.estimatedAt));
  return { sample: { at, waiting }, started };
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
