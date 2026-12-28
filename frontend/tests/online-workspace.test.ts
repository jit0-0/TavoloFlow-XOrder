import assert from "node:assert/strict";
import { test } from "node:test";
import type { OnlineActiveOrder, OnlinePendingRequest } from "../src/features/online/api.ts";
import { orderingRestriction, paymentLabel } from "../src/features/online/workspace-messages.ts";
import {
  acceptChoices,
  allCancelled,
  groupOnlineOrders,
  needsReview,
  ordersSearch,
  preparationStarts,
  preparationTarget,
  totalAfterCancellation,
} from "../src/features/online/workspace.ts";
import {
  closureKind,
  closureRequest,
  onlineClosureKind,
  requiresCheck,
  type BillSummary,
} from "../src/features/billing/state.ts";
import {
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
    assert.deepEqual(acceptChoices(false, true, simple), [10, 20, 30, 45]);
  }
  assert.deepEqual(acceptChoices(false, false, false), [10, 20, 30, 45]);
  assert.deepEqual(acceptChoices(false, false, true), [15, 30, 45, 60, 75, 90]);
});

test("deadlines change groups without writing status, cancellations and future bookings stay distinct", () => {
  const past = { ...order, estimatedAt: at(-5) };
  const cancelled = { ...order, newItemCount: 0, estimatedAt: at(20) };
  const soon = { ...order, estimatedAt: at(5) };
  const later = { ...order, estimatedAt: at(10), paidCents: 3600, newItemCount: 1 };
  const future = { ...order, estimatedAt: at(120), awaitingPreparation: true };
  assert.deepEqual(groupOnlineOrders([later, order, cancelled, past, future, soon], now), {
    progress: [soon, later],
    scheduled: [future],
    due: [past, order, cancelled],
  });
  assert.equal(order.newItemCount, 2);
  assert.deepEqual(groupOnlineOrders([order], now - 1).progress, [order]);
  assert.equal(allCancelled(cancelled), true);
  assert.equal(needsReview(later), true);
  assert.equal(needsReview(order), false);
  assert.equal(ordersSearch({ tab: "other", sessionId: "garbage" }).sessionId, undefined);
  assert.equal(ordersSearch({ tab: "due", sessionId: order.sessionId }).tab, "due");
});

test("only newly released reservations on continuous foreground reads chime once together", () => {
  const waiting = {
    ...order,
    awaitingPreparation: true,
    kitchenStartsAt: at(0),
    estimatedAt: at(15),
  };
  const next = { ...waiting, sessionId: "second" };
  const released = [waiting, next].map((o) => ({ ...o, awaitingPreparation: false }));
  const first = preparationStarts(null, [waiting, next], now);
  assert.deepEqual(first.started, []);
  const second = preparationStarts(first.sample, [...released, order], now + 1000);
  assert.deepEqual(second.started, released);
  assert.deepEqual(preparationStarts(second.sample, released, now + 2000).started, []);
  assert.deepEqual(preparationStarts(first.sample, released, now + 30000).started, []);
  assert.deepEqual(preparationStarts(null, released, now + 1000).started, []);
  assert.deepEqual(preparationStarts(first.sample, [], now + 1000).started, []);
});

test("one start opens the session, a batch locates the earliest even when numbers repeat", () => {
  const first = { ...order, kitchenStartsAt: at(0), estimatedAt: at(10) };
  const later = { ...first, sessionId: "another-day", estimatedAt: at(20) };
  const previous = { at: now - 1000, waiting: new Set([later.sessionId, first.sessionId]) };
  const { started } = preparationStarts(previous, [later, first], now);
  assert.deepEqual(started, [first, later]);
  const one = preparationTarget([later]);
  assert.deepEqual(one.search, { tab: "progress", sessionId: later.sessionId });
  assert.equal(one.state.preparationStart, undefined);
  const batch = preparationTarget(started);
  assert.equal(batch.search.tab, "progress");
  assert.equal(batch.search.sessionId, undefined);
  assert.equal(batch.state.preparationStart, first.sessionId);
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
  assert.equal(
    orderingRestriction({ ...settings, status: "SCHEDULED_ONLY" }, "it", now),
    "Solo prenotazioni",
  );
});

test("the dedicated path can complete early, but never before release or for a table", () => {
  assert.equal(onlineClosureKind(bill, false), "PAID");
  assert.equal(onlineClosureKind(bill, true), null);
  assert.equal(onlineClosureKind({ ...bill, channel: "DINE_IN" }, false), null);
  assert.equal(onlineClosureKind({ ...bill, status: "CLOSED" }, false), null);
  assert.equal(closureKind(bill, "STAFF"), null);
  assert.equal(closureKind(bill, "OWNER"), null);
  const confirm = { kind: "PAID" as const, bill, onlineCompletion: true };
  assert.equal(
    closureRequest(confirm).path,
    "/api/staff/online/sessions/" + bill.sessionId + "/complete",
  );
  assert.equal(requiresCheck(confirm), false);
  assert.equal(requiresCheck({ ...confirm, onlineCompletion: false }), true);
  assert.equal(requiresCheck({ ...confirm, kind: "NO_SHOW" }), true);
  const refund = {
    ...bill,
    online: { ...order, payment: { paidCents: 3600, refundCents: null, refundedAt: null } },
  };
  assert.equal(requiresCheck({ ...confirm, bill: refund }), true);
  const voided = { ...bill, totalAmountCents: 0, cancelledItemCount: 2, newItemCount: 0 };
  assert.equal(onlineClosureKind(voided, false), "VOIDED");
  assert.equal(requiresCheck({ ...confirm, bill: voided, kind: "VOIDED" }), true);
  assert.equal(
    closureRequest({ ...confirm, bill: voided, kind: "VOIDED" }).path,
    "/api/staff/sessions/" + bill.sessionId + "/close-void",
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
