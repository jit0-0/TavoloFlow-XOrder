import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import type { CurrentAccount } from "@/features/accounts/api";
import { orderChime } from "@/lib/alert-sound";
import { syncIsFresh } from "@/lib/live-view";
import { useAlertSound } from "@/lib/useAlertSound";
import { useLiveView } from "@/lib/useLiveView";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { staffMessages } from "@/lib/staff-messages";
import { type OnlineActiveOrder, onlineActiveQuery, onlineActiveKey } from "./api";
import { onlineOrdersMessages } from "./messages";
import { PreparationContext } from "./preparation-context";
import { useRestaurantTime } from "./useRestaurantTime";
import { preparationStarts } from "./workspace";
import { workspaceMessages } from "./workspace-messages";

// Treat a successful read as an external arrival event, just as on the kitchen screen.
function usePreparationChime(
  orders: OnlineActiveOrder[] | undefined,
  at: number,
  announce: (orders: OnlineActiveOrder[]) => void,
) {
  const previous = useRef<ReturnType<typeof preparationStarts>["sample"] | null>(null);
  useEffect(() => {
    if (!orders) {
      previous.current = null;
      announce([]);
      return;
    }
    const { sample, started } = preparationStarts(previous.current, orders, at);
    previous.current = sample;
    if (started.length) announce(started);
  }, [orders, at, announce]);
}

// Mounted once for the signed-in store. Switching pages keeps the same timer and baseline.
export function PreparationAlerts({
  account,
  children,
}: {
  account: CurrentAccount;
  children: ReactNode;
}) {
  const view = useLiveView();
  const client = useQueryClient();
  const now = useRestaurantTime(account, view.now);
  const query = useQuery({
    ...onlineActiveQuery(account),
    enabled: view.active,
    refetchInterval: view.active ? 10_000 : false,
  });
  const { play } = useAlertSound(null, orderChime);
  const [openedAt] = useState(Date.now);
  const [alerts, setAlerts] = useState<{ sessionId: string; number: number }[]>([]);
  const dismiss = useCallback(() => setAlerts([]), []);
  const fresh = syncIsFresh(
    query.dataUpdatedAt,
    view.now,
    Math.max(openedAt, view.resumeAfter),
    view.active,
    query.isError,
  );
  const due = query.data?.items.some(
    (o) => o.awaitingPreparation && o.kitchenStartsAt && Date.parse(o.kitchenStartsAt) <= now,
  );
  useEffect(() => {
    if (due && view.active) void client.invalidateQueries({ queryKey: onlineActiveKey(account) });
  }, [due, view.active, account, client]);
  const announce = useCallback(
    (started: OnlineActiveOrder[]) => {
      if (started.length) play();
      setAlerts(started.map(({ sessionId, number }) => ({ sessionId, number })));
    },
    [play],
  );
  usePreparationChime(fresh ? query.data?.items : undefined, query.dataUpdatedAt, announce);
  useEffect(() => {
    if (!alerts.length) return;
    const timer = window.setTimeout(dismiss, 30_000);
    return () => window.clearTimeout(timer);
  }, [alerts, dismiss]);
  const numbers = alerts
    .filter((a) => query.data?.items.some((o) => o.sessionId === a.sessionId))
    .map((a) => a.number);
  return (
    <PreparationContext.Provider value={numbers.length ? { numbers, dismiss } : null}>
      {children}
    </PreparationContext.Provider>
  );
}

export function PreparationNotice() {
  const alert = useContext(PreparationContext);
  const language = useStaffLanguage();
  if (!alert) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-1 rounded-xl bg-info-soft px-3 text-sm text-info-soft-foreground"
    >
      <span className="min-w-0 flex-1 font-semibold wrap-break-word">
        {workspaceMessages[language].start(alert.numbers.map((n) => "#" + n).join(", "))}
      </span>
      <Link
        className={buttonVariants({ variant: "ghost" })}
        to="/staff/online"
        search={{ tab: "progress" }}
        onClick={alert.dismiss}
      >
        {onlineOrdersMessages[language].view}
      </Link>
      <Button
        variant="ghost"
        size="icon"
        aria-label={staffMessages[language].close}
        onClick={alert.dismiss}
      >
        <X />
      </Button>
    </div>
  );
}
