import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CurrentAccount } from "@/features/accounts/api";
import { onlineOnly } from "@/features/accounts/state";
import { isSameAccount } from "@/features/accounts/queries";
import { ApiError, errorMessage, withTimeout } from "@/lib/api";
import { errorTranslations } from "@/lib/api-messages";
import { syncIsFresh } from "@/lib/live-view";
import { appointmentTime, restaurantNow, staffTime } from "@/lib/staff-time";
import { invalidateStoreViews } from "@/lib/store-views";
import { isLive, onLifecycleChange, useLiveView } from "@/lib/useLiveView";
import { useOperations } from "@/lib/useOperations";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import {
  acceptOnlineRequest,
  cancelReservation,
  onlineActiveQuery,
  onlineNotAcceptedQuery,
  onlinePendingQuery,
  onlinePendingKey,
  rejectOnlineRequest,
  type OnlinePendingPage,
  type OnlinePendingRequest,
} from "./api";
import { pickupMessages } from "./pickup-messages";
import { onlineOrdersMessages } from "./messages";
import {
  canCancelPickup,
  decisionCheck,
  decisionFailure,
  onlineSync,
  pendingDecisionIssue,
  type RejectReason,
  type ReservationCancelReason,
} from "./state";

type OrdersNotice = {
  tone: "success" | "warning" | "error";
  text: string;
  // Inline on a waiting card or in the reservation dialog.
  requestId?: string;
  // Page feedback also belongs to one detail after the selection changes.
  detailId?: string;
};

