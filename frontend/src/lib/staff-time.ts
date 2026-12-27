import { calendarDate, formatShortDate, formatPickupDateTime, formatTime } from "./format.ts";
import type { Language } from "./language.ts";
import type { OnlineTicket, SessionChannel } from "./session-label.ts";
import { staffMessages } from "./staff-messages.ts";

// Compare local calendar days. Adding 24 hours to an instant can skip a day at a DST change.
export function daysFromToday(value: string, now: number) {
  return (Date.parse(calendarDate(value)) - Date.parse(calendarDate(now))) / 86_400_000;
}

function differentYear(value: string, now: number) {
  return calendarDate(value).slice(0, 4) !== calendarDate(now).slice(0, 4);
}

export function staffTime(value: string, language: Language, now: number, showToday = false) {
  const m = staffMessages[language];
  const time = formatTime(value, language);
  const days = daysFromToday(value, now);
  if (!days) return showToday ? m.today + " " + time : time;
  const includeYear = differentYear(value, now);
  if (!includeYear) {
    if (days === -1) return m.yesterday + " " + time;
    if (days === 1) return m.tomorrow + " " + time;
  }
  return formatShortDate(value, language, includeYear) + " " + time;
}

export function appointmentTime(value: string, language: Language, now: number) {
  return formatPickupDateTime(value, language, differentYear(value, now));
}

export function orderTime(
  channel: SessionChannel,
  ticket: OnlineTicket,
  language: Language,
  now: number,
) {
  const m = staffMessages[language];
  if (ticket.requestedPickupAt)
    return m.scheduledPickupAt(appointmentTime(ticket.requestedPickupAt, language, now));
  const expected = staffTime(ticket.estimatedAt, language, now);
  return channel === "DELIVERY" ? m.expectedDelivery(expected) : m.expectedPickup(expected);
}

export type Preparation = "scheduled" | "preparing" | "ready" | "cancelled";
export function deadline(at: string, now: number, phase?: Preparation) {
  const remaining = Date.parse(at) - now;
  if (phase === "ready" && remaining < 0) return "check";
  if (phase !== "preparing") return "normal";
  if (remaining < 0) return "overdue";
  return remaining <= 5 * 60_000 ? "soon" : "normal";
}

// The pending list is shared with the staff banner. Elapsed time is measured on the device.
export function restaurantNow(
  sample: { now: string; receivedAt: number } | undefined,
  now: number,
) {
  return sample ? Date.parse(sample.now) + Math.max(0, now - sample.receivedAt) : now;
}
