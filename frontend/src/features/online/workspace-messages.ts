import type { Language } from "@/lib/language";
import { formatMoney, formatWeekdayClosingTime } from "../../lib/format.ts";
import { staffMessages } from "../../lib/staff-messages.ts";
import { staffTime } from "../../lib/staff-time.ts";
import { billingMessages } from "../billing/messages.ts";
import type { OnlineActiveOrder, OnlinePendingRequest, OnlineSettings } from "./api.ts";
import { onlineMessages, onlineOrdersMessages } from "./messages.ts";
import { requestAmount } from "./state.ts";

const zh = {
  tabs: { all: "全部", progress: "进行中", due: "待完成" },
  future: "未来预约",
  complete: "完成",
  void: "作废",
  empty: "暂无订单",
  noDue: "暂无待完成订单",
  more: "更多",
  review: "有取消或退款，请核对",
  previous: "包含前一天或更早的订单",
  prepTime: (time: string) => `${time} 开始备餐`,
  start: (orders: string) => `现在开始备餐 · ${orders}`,
  prepChoice: (held: boolean): string =>
    held ? "什么时候开始备餐？选好后确认扣款" : "什么时候开始备餐？点选即接单",
  cancelLine: (name: string, amount: string) =>
    `取消 ${name}（${amount}）？此操作无法撤销，优惠和配送费将重新计算。请告知顾客。`,
  gone: "该订单已处理或不再可用，请查看最新列表。",
  feePending: "另计配送费",
  statusUnknown: "暂时无法确认接单状态",
  resume: (time: string) => `已暂停 · ${time} 恢复`,
  opens: (time: string) => `营业时间外 · ${time} 开始接单`,
};

export const workspaceMessages: Record<Language, typeof zh> = {
  zh,
  it: {
    tabs: { all: "Tutti", progress: "In corso", due: "Da chiudere" },
    future: "Ritiri programmati",
    complete: "Completa",
    void: "Annulla conto",
    empty: "Nessun ordine",
    noDue: "Nessun ordine da chiudere",
    more: "Altro",
    review: "Verifica annullamenti o rimborsi",
    previous: "Ci sono ordini dei giorni precedenti",
    prepTime: (time) => `Inizio preparazione · ${time}`,
    start: (orders) => `Da preparare ora · ${orders}`,
    prepChoice: (held) =>
      held ? "Quando iniziare? Poi conferma l’addebito" : "Quando iniziare? Tocca per accettare",
    cancelLine: (name, amount) =>
      `Annullare ${name} (${amount})? L’operazione è definitiva. Sconto e consegna verranno ricalcolati. Avvisa il cliente.`,
    gone: "Ordine già gestito o non più disponibile. Controlla l’elenco aggiornato.",
    feePending: "Consegna da aggiungere",
    statusUnknown: "Stato degli ordini online non disponibile",
    resume: (time) => `In pausa · Ripresa ${time}`,
    opens: (time) => `Fuori orario · Riapertura ${time}`,
  },
  en: {
    tabs: { all: "All", progress: "In progress", due: "To complete" },
    future: "Scheduled pickups",
    complete: "Complete",
    void: "Void bill",
    empty: "No orders",
    noDue: "No orders to complete",
    more: "More",
    review: "Check cancellations or refunds",
    previous: "Includes orders from earlier days",
    prepTime: (time) => `Prep starts · ${time}`,
    start: (orders) => `Start preparing now · ${orders}`,
    prepChoice: (held) =>
      held ? "When to start? Then confirm the charge" : "When to start? Tap to accept",
    cancelLine: (name, amount) =>
      `Cancel ${name} (${amount})? This can’t be undone. The discount and delivery fee will be recalculated. Tell the customer.`,
    gone: "Order already handled or no longer available. Check the latest list.",
    feePending: "Delivery fee to add",
    statusUnknown: "Online ordering status unavailable",
    resume: (time) => `Paused · Resumes ${time}`,
    opens: (time) => `Closed · Opens ${time}`,
  },
};

// Keep the list and the pinned title in agreement, even when the amount charged
// differs from the bill after a cancellation.
export function paymentLabel(order: OnlinePendingRequest | OnlineActiveOrder, language: Language) {
  const m = onlineOrdersMessages[language];
  const b = billingMessages[language].online;
  const money = (cents: number) => formatMoney(cents, language);
  if ("id" in order) {
    if (order.heldCents !== null) return m.cardHold + " · " + money(order.heldCents);
    const amount = money(requestAmount(order));
    return order.fulfillment === "DELIVERY" && order.deliveryFeeCents === null
      ? m.subtotal(amount)
      : m.toCollect(amount);
  }
  const total = money(order.totalAmountCents);
  if (order.paidCents === null)
    return order.totalAmountCents === 0 ? staffMessages[language].unpaidZero : m.toCollect(total);
  const paid = b.paidOnline(money(order.paidCents));
  return order.paidCents === order.totalAmountCents
    ? paid
    : paid + " · " + b.billTotal + " " + total;
}

export function orderingRestriction(
  settings: Pick<
    OnlineSettings,
    "status" | "publicPhone" | "hours" | "pausedUntil" | "nextOpensAt"
  >,
  language: Language,
  now: number,
) {
  const m = onlineMessages[language];
  const w = workspaceMessages[language];
  switch (settings.status) {
    case "OPEN":
      return null;
    case "BUSY":
      return m.busy;
    case "SUSPENDED":
      return m.suspended;
    case "SCHEDULED_ONLY":
      return m.scheduledOnly;
    case "PAUSED":
      return settings.pausedUntil
        ? w.resume(formatWeekdayClosingTime(settings.pausedUntil, language))
        : m.paused;
    case "CLOSED_HOURS":
    case "NOT_OFFERED": {
      const missing = [
        !settings.publicPhone && m.missingPhone,
        !settings.hours.length && m.missingHours,
      ].filter((reason) => typeof reason === "string");
      if (missing.length) return m.notTaking(missing);
      if (settings.status === "NOT_OFFERED") return m.notOffered;
      return settings.nextOpensAt
        ? w.opens(staffTime(settings.nextOpensAt, language, now))
        : m.closedHours;
    }
  }
}
