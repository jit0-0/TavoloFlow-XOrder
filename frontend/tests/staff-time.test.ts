import test from "node:test";
import assert from "node:assert/strict";
import {
  appointmentTime,
  daysFromToday,
  deadline,
  orderTime,
  restaurantNow,
  staffTime,
} from "../src/lib/staff-time.ts";
import { checkoutLabel } from "../src/lib/staff-messages.ts";

test("staff times roll over at Rome midnight, including short and long local days", () => {
  const now = Date.parse("2026-12-27T23:01:00Z");
  assert.equal(staffTime("2026-12-27T22:59:00Z", "zh", now), "昨天 23:59");
  assert.equal(staffTime("2026-12-28T06:30:00Z", "zh", now, true), "今天 07:30");
  assert.equal(staffTime("2026-12-29T06:30:00Z", "en", now), "tomorrow 07:30");
  assert.equal(staffTime("2026-12-27T22:59:00Z", "it", now), "ieri 23:59");
  assert.equal(daysFromToday("2026-03-29T22:00:00Z", Date.parse("2026-03-28T23:00:00Z")), 1);
  assert.equal(daysFromToday("2026-10-25T23:00:00Z", Date.parse("2026-10-24T22:00:00Z")), 1);
  const next = "2026-12-31T23:10:00Z";
  for (const lang of ["zh", "it", "en"] as const) {
    assert.match(appointmentTime(next, lang, now), /2027.*00:10/);
    assert.match(staffTime(next, lang, now), /2027.*00:10/);
  }
});

test("an appointment stays dated and distinct from pickup and delivery estimates", () => {
  const now = Date.parse("2026-12-27T08:22:00Z");
  const ticket = { number: 1, customerName: "Anna", estimatedAt: "2026-12-27T08:25:00Z" };
  assert.equal(orderTime("DELIVERY", ticket, "zh", now), "预计送达 09:25");
  assert.equal(orderTime("PICKUP", ticket, "zh", now), "预计取餐 09:25");
  assert.match(
    orderTime("PICKUP", { ...ticket, requestedPickupAt: "2026-12-28T07:00:00Z" }, "zh", now),
    /^预约取餐 · 12月28日.*周一.*08:00$/,
  );
  assert.equal(checkoutLabel("DELIVERY", true, "zh"), "核对送达");
  assert.equal(checkoutLabel("PICKUP", true, "zh"), "核对取餐");
  assert.equal(checkoutLabel("PICKUP", false, "zh"), "去结账");
});

test("only dishes still in preparation are urgent five minutes before the target and late afterwards", () => {
  const at = "2026-12-27T08:25:00Z";
  const now = Date.parse(at);
  assert.equal(deadline(at, now - 300001, "preparing"), "normal");
  assert.equal(deadline(at, now - 300000, "preparing"), "soon");
  assert.equal(deadline(at, now, "preparing"), "soon");
  assert.equal(deadline(at, now + 1, "preparing"), "overdue");
  assert.equal(deadline(at, now + 1, "ready"), "check");
  assert.equal(deadline(at, now - 1000, "ready"), "normal");
  assert.equal(deadline(at, now + 1, "cancelled"), "normal");
  assert.equal(deadline(at, now + 1, "scheduled"), "normal");
  assert.equal(restaurantNow({ now: at, receivedAt: 1000 }, 3000), now + 2000);
  assert.equal(restaurantNow(undefined, 3000), 3000);
});
