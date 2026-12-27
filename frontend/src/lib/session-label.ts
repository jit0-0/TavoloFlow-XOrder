import { orderTime } from "./staff-time.ts";
import type { Language } from "./language.ts";
import { staffMessages } from "./staff-messages.ts";

// How store pages name a session in every channel: a dine-in visit by its table, an accepted online
// order by its daily number, customer name and estimated time. Kitchen, pass, bill and history share it.
export type SessionChannel = "DINE_IN" | "PICKUP" | "DELIVERY";
export type OnlineTicket = {
  number: number;
  customerName: string | null;
  estimatedAt: string;
  requestedPickupAt?: string | null;
};
export type SessionNaming = {
  channel: SessionChannel;
  tableLabel: string | null;
  online: OnlineTicket | null;
};

// A response names its session: dine-in by a table label, online by its ticket.
export function namesSession(session: SessionNaming) {
  return session.channel === "DINE_IN"
    ? typeof session.tableLabel === "string"
    : (session.channel === "PICKUP" || session.channel === "DELIVERY") &&
        !!session.online &&
        Number.isInteger(session.online.number);
}

// "5 桌", "Ritiro #12", "Delivery #12".
export function sessionTitle(session: SessionNaming, language: Language) {
  const m = staffMessages[language];
  if (session.channel === "DINE_IN" || !session.online) return m.table(session.tableLabel ?? "—");
  return session.channel === "PICKUP"
    ? m.pickup(session.online.number)
    : m.delivery(session.online.number);
}

// Online tickets show the agreed appointment or, for immediate orders, the estimated time.
export function sessionDetail(session: SessionNaming, language: Language, now = Date.now()) {
  if (session.channel === "DINE_IN" || !session.online) return null;
  return {
    name: session.online.customerName,
    time: orderTime(session.channel, session.online, language, now),
  };
}

// One line for notices, dialog titles and labels: "Ritiro #12 · Marco · Ritiro previsto · 18:25".
export function sessionText(session: SessionNaming, language: Language, now = Date.now()) {
  const detail = sessionDetail(session, language, now);
  return [sessionTitle(session, language), detail?.name, detail?.time].filter(Boolean).join(" · ");
}
