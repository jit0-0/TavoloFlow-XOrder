import { expect, test, type Page } from "@playwright/test";

const id = (n: number) => "aaaaaaaa-bbbb-4ccc-a111-" + String(n).padStart(12, "0");
const sessionId = id(4);
const token = "z".repeat(43);

async function setup(page: Page, { mixed = false, paid = false, closed = false } = {}) {
  const now = Date.now();
  const time = (min: number) => new Date(now + min * 60000).toISOString();
  const item = {
    id: id(6),
    itemCode: "R1",
    nameEn: "Tonkotsu ramen",
    nameIt: "Ramen tonkotsu",
    nameZh: "豚骨拉面",
    quantity: 1,
    unitPriceCents: 1200,
    options: [],
    remark: null,
  };
  const pickup = time(closed ? -5 : 60);
  const request = {
    id: id(3),
    number: 7,
    fulfillment: "PICKUP",
    customerName: "Elena Rossi",
    customerPhone: "+390000000000",
    deliveryAddress: null,
    deliveryNotes: null,
    submittedAt: time(-2),
    expiresAt: time(8),
    defaultLanguage: "it",
    items: [item],
    itemsTotalCents: 1200,
    coupon: null,
    deliveryFeeCents: null,
    deliveryDistanceMeters: null,
    requestedPickupAt: pickup,
    availablePreparationMinutes: mixed ? [10, 20, 30, 45] : null,
    paid,
    heldCents: paid ? 1200 : null,
  };
  const active = {
    sessionId,
    number: 7,
    channel: "PICKUP",
    customerName: request.customerName,
    customerPhone: request.customerPhone,
    acceptedAt: time(0),
    estimatedAt: pickup,
    requestedPickupAt: pickup,
    kitchenStartsAt: null,
    awaitingPreparation: false,
    deliveryAddress: null,
    deliveryNotes: null,
    itemCount: 1,
    newItemCount: 1,
    readyItemCount: 0,
    deliveryFeeCents: null,
    paidCents: request.heldCents,
    coupon: null,
    totalAmountCents: 1200,
  };
  const writes: unknown[] = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice(4);
    if (path === "/staff/online/requests/" + request.id + "/accept") {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ json: active });
    }
    const items = [
      {
        ...item,
        status: closed ? "READY" : "NEW",
        readyAt: closed ? time(0) : null,
        cancelledAt: null,
      },
    ];
    const summary = {
      sessionId,
      channel: active.channel,
      tableId: null,
      tableLabel: null,
      online: {
        ...active,
        payment: paid
          ? { paidCents: 1200, refundCents: closed ? 0 : null, refundedAt: null }
          : null,
      },
      status: closed ? "CLOSED" : "ACTIVE",
      openedAt: time(-1),
      closedAt: closed ? time(0) : null,
      closeReason: closed ? "AUTO_CLOSED" : null,
      deliveryFeeCents: null,
      billVersion: 1,
      orderCount: 1,
      itemCount: 1,
      newItemCount: closed ? 0 : 1,
      cancelledItemCount: 0,
      totalAmountCents: 1200,
    };
    const detail = {
      summary,
      orders: [
        {
          id: id(5),
          sessionId,
          defaultLanguage: "it",
          createdAt: time(-1),
          status: closed ? "PROCESSED" : "NEW",
          processedAt: summary.closedAt,
          totalAmountCents: 1200,
          payableAmountCents: 1200,
          items,
        },
      ],
      nextCursor: null,
    };
    const date = time(0).slice(0, 10);
    const replies: Record<string, unknown> = {
      "/auth/me": {
        restaurantId: id(1),
        userId: id(2),
        username: "staff",
        role: "STAFF",
        restaurantName: "Demo Ramen",
        restaurantTheme: "LACQUER",
        services: { online: true, dineIn: mixed },
        mustChangePassword: false,
      },
      "/staff/push/key": { publicKey: null },
      "/auth/csrf": { token: "test" },
      "/staff/online/pending": {
        items: writes.length || closed ? [] : [request],
        now: time(0),
        delivery: null,
      },
      "/staff/online/active": { items: writes.length && !closed ? [active] : [] },
      "/staff/online/not-accepted": { items: [], now: time(0) },
      "/staff/online/settings": {
        status: "OPEN",
        publicPhone: "+390000000000",
        hours: [],
        pausedUntil: null,
        nextOpensAt: null,
      },
      ["/staff/sessions/" + sessionId]: summary,
      ["/staff/sessions/" + sessionId + "/bill"]: detail,
      "/staff/history": {
        items: closed ? [summary] : [],
        totalCount: closed ? 1 : 0,
        fromDate: date,
        toDate: date,
        timeZone: "Europe/Rome",
        nextCursor: null,
      },
      ["/staff/history/" + sessionId]: detail,
      ["/public/online-orders/" + token]: {
        ...request,
        restaurant: {
          id: id(1),
          slug: "demo",
          name: "Demo Ramen",
          defaultLanguage: "en",
          currencyCode: "EUR",
          theme: "LACQUER",
          dineInEnabled: false,
          publicPhone: "+390000000000",
        },
        items,
        phase: "ACCEPTED",
        sessionStatus: summary.status,
        closeReason: summary.closeReason,
        estimatedAt: pickup,
        awaitingPreparation: false,
        pickupTimeReached: true,
        totalAmountCents: 1200,
        payment: null,
      },
    };
    return path in replies
      ? route.fulfill({ json: replies[path] })
      : route.fulfill({ status: 404, json: {} });
  });
  return {
    writes,
    close() {
      closed = true;
    },
  };
}

