import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HomeSection } from "@/components/home-section";
import { activeSessionsQuery } from "@/features/billing/api";
import { canSettle } from "@/features/billing/state";
import { floorQuery } from "@/features/dining/api";
import { kitchenCountQuery } from "@/features/kitchen/api";
import { onlinePendingQuery } from "@/features/online/api";
import { staffMessages } from "@/lib/staff-messages";
import { useLiveActive } from "@/lib/useLiveView";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import type { CurrentAccount } from "./api";
import { accountMessages } from "./messages";
import type { StaffRoute } from "./state";

// A number that could not be read shows as a dash, never as zero.
function count<T>({ data, isError, fetchStatus }: UseQueryResult<T>, read: (data: T) => number) {
  return data === undefined || isError || fetchStatus === "paused" ? null : read(data);
}

// What is going on right now, as far as the restaurant's services reach. Each number leads to the page
// that handles it.
export function HomeNow({ account }: { account: CurrentAccount }) {
  const language = useStaffLanguage();
  const m = accountMessages[language].now;
  const owner = account.role === "OWNER";
  const active = useLiveActive();
  const bills = useQuery({
    ...activeSessionsQuery(account),
    enabled: owner && active,
    refetchInterval: owner && active ? 30_000 : false,
  });
  const { dineIn, online } = account.services;
  const floor = useQuery({ ...floorQuery(account), enabled: dineIn });
  const kitchen = useQuery(kitchenCountQuery(account));
  // The pending banner above every page already polls this list.
  const pending = useQuery({ ...onlinePendingQuery(account), enabled: online });
  const waiting = count(pending, (page) => page.items.length);
  const tiles: { to: StaffRoute; label: string; value: number | null; urgent?: boolean }[] = [
    ...(dineIn
      ? [
          {
            to: "/staff/floor" as const,
            label: m.tables,
            value: count(floor, ({ tables }) => tables.filter((table) => table.session).length),
          },
        ]
      : []),
    { to: "/staff/kitchen", label: m.kitchen, value: count(kitchen, (total) => total) },
    ...(owner
      ? [
          {
            to: "/staff/orders" as const,
            label: staffMessages[language].readyBills,
            value: active ? count(bills, ({ items }) => items.filter(canSettle).length) : null,
          },
        ]
      : []),
    ...(online
      ? [{ to: "/staff/online" as const, label: m.online, value: waiting, urgent: !!waiting }]
      : []),
  ];
  return (
    <HomeSection title={m.title}>
      <div
        className={cn(
          "grid gap-2 sm:gap-3",
          tiles.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "auto-cols-fr grid-flow-col",
        )}
      >
        {tiles.map(({ to, label, value, urgent }) => (
          <Link
            key={to}
            to={to}
            className={cn(
              "surface surface-action flex min-h-26 min-w-0 flex-col justify-between gap-3 px-2.5 py-3 sm:p-4",
              urgent && "border-transparent bg-warning text-warning-foreground",
              to === "/staff/orders" && !!value && "bg-success-soft text-success-soft-foreground",
            )}
          >
            {/* Three tiles share a 320px phone: a long word ("accettare") is hyphenated where the
                browser can, and only otherwise broken. */}
            <span className="text-sm leading-tight font-medium hyphens-auto wrap-break-word">
              {label}
            </span>
            <span className="text-3xl leading-none font-bold tabular-nums">{value ?? "–"}</span>
          </Link>
        ))}
      </div>
    </HomeSection>
  );
}