// The online orders page: the pending list (shared with the banner), the accepted orders in progress and
// the requests that ended without acceptance in the last day, all polled every 10 seconds while visible
// and online. Accept and reject persist no pending marker:
// each applies only to a request still waiting, so a repeat just gets ONLINE_REQUEST_CHANGED, and after
// an unknown result the refreshed list shows whether the request is still waiting.
export function useOnlineOrders(
  account: CurrentAccount,
  onDecision?: (id: string, sessionId?: string) => void,
) {
  const client = useQueryClient();
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const pickup = pickupMessages[language];
  const view = useLiveView();
  const [openedAt] = useState(Date.now);
  const polling = {
    enabled: view.active,
    refetchInterval: view.active ? 10_000 : false,
    refetchIntervalInBackground: false,
  } as const;
  // The layout polls pending requests across pages.
  const shared = onlineOnly(account) ? { ...polling, refetchInterval: false as const } : polling;
  const pending = useQuery({ ...onlinePendingQuery(account), ...shared });
  const active = useQuery({ ...onlineActiveQuery(account), ...polling });
  // Read only, so freshness never gates anything: it only follows the lists above.
  const notAccepted = useQuery({ ...onlineNotAcceptedQuery(account), ...polling });
  const sync = onlineSync(
    {
      pending: { at: pending.data?.receivedAt ?? 0, failed: pending.isError },
      active: { at: active.dataUpdatedAt, failed: active.isError },
      notAccepted: { at: notAccepted.dataUpdatedAt, failed: notAccepted.isError },
    },
    view,
    openedAt,
  );
  const fresh = sync.pending.fresh;
  const activeFresh = sync.active.fresh;
  const now = restaurantNow(pending.data, view.now);
  // A server-side closure can arrive while the history tab is open.
  const previous = useRef(active.data);
  useEffect(() => {
    const current = active.data;
    if (!current || !onlineOnly(account)) return;
    const ids = new Set(current.items.map((row) => row.sessionId));
    if (previous.current?.items.some((row) => !ids.has(row.sessionId)))
      invalidateStoreViews(client, account, ["history"]);
    previous.current = current;
  }, [account, active.data, client]);

  // Reread once when a reservation reaches its start between polls. The server confirms release.
  const due =
    !onlineOnly(account) &&
    active.data?.items.some(
      (order) =>
        order.awaitingPreparation &&
        order.kitchenStartsAt &&
        Date.parse(order.kitchenStartsAt) <= now,
    );
  useEffect(() => {
    if (due && view.active)
      invalidateStoreViews(client, account, ["online-active", "kitchen", "kitchen-count"]);
  }, [due, view.active, client, account]);

  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<OrdersNotice | null>(null);
  // Several requests can lose their response before the next list read. Keep these
  // locks separate from dismissible feedback so another order remains actionable.
  const [checks, setChecks] = useState<Record<string, number>>({});
  function checkState(id: string) {
    return decisionCheck(checks[id], pending.data?.receivedAt, fresh, sync.pending.stalled);
  }
  function checking(id: string) {
    const state = checkState(id);
    return state === "checking" || state === "failed";
  }
  const ops = useOperations();
  const cancellingId = useRef<string | null>(null);

  useEffect(
    () =>
      onLifecycleChange(() => {
        // Late answers no longer apply; the list read after the change shows what happened.
        if (cancellingId.current) {
          setNotice({
            tone: "warning",
            text: pickup.cancelUnknown,
            requestId: cancellingId.current,
          });
          cancellingId.current = null;
        }
        ops.cancelAll();
        setBusy(null);
      }),
    [ops, pickup.cancelUnknown],
  );

  // A decision changes the pending, active and not-accepted lists, and an acceptance the kitchen, pass
  // and bills.
  const refresh = useCallback(
    () =>
      invalidateStoreViews(client, account, [
        "online-pending",
        "online-active",
        "online-not-accepted",
        "kitchen",
        "kitchen-count",
        "pass",
        "billing",
        "history",
      ]),
    [client, account],
  );

  function decisionWarning(id: string, minutes?: number) {
    if (!fresh || checking(id)) return m.stale;
    const request = pending.data?.items.find((item) => item.id === id);
    const issue = pendingDecisionIssue(request, now, minutes);
    return issue ? errorTranslations[language][issue] : null;
  }

  // A poll or deadline can land between the last render and the tap.
  function canDecide(id: string, at: number, minutes?: number) {
    const latest = client.getQueryState<OnlinePendingPage>(onlinePendingKey(account));
    const page = latest?.data;
    return (
      !!page &&
      !checking(id) &&
      syncIsFresh(
        page.receivedAt,
        at,
        Math.max(openedAt, view.resumeAfter),
        isLive(),
        latest.status === "error",
      ) &&
      !pendingDecisionIssue(
        page.items.find((item) => item.id === id),
        restaurantNow(page, at),
        minutes,
      )
    );
  }

  async function decide(
    id: string,
    send: (signal: AbortSignal) => Promise<string | { text: string; sessionId: string }>,
    options: { canSend: boolean; number: number } | { canSend: boolean; inlineCancellation: true },
  ) {
    // Null means no write started: keep the confirmation open with its current warning.
    if (!options.canSend || busy || !isSameAccount(client, account)) return null;
    const inlineCancellation = "inlineCancellation" in options;
    const op = ops.start(id);
    if (!op) return null;
    const current = () => op.isCurrent() && isSameAccount(client, account);
    if (inlineCancellation) cancellingId.current = id;
    setBusy(id);
    setNotice(null);
    if (Object.keys(checks).length)
      setChecks(Object.fromEntries(Object.entries(checks).filter(([key]) => checking(key))));
    let done = false;
    try {
      const result = await send(withTimeout(op.signal));
      if (!current()) return false;
      onDecision?.(id, typeof result === "string" ? undefined : result.sessionId);
      setNotice({
        tone: "success",
        text: typeof result === "string" ? result : result.text,
        detailId: typeof result === "string" ? id : result.sessionId,
      });
      done = true;
    } catch (e) {
      if (!current()) return false;
      if (inlineCancellation) {
        const known = e instanceof ApiError && e.status < 500;
        setNotice({
          tone: known ? "error" : "warning",
          text: known ? errorMessage(e, undefined, language) : pickup.cancelUnknown,
          requestId: id,
        });
      } else {
        const error = e instanceof ApiError ? e : undefined;
        const failure = decisionFailure(error?.status, error?.code);
        if (failure === "unknown") {
          const before = client.getQueryData(onlinePendingQuery(account).queryKey)?.receivedAt ?? 0;
          setChecks((prev) => ({ ...prev, [id]: before }));
          // The card shows the check while the request is still in the list.
          setNotice({ tone: "warning", text: m.noLongerWaiting(options.number), requestId: id });
        } else if (failure === "changed") {
          setNotice({ tone: "warning", text: m.changed, detailId: id });
        } else {
          setNotice({
            tone: failure === "capture" || error?.status === 409 ? "warning" : "error",
            text:
              failure === "capture"
                ? (errorTranslations[language].ONLINE_PAYMENT_CAPTURE_FAILED ?? m.changed)
                : errorMessage(e, undefined, language),
            requestId: id,
          });
        }
      }
    } finally {
      if (op.finish()) {
        if (inlineCancellation) cancellingId.current = null;
        setBusy(null);
      }
      // Every outcome rereads the lists: success, a lost race and an unknown result alike.
      if (current()) refresh();
    }
    return done;
  }

  return {
    view,
    pending,
    active,
    notAccepted,
    fresh,
    activeFresh,
    sync,
    now,
    busy,
    notice:
      notice?.requestId &&
      checkState(notice.requestId) === "checked" &&
      !pending.data?.items.some((request) => request.id === notice.requestId)
        ? { tone: notice.tone, text: notice.text, detailId: notice.requestId }
        : notice,
    checkState,
    decisionWarning,
    clearNotice: () => setNotice(null),
    refresh,
    accept: (
      request: OnlinePendingRequest,
      minutes: number | undefined,
      fee: number | null,
      maxMeters: number | null,
    ) =>
      decide(
        request.id,
        async (signal) => {
          const order = await acceptOnlineRequest(request.id, minutes, fee, maxMeters, signal);
          const time = staffTime(order.estimatedAt, language, now);
          const text = order.requestedPickupAt
            ? `#${order.number} · ${pickupMessages[language].awaiting} · ${appointmentTime(order.requestedPickupAt, language, now)}`
            : order.channel === "DELIVERY"
              ? m.acceptedDelivery(order.number, time)
              : m.accepted(order.number, time);
          return { text, sessionId: order.sessionId };
        },
        { canSend: canDecide(request.id, Date.now(), minutes), number: request.number },
      ),
    reject: (request: OnlinePendingRequest, reason: RejectReason | null) =>
      decide(
        request.id,
        async (signal) => {
          await rejectOnlineRequest(request.id, reason, signal);
          return m.rejected(request.number);
        },
        { canSend: canDecide(request.id, Date.now()), number: request.number },
      ),
    cancelPickup: (sessionId: string, reason: ReservationCancelReason | null) =>
      decide(
        sessionId,
        async (signal) => {
          await cancelReservation(sessionId, reason, signal);
          return pickup.cancelled;
        },
        {
          canSend:
            activeFresh &&
            !active.isFetching &&
            active.data?.items.some(
              (order) =>
                order.sessionId === sessionId && canCancelPickup(order, now, onlineOnly(account)),
            ) === true,
          inlineCancellation: true,
        },
      ),
  };
}
