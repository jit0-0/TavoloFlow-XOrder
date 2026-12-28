import { useCallback, useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { CurrentAccount } from "@/features/accounts/api";
import { useRestaurantTime } from "@/features/online/useRestaurantTime";
import { orderChime } from "@/lib/alert-sound";
import { syncIsFresh, syncIsStalled } from "@/lib/live-view";
import { useAlertSound } from "@/lib/useAlertSound";
import { useLiveView } from "@/lib/useLiveView";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { uniqueBy } from "@/lib/utils";
import { kitchenKey, readKitchen } from "./api";
import { kitchenMessages } from "./messages";
import {
  dishGroups,
  kitchenViewKey,
  readKitchenView,
  type KitchenView,
  type OrderStatus,
} from "./state";
import { useKitchenCategories } from "./useKitchenCategories";
import { useKitchenChime } from "./useKitchenChime";
import { useKitchenActions } from "./useKitchenActions";

function readView(): KitchenView {
  try {
    return readKitchenView(localStorage.getItem(kitchenViewKey));
  } catch {
    return "DISHES";
  }
}

// Processed leaves the stored choice alone, so the screen reopens on the view it last worked in.
function saveView(view: KitchenView) {
  if (view === "PROCESSED") return;
  try {
    if (view === "NEW") localStorage.setItem(kitchenViewKey, "NEW");
    else localStorage.removeItem(kitchenViewKey);
  } catch {
    /* The tabs still switch for this page without storage. */
  }
}

// The kitchen queue: polls the open visits' orders, announces new ones and marks each line READY or
// CANCELLED. Writes need a fresh view; each one is marked before its POST so that a lost result is
// checked by GET, and one operation at a time runs per order.
export function useKitchen(account: CurrentAccount) {
  const language = useStaffLanguage();
  const m = kitchenMessages[language];
  const scope = kitchenKey(account);
  // Data counts as synced only after a poll received since this page opened or last resumed.
  const live = useLiveView();
  const now = useRestaurantTime(account, live.now);
  const [openedAt] = useState(Date.now);
  const resumedAt = Math.max(live.resumeAfter, openedAt);
  const [view, setView] = useState<KitchenView>(readView);
  const [switchedAt, setSwitchedAt] = useState(0);
  const status: OrderStatus = view === "PROCESSED" ? "PROCESSED" : "NEW";
  const query = useInfiniteQuery({
    queryKey: [...scope, status],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => readKitchen(status, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: live.active,
    refetchInterval: live.active ? 10_000 : false,
    refetchIntervalInBackground: false,
  });
  const head = query.data?.pages[0];
  const fresh = syncIsFresh(head?.receivedAt ?? 0, live.now, resumedAt, live.active, query.isError);
  const stalled = syncIsStalled(
    fresh,
    live.now,
    Math.max(resumedAt, switchedAt),
    live.active,
    query.isError,
  );
  // Restaurant-wide figures (pending count, last sync) come from the newest poll of any tab, so they
  // stay in place while a newly selected tab loads.
  const [summary, setSummary] = useState(head);
  if (head && head.receivedAt > (summary?.receivedAt ?? 0)) setSummary(head);
  const orders = useMemo(
    () =>
      uniqueBy(
        (query.data?.pages ?? []).flatMap((page) => page.items),
        (order) => order.id,
      ).filter((order) => order.status === status),
    [query.data, status],
  );

  const categories = useKitchenCategories(account, live.active);
  const { filter, hidden } = categories;

  const actions = useKitchenActions(account, fresh, "queue");
  const { setNotice } = actions;
  const { play, ...sound } = useAlertSound("tavoloflow:kitchen-sound", orderChime);

  // A screen hiding categories judges its own new lines only while every NEW order is loaded.
  const screenLines = useMemo(
    () =>
      filter && status === "NEW" && !query.hasNextPage
        ? orders.flatMap((order) =>
            order.items.filter((i) => i.status === "NEW" && filter(i)).map((i) => i.id),
          )
        : null,
    [filter, status, query.hasNextPage, orders],
  );
  const announce = useCallback(
    (added: number | null) => {
      // Server arrivals are an external event, announced even when audio is disabled.
      setNotice(added !== null ? m.screenArrivals(added) : m.arrivals(head?.pendingCount ?? 0));
      play();
    },
    [m, head?.pendingCount, play, setNotice],
  );
  useKitchenChime({ head, active: live.active, resumedAt, screenLines, hidden, announce });

  return {
    view,
    status,
    // A tab's cached orders stay writable while younger than 30 seconds, like any poll; the switch only
    // restarts the grace period before an unfinished first load is reported. The two NEW views share
    // one query, so switching between them changes nothing to wait for.
    setView: (next: KitchenView) => {
      if (next === view) return;
      if ((next === "PROCESSED") !== (status === "PROCESSED")) setSwitchedAt(Date.now());
      setView(next);
      saveView(next);
      actions.clearError();
    },
    query,
    head,
    summary,
    orders,
    dishes: view === "DISHES" ? dishGroups(orders, filter ?? undefined) : [],
    categories,
    fresh,
    stalled,
    active: live.active,
    now,
    ...sound,
    ...actions,
  };
}
