import assert from "node:assert/strict";
import { canCancelPickup } from "../src/features/online/state.ts";
import { test } from "node:test";
import type { OnlineActiveOrder, OnlinePendingRequest } from "../src/features/online/api.ts";
import { orderingRestriction, paymentLabel } from "../src/features/online/workspace-messages.ts";
import {
  acceptChoices,
  allCancelled,
  inProgress,
  needsReview,
  ordersSearch,
  totalAfterCancellation,
} from "../src/features/online/workspace.ts";
import { closedAmountKind, type BillSummary } from "../src/features/billing/state.ts";
import {
  amountDue,
  orderProgress,
  orderView,
  orderEnded,
  paymentLine,
} from "../src/features/online-order/state.ts";

const now = Date.parse("2026-12-28T12:30:00Z");
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
const order: OnlineActiveOrder = {
  sessionId: "11111111-1111-4111-8111-111111111111",
  number: 5,
  channel: "PICKUP",
  customerName: "Marco",
  customerPhone: null,
  deliveryAddress: null,
  deliveryNotes: null,
  acceptedAt: at(-15),
  requestedPickupAt: null,
  kitchenStartsAt: null,
  awaitingPreparation: false,
  estimatedAt: at(0),
  itemCount: 2,
  newItemCount: 2,
  readyItemCount: 0,
  coupon: null,
  deliveryFeeCents: null,
  totalAmountCents: 3000,
  paidCents: null,
};
const bill: BillSummary = {
  sessionId: order.sessionId,
  channel: "PICKUP",
  tableId: null,
  tableLabel: null,
  online: { ...order, payment: null },
  status: "ACTIVE",
  openedAt: at(-15),
  closedAt: null,
  closeReason: null,
  deliveryFeeCents: null,
  billVersion: 1,
  orderCount: 1,
  itemCount: 2,
  newItemCount: 2,
  cancelledItemCount: 0,
  totalAmountCents: 3000,
};

test("immediate estimates change only for online-only pickup, reservation leads remain separate", () => {
  for (const simple of [false, true]) {
    assert.deepEqual(acceptChoices(true, false, simple), [15, 30, 45, 60, 75, 90]);
    assert.deepEqual(acceptChoices(false, true, simple), simple ? [] : [10, 20, 30, 45]);
  }
  assert.deepEqual(acceptChoices(false, false, false), [10, 20, 30, 45]);
  assert.deepEqual(acceptChoices(false, false, true), [15, 30, 45, 60, 75, 90]);
});

test("active orders stay visible until the server closes them, including scheduled pickup", () => {
  const past = { ...order, estimatedAt: at(-5) };
  const later = { ...order, estimatedAt: at(10), paidCents: 3600, newItemCount: 1 };
  const future = {
    ...later,
    requestedPickupAt: at(120),
    awaitingPreparation: true,
    estimatedAt: at(120),
  };
  const earlierScheduled = {
    ...later,
    requestedPickupAt: at(5),
    awaitingPreparation: true,
    estimatedAt: at(5),
  };
  assert.deepEqual(inProgress([future, later, earlierScheduled, order, past]), [
    past,
    order,
    later,
    earlierScheduled,
    future,
  ]);
  assert.equal(canCancelPickup(future, now, true), true);
  assert.equal(canCancelPickup(future, now), false);
  assert.equal(canCancelPickup(future, now + 120 * 60000, true), false);
  assert.equal(canCancelPickup(later, now, true), false);
  assert.equal(allCancelled({ ...order, newItemCount: 0 }), true);
  assert.equal(needsReview(later), true);
  assert.equal(needsReview(order), false);
  assert.equal(ordersSearch({ tab: "other", sessionId: "garbage" }).sessionId, undefined);
  assert.equal(ordersSearch({ tab: "due" }).tab, undefined);
  const history = ordersSearch({
    tab: "history",
    sessionId: order.sessionId,
    requestId: order.sessionId,
  });
  assert.equal(history.tab, "history");
  assert.equal(history.sessionId, order.sessionId);
  assert.equal(history.requestId, undefined);
});

test("the pinned payment distinguishes subtotal, amount due, hold, charge and changed bill", () => {
  const request: OnlinePendingRequest = {
    id: "pending",
    number: 5,
    fulfillment: "DELIVERY",
    customerName: "Marco",
    customerPhone: null,
    deliveryAddress: "Via Roma 18",
    deliveryNotes: null,
    submittedAt: at(-2),
    expiresAt: at(8),
    defaultLanguage: "it",
    items: [],
    itemsTotalCents: 3000,
    coupon: { code: "SAVE", percentOff: 10, discountCents: 300 },
    deliveryFeeCents: null,
    deliveryDistanceMeters: null,
    requestedPickupAt: null,
    availablePreparationMinutes: null,
    paid: false,
    heldCents: null,
  };
  assert.match(paymentLabel(request, "zh"), /小计.*27\.00/);
  const quoted = { ...request, deliveryFeeCents: 500, deliveryDistanceMeters: 1800 };
  assert.match(paymentLabel(quoted, "it"), /Da incassare.*32,00/);
  assert.match(paymentLabel({ ...quoted, paid: true, heldCents: 3200 }, "en"), /Card hold.*32\.00/);
  assert.match(
    paymentLabel({ ...order, paidCents: 3200 }, "en"),
    /Paid online.*32\.00.*Bill total.*30\.00/,
  );
  assert.equal(paymentLabel({ ...order, totalAmountCents: 0 }, "zh"), "无需收款");
});