for (const [language, accept, history, automatic] of [
  ["en", "Accept", "History", "Auto-closed"],
  ["zh", "接单", "历史", "自动完成"],
  ["it", "Accetta", "Storico", "Chiusura automatica"],
]) {
  test(
    "scheduled pickup goes straight to acceptance and shared staff history in " + language,
    async ({ page }) => {
      const shop = await setup(page);
      await page.addInitScript(
        (lang) => localStorage.setItem("tavoloflow:staff-language", lang),
        language,
      );
      await page.goto("/staff/online");
      await page.getByText("Elena Rossi").click();
      await page.getByRole("button", { name: accept, exact: true }).click();
      await expect(page).toHaveURL(new RegExp("sessionId=" + sessionId));
      expect(shop.writes).toEqual([{ deliveryFeeCents: null, deliveryTierMaxMeters: null }]);
      await page.keyboard.press("Escape");
      await page.getByRole("tab", { name: history, exact: true }).click();
      await expect(page).toHaveURL(/tab=history/);
      shop.close();
      await expect(page.getByText(automatic, { exact: true })).toBeVisible({ timeout: 15000 });
      await page.getByRole("button", { name: /Elena Rossi/ }).click();
      await expect(
        page
          .getByRole("dialog")
          .getByText(/ramen|拉面/i)
          .first(),
      ).toBeVisible();
      await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await page.goto("/staff/history");
      await expect(page.getByText(automatic, { exact: true })).toBeVisible();
    },
  );
}

test("a scheduled card charge still needs confirmation", async ({ page }) => {
  const shop = await setup(page, { paid: true });
  await page.goto("/staff/online");
  await page.getByText("Elena Rossi").click();
  const accept = page.getByRole("button", { name: "Accept and charge" });
  await accept.click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(shop.writes).toHaveLength(0);
  await page.getByRole("alertdialog").getByRole("button", { name: "Accept and charge" }).click();
  await expect.poll(() => shop.writes.length).toBe(1);
});

test("mixed restaurants still choose a preparation time", async ({ page }) => {
  await setup(page, { mixed: true });
  await page.goto("/staff/online");
  await expect(page.getByRole("button", { name: /start preparing .* before pickup/ })).toHaveCount(
    4,
  );
});

test("automatic closure never claims collection or preparation on the status page", async ({
  page,
}) => {
  await setup(page, { closed: true });
  await page.goto("/o/" + token);
  await expect(page.getByText("Order accepted", { exact: true })).toBeVisible();
  await expect(page.getByText(/Collected|Ready to collect|Preparing your order/)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Order progress" })).toHaveCount(0);
});
