const restaurantsPage = "/platform/restaurants";
const messages = {
  zh: { title: "收费提醒", body: "打开后台查看", count: (count) => `${count} 家餐厅有收费提醒` },
  it: {
    title: "Avvisi sugli abbonamenti",
    body: "Apri l’area amministratore",
    count: (count) => (count === 1 ? "1 ristorante da seguire" : `${count} ristoranti da seguire`),
  },
  en: {
    title: "Subscription reminders",
    body: "Open the admin area",
    count: (count) =>
      count === 1 ? "1 restaurant to follow up" : `${count} restaurants to follow up`,
  },
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() ?? {};
  } catch {}
  const language = Object.hasOwn(messages, payload.language) ? payload.language : "en";
  const copy = messages[language];
  const batchCount = payload.count;
  event.waitUntil(
    self.registration.showNotification(copy.title, {
      body: Number.isInteger(batchCount) && batchCount > 0 ? copy.count(batchCount) : copy.body,
      tag: "subscription-reminders",
      renotify: true,
      lang: language === "zh" ? "zh-CN" : language,
      icon: "/icons/icon-192.png",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const target = new URL(restaurantsPage, self.location.origin).href;
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const client = windows.find((window) => {
        const path = new URL(window.url).pathname;
        return path === "/platform" || path.startsWith("/platform/");
      });
      if (client) {
        try {
          await client.focus();
          if (client.url === target || (await client.navigate(target))) return;
        } catch {
          // The selected window may have disappeared since matchAll.
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