test("normal ordering is quiet, restrictions follow server status and restaurant time", () => {
  const settings = {
    status: "OPEN" as const,
    publicPhone: "+39000000000",
    hours: [{ weekday: 1, opensMinute: 720, closesMinute: 870 }],
    pausedUntil: null,
    nextOpensAt: null,
  };
  assert.equal(orderingRestriction(settings, "en", now), null);
  assert.match(
    orderingRestriction({ ...settings, status: "PAUSED", pausedUntil: at(60) }, "it", now)!,
    /In pausa.*14:30/,
  );
  assert.match(
    orderingRestriction({ ...settings, status: "CLOSED_HOURS", nextOpensAt: at(1440) }, "en", now)!,
    /[Tt]omorrow 13:30/,
  );
  const missing = { ...settings, hours: [], publicPhone: null };
  assert.match(
    orderingRestriction({ ...missing, status: "NOT_OFFERED" }, "zh", now)!,
    /电话.*营业时间/,
  );
  assert.equal(orderingRestriction({ ...missing, status: "SUSPENDED" }, "zh", now), "服务已暂停");
  const scheduled = { ...settings, status: "SCHEDULED_ONLY" as const, nextOpensAt: at(60) };
  assert.equal(
    orderingRestriction(scheduled, "it", now),
    "Fuori orario · Solo ritiri su prenotazione",
  );
  assert.equal(orderingRestriction(scheduled, "zh", now), "营业时间外 · 仅可预约自取");
  assert.equal(orderingRestriction(scheduled, "en", now), "After hours · Scheduled pickup only");
});

test("auto-closure only confirms receipt of captured payments", () => {
  const closed = { ...bill, closeReason: "AUTO_CLOSED" as const };
  assert.equal(closedAmountKind(closed), "bill");
  assert.equal(
    closedAmountKind({
      ...closed,
      online: { ...order, payment: { paidCents: 3000, refundCents: null, refundedAt: null } },
    }),
    "received",
  );
});

test("cancellation preview reprices the remaining dishes and removes the last delivery fee", () => {
  const delivery = {
    ...bill,
    channel: "DELIVERY" as const,
    deliveryFeeCents: 300,
    online: {
      ...order,
      coupon: { code: "SAVE", percentOff: 10, discountCents: 300 },
      payment: null,
    },
  };
  assert.equal(totalAfterCancellation(delivery, { unitPriceCents: 500, quantity: 2 }), 2100);
  assert.equal(
    totalAfterCancellation(
      { ...delivery, cancelledItemCount: 1 },
      { unitPriceCents: 2000, quantity: 1 },
    ),
    0,
  );
});

test("only a real closure ends a simplified order and kitchen state cannot announce readiness", () => {
  const line = {
    nameZh: null,
    nameEn: "Soup",
    nameIt: null,
    quantity: 1,
    itemCode: null,
    unitPriceCents: 2500,
    remark: null,
    options: [],
    status: "READY" as const,
  };
  const base = {
    phase: "ACCEPTED" as const,
    sessionStatus: "ACTIVE" as const,
    closeReason: null,
    items: [line],
    restaurant: { dineInEnabled: false },
    totalAmountCents: 2500,
  };
  assert.equal(orderProgress("waiting", false), null);
  assert.equal(orderProgress("collected", false), null);
  assert.equal(orderView(base), "accepted");
  assert.equal(orderView({ ...base, items: [{ ...line, status: "NEW" }] }), "accepted");
  assert.equal(orderView({ ...base, items: [{ ...line, status: "CANCELLED" }] }), "allCancelled");
  assert.equal(orderView({ ...base, awaitingPreparation: true }), "accepted");
  assert.equal(orderView({ ...base, restaurant: { dineInEnabled: true } }), "ready");
  assert.equal(orderEnded(base), false);
  const automatic = {
    ...base,
    sessionStatus: "CLOSED" as const,
    closeReason: "AUTO_CLOSED" as const,
    payment: null,
  };
  assert.equal(orderView(automatic), "accepted");
  assert.equal(orderEnded(automatic), true);
  assert.equal(amountDue(automatic), 2500);
  assert.equal(orderView({ ...base, sessionStatus: "CLOSED", closeReason: "PAID" }), "collected");
  assert.equal(orderView({ ...base, sessionStatus: "CLOSED", closeReason: "NO_SHOW" }), "closed");
  assert.equal(
    paymentLine({
      ...base,
      payment: {
        amountCents: 3000,
        authorized: true,
        captured: true,
        testMode: false,
        released: false,
        refundCents: null,
        refunded: false,
      },
    }),
    "refundOnClose",
  );
});
