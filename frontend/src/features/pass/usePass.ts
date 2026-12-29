import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import type { CurrentAccount } from "@/features/accounts/api";
import { isSameAccount } from "@/features/accounts/queries";
import { useRestaurantTime } from "@/features/online/useRestaurantTime";
import { passChime } from "@/lib/alert-sound";
import { ApiError, errorMessage, withTimeout } from "@/lib/api";
import { displayName } from "@/lib/language";
import {
  syncIsFresh,
  syncIsStalled,
  watermarkAdvanced,
  type WatermarkBaseline,
} from "@/lib/live-view";
import { sessionTitle } from "@/lib/session-label";
import { useAlertSound } from "@/lib/useAlertSound";
import { isLive, onLifecycleChange, useLiveView } from "@/lib/useLiveView";
import { useOperations } from "@/lib/useOperations";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { uniqueBy } from "@/lib/utils";
import {
  handOverSession,
  markServed,
  passKey,
  readPass,
  type PassItem,
  type PassPage,
} from "./api";
import { passMessages } from "./messages";
import { passComplete, passSections, type PassTable } from "./state";

// Codes meaning another device or a closure got there first: the list, not this tap, is the truth.
const settled = new Set([
  "ORDER_ITEM_CHANGED",
  "ORDER_ITEM_NOT_FOUND",
  "SESSION_CLOSED",
  "SESSION_NOT_FOUND",
]);

// The pass screen: polls the dishes that are ready but not yet served, chimes when a new one is ready
// and marks a dish served, or a whole online order handed over. Serving is harmless to repeat, so it
// persists no pending marker.
export function usePass(account: CurrentAccount) {
  const client = useQueryClient();
  const language = useStaffLanguage();
  const m = passMessages[language];
  const { restaurantId, userId, role } = account;
  const key = useMemo(() => passKey({ restaurantId, userId }), [restaurantId, userId]);
  const sameAccount = useCallback(
    () => isSameAccount(client, { restaurantId, userId, role }),
    [client, restaurantId, userId, role],
  );

  const view = useLiveView();
  const now = useRestaurantTime(account, view.now);
  const [openedAt] = useState(Date.now);
  const query = useInfiniteQuery({
    queryKey: key,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => readPass(pageParam, signal),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: view.active,
    refetchInterval: view.active ? 10_000 : false,
    refetchIntervalInBackground: false,
  });
  const head = query.data?.pages[0];
  const fresh = syncIsFresh(
    head?.receivedAt ?? 0,
    view.now,
    Math.max(openedAt, view.resumeAfter),
    view.active,
    query.isError && !query.isFetchNextPageError,
  );
  const stalled = syncIsStalled(
    fresh,
    view.now,
    Math.max(view.resumeAfter, openedAt),
    view.active,
    query.isError,
  );

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string[]>([]);
  const { play, ...sound } = useAlertSound("tavoloflow:pass-sound", passChime);
  const baseline = useRef<WatermarkBaseline>(null);
  const ops = useOperations();

  const refresh = useCallback(() => client.invalidateQueries({ queryKey: key }), [client, key]);

  // Takes served dishes out of the cached list, after stopping older reads that could still hold them.
  async function removeServed(ids: readonly string[]) {
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<InfiniteData<PassPage>>(key, (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.filter((i) => !ids.includes(i.id)),
            })),
          }
        : data,
    );
  }

  useEffect(() => {
    // Late write responses are discarded on lifecycle changes; the refreshed list shows what happened.
    const stop = onLifecycleChange(() => {
      // Query already fetches on mount and re-enable. Only cancel a stale read on suspension.
      baseline.current = null;
      if (!isLive()) void client.cancelQueries({ queryKey: key });
      ops.cancelAll();
      setBusy([]);
    });
    return () => {
      stop();
      void client.cancelQueries({ queryKey: key });
    };
  }, [ops, client, key]);

  useEffect(() => {
    if (!head || !view.active || head.receivedAt < Math.max(openedAt, view.resumeAfter)) return;
    // Removing a served dish from the cache, or loading another page, is not a new poll.
    if (baseline.current && head.receivedAt <= baseline.current.at) return;
    const result = watermarkAdvanced(baseline.current, head.latestReadyAt, head.receivedAt);
    baseline.current = result.baseline;
    if (result.advanced) {
      // Server arrivals are an external event, announced even when audio is disabled.
      setNotice(m.arrived(head.totalCount));
      play();
    }
  }, [head, openedAt, view.active, view.resumeAfter, play, m]);

  // Both actions have one conditional write. On a lost response only re-read the pass.
  async function recordServed(
    id: string,
    items: readonly PassItem[],
    send: (signal: AbortSignal) => Promise<void>,
    feedback: { done: string; settled: string; unknown: string },
  ) {
    if (!fresh || !isLive() || !sameAccount()) return;
    const op = ops.start(id);
    if (!op) return;
    const current = () => op.isCurrent() && sameAccount();
    setBusy((ids) => [...ids, id]);
    try {
      await send(withTimeout(op.signal));
      if (!current()) return;
      await removeServed(items.map((item) => item.id));
      if (!current()) return;
      setError("");
      setNotice(feedback.done);
      void refresh();
    } catch (e) {
      if (!current()) return;
      if (e instanceof ApiError && settled.has(e.code)) {
        setError("");
        setNotice(feedback.settled);
      } else {
        setNotice("");
        setError(errorMessage(e, feedback.unknown, language));
      }
      await refresh();
    } finally {
      if (op.finish()) setBusy((ids) => ids.filter((key) => key !== id));
    }
  }

  function serve(item: PassItem) {
    if (item.channel !== "DINE_IN") return;
    const table = sessionTitle(item, language);
    const label = `${table} · ${displayName(item, item.defaultLanguage, language).text} ×${item.quantity}`;
    return recordServed(item.id, [item], (signal) => markServed(item, signal), {
      done: m.done(label),
      settled: m.settled(label),
      unknown: m.unknown(label),
    });
  }

  const items = uniqueBy(
    (query.data?.pages ?? []).flatMap((page) => page.items),
    (item) => item.id,
  );
  const sections = passSections(items);
  const complete = passComplete(query.data?.pages ?? [], items.length);
  const { hasNextPage, fetchNextPage, isFetching, isError } = query;
  // Continue only while an online order could be split across pages. A failed
  // continuation leaves the loaded dine-in dishes usable until the head expires.
  useEffect(() => {
    if (fresh && sections.online.length && hasNextPage && !isFetching && !isError)
      void fetchNextPage({ cancelRefetch: false });
  }, [fresh, sections.online.length, hasNextPage, isFetching, isError, fetchNextPage]);

  // Staff must see the complete bag before handing it over, even though the server
  // can stamp every waiting line independently of pagination.
  function handOver(table: PassTable) {
    if (
      !complete ||
      client.getQueryData(key) !== query.data ||
      table.cooking ||
      table.channel === "DINE_IN"
    )
      return;
    const label = sessionTitle(table, language);
    return recordServed(
      table.sessionId,
      table.items,
      (signal) => handOverSession(table.sessionId, signal),
      {
        done: m.handedOver(label, table.channel),
        settled: m.handoverSettled(label),
        unknown: m.handoverUnknown(label),
      },
    );
  }

  return {
    complete,
    query,
    head,
    items,
    sections,
    fresh,
    stalled,
    view,
    now,
    notice,
    error,
    busy,
    serve,
    handOver,
    refresh,
    ...sound,
  };
}
