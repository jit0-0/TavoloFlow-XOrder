import { CalendarClock, Clock3, TriangleAlert } from "lucide-react";
import { formatDateMinute, formatPickupDateTime, minutesSince } from "@/lib/format";
import type { OnlineTicket, SessionChannel } from "@/lib/session-label";
import { staffMessages } from "@/lib/staff-messages";
import { daysFromToday, deadline, orderTime, staffTime, type Preparation } from "@/lib/staff-time";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";

const tones = {
  normal: "text-info-soft-foreground",
  soon: "bg-warning-soft text-warning-soft-foreground",
  check: "bg-warning-soft text-warning-soft-foreground",
  overdue: "bg-destructive-soft text-destructive-soft-foreground",
};

export function OrderTime({
  ticket,
  channel,
  now,
  phase,
}: {
  ticket: OnlineTicket & { kitchenStartsAt?: string | null };
  channel: SessionChannel;
  now: number;
  phase?: Preparation;
}) {
  const language = useStaffLanguage();
  const m = staffMessages[language];
  const target = ticket.requestedPickupAt ?? ticket.estimatedAt;
  const level = deadline(target, now, phase);
  const Icon =
    level !== "normal" ? TriangleAlert : ticket.requestedPickupAt ? CalendarClock : Clock3;
  const start = ticket.kitchenStartsAt;
  return (
    <span
      className={cn(
        "flex min-w-0 items-start gap-1.5 text-sm leading-5 font-semibold tabular-nums",
        tones[level],
        level !== "normal" && "rounded-lg px-2.5 py-1.5",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 wrap-break-word">
        <span className="block text-base leading-tight">
          {orderTime(channel, ticket, language, now)}
        </span>
        {phase === "scheduled" && (
          <span className="mt-1 block font-medium">
            {!start
              ? m.waitingStart
              : Date.parse(start) > now
                ? m.kitchenAt(staffTime(start, language, now, true))
                : m.checkingStart}
          </span>
        )}
        {level === "soon" && m.soon}
        {level === "check" && m.checkTime}
        {level === "overdue" && m.overdue(minutesSince(target, now))}
      </span>
    </span>
  );
}

// A booking made on a previous day is expected. Flag it only after its pickup day.
export function OpenedAt({
  at,
  now,
  appointment,
  tableSummary,
}: {
  at: string;
  now: number;
  appointment?: string | null;
  tableSummary?: (time: string) => string;
}) {
  const language = useStaffLanguage();
  const m = staffMessages[language];
  const old = daysFromToday(appointment ?? at, now) < 0;
  return (
    <span
      className={cn(
        "block text-sm tabular-nums",
        old ? "font-semibold text-warning-soft-foreground" : "text-muted-foreground",
      )}
    >
      {(tableSummary ?? m.acceptedAt)(staffTime(at, language, now))}
      {old && <> · {m.previousVisit}</>}
    </span>
  );
}

// Use the frozen confirmation's absolute dates, even if midnight passes with the dialog open.
export function OrderIdentity({
  ticket,
  acceptedAt,
  submittedAt,
  channel,
}: {
  ticket: { number: number; customerName: string | null; requestedPickupAt?: string | null };
  channel: SessionChannel;
  acceptedAt?: string;
  submittedAt?: string;
}) {
  const language = useStaffLanguage();
  const m = staffMessages[language];
  return (
    <div className="min-w-0 space-y-1 text-sm tabular-nums">
      <p className="font-semibold wrap-break-word">
        {(channel === "DELIVERY" ? m.delivery : m.pickup)(ticket.number)}
        {ticket.customerName && <> · {ticket.customerName}</>}
      </p>
      {ticket.requestedPickupAt && (
        <p className="font-semibold text-info-soft-foreground">
          {m.scheduledPickupAt(formatPickupDateTime(ticket.requestedPickupAt, language, true))}
        </p>
      )}
      {acceptedAt && <p>{m.acceptedAt(formatDateMinute(acceptedAt, language))}</p>}
      {submittedAt && <p>{m.submittedAt(formatDateMinute(submittedAt, language))}</p>}
    </div>
  );
}
