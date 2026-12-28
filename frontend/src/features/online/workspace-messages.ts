import type { Language } from "@/lib/language";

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
};

export const workspaceMessages: Record<Language, typeof zh> = {
  zh,
  it: {
    tabs: { all: "Tutti", progress: "In corso", due: "Da chiudere" },
    future: "Ritiri programmati",
    complete: "Chiudi",
    void: "Annulla conto",
    empty: "Nessun ordine",
    noDue: "Nessun ordine da chiudere",
    more: "Altro",
    review: "Verifica annullamenti o rimborsi",
    previous: "Ci sono ordini dei giorni precedenti",
    prepTime: (time) => `Inizia a preparare alle ${time}`,
    start: (orders) => `Da preparare ora · ${orders}`,
    prepChoice: (held) =>
      held ? "Quando iniziare? Poi conferma l’addebito" : "Quando iniziare? Tocca per accettare",
    cancelLine: (name, amount) =>
      `Annullare ${name} (${amount})? L’operazione è definitiva. Sconto e consegna verranno ricalcolati. Avvisa il cliente.`,
    gone: "Ordine già gestito o non più disponibile. Controlla l’elenco aggiornato.",
    feePending: "Consegna da aggiungere",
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
    prepTime: (time) => `Start preparing at ${time}`,
    start: (orders) => `Start preparing now · ${orders}`,
    prepChoice: (held) =>
      held ? "When to start? Then confirm the charge" : "When to start? Tap to accept",
    cancelLine: (name, amount) =>
      `Cancel ${name} (${amount})? This can’t be undone. The discount and delivery fee will be recalculated. Tell the customer.`,
    gone: "Order already handled or no longer available. Check the latest list.",
    feePending: "Delivery fee to add",
  },
};
