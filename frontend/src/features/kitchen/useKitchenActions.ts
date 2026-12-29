import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import type { CurrentAccount } from "@/features/accounts/api";
import { isSameAccount } from "@/features/accounts/queries";
import type { OrderLine } from "@/features/orders/api";
import { ApiError, errorMessage, withTimeout } from "@/lib/api";
import { displayName } from "@/lib/language";
import { sessionTitle } from "@/lib/session-label";
import { invalidateStoreViews } from "@/lib/store-views";
import { isLive, onLifecycleChange } from "@/lib/useLiveView";
import { useOperations } from "@/lib/useOperations";
import { usePendingMarkers } from "@/lib/usePendingMarkers";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import {
  cancelItem,
  kitchenKey,
  markReady,
  readKitchenOrder,
  type KitchenOrder,
  type KitchenPage,
} from "./api";
import { kitchenMessages } from "./messages";
import {
  canCancel,
  cancellationStatus,
  pendingKitchenKey,
  readPending,
  recoveryOutcome,
  type PendingKitchenAction,
} from "./state";

const markerOrder = (marker: PendingKitchenAction) => marker.orderId;

// Both the kitchen queue and online order detail cancel a line. Each checks its own
// current snapshot before submitting. They share the conditional write and GET recovery.
export function useKitchenActions(
  account: CurrentAccount,
  fresh: boolean,
  source: "queue" | "online",
) {
  const client = useQueryClient();
  const language = useStaffLanguage();
  const m = kitchenMessages[language];
  const { restaurantId, userId, role } = account;
  const scope = useMemo(() => kitchenKey({ restaurantId, userId }), [restaurantId, userId]);
  const sameAccount = useCallback(
    () => isSameAccount(client, { restaurantId, userId, role }),
    [client, restaurantId, userId, role],
  );

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [feedbackSessionId, setFeedbackSessionId] = useState<string>();
  // Orders with any operation running (write or recovery), and those with a write running.
  const [busy, setBusy] = useState<string[]>([]);
  const [writing, setWriting] = useState<string[]>([]);
  const ops = useOperations();
  const markers = usePendingMarkers({
    storageKey: pendingKitchenKey(restaurantId, userId),
    parse: readPending,
    idOf: markerOrder,
    recover,
  });
  const { recoverAll, discardStored } = markers;

  async function refresh() {
    await client.invalidateQueries({ queryKey: scope, refetchType: "active" });
    invalidateStoreViews(client, account, [
      "dining",
      "floor",
      "billing",
      "pass",
      "online-active",
      "history",
      "kitchen-count",
    ]);
  }

  // Puts an order returned by a write or recovery in place in every loaded page.
  async function acceptOrder(order: KitchenOrder, valid: () => boolean) {
    // Stop older list reads before applying a newer mutation/recovery result.
    await client.cancelQueries({ queryKey: scope });
    if (!valid()) return;
    client.setQueriesData<InfiniteData<KitchenPage>>({ queryKey: scope }, (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((item) => (item.id === order.id ? order : item)),
            })),
          }
        : data,
    );
    void refresh();
  }

  useEffect(() => {
    let mounted = true;
    const stop = onLifecycleChange(() => {
      // Results of work started before the change no longer apply; the pending markers stay.
      ops.cancelAll();
      setBusy([]);
      setWriting([]);
      // Reread the queue, without letting a read started before the change land after it.
      if (source === "online") {
        recoverAll();
        return;
      }
      const online = isLive();
      void client.cancelQueries({ queryKey: scope }).then(() => {
        if (mounted && online && sameAccount()) void client.invalidateQueries({ queryKey: scope });
      });
      recoverAll();
    });
    return () => {
      mounted = false;
      stop();
      if (source === "queue") void client.cancelQueries({ queryKey: scope });
      if (!sameAccount()) discardStored();
    };
  }, [ops, client, scope, sameAccount, recoverAll, discardStored, source]);

  async function recover(action: PendingKitchenAction) {
    if (!isLive() || !sameAccount()) return;
    const op = ops.start(action.orderId);
    if (!op) return;
    const current = () => op.isCurrent() && sameAccount();
    setBusy((ids) => [...ids, action.orderId]);
    try {
      const order = await readKitchenOrder(action.orderId, withTimeout(op.signal));
      if (!current()) return;
      if (order.sessionId !== action.sessionId) throw new Error("Invalid recovery session");
      await acceptOrder(order, current);
      if (!current()) return;
      markers.remove(action.orderId);
      setFeedbackSessionId(action.sessionId);
      const result = recoveryOutcome(
        action,
        order.items.find((i) => i.id === action.itemId)?.status,
      );
      setNotice(m.recovered(sessionTitle(order, language), result));
      setError("");
    } catch (e) {
      if (!current()) return;
      setFeedbackSessionId(action.sessionId);
      if (e instanceof ApiError && (e.code === "SESSION_CLOSED" || e.code === "ORDER_NOT_FOUND")) {
        markers.remove(action.orderId);
        if (source === "online") setError("");
        setNotice(m.recoveryClosed);
        void refresh();
      } else {
        if (source === "online") setNotice("");
        setError(errorMessage(e, m.recoveryUnknown, language));
      }
    } finally {
      if (op.finish()) setBusy((ids) => ids.filter((id) => id !== action.orderId));
    }
  }

  async function perform(order: KitchenOrder, item: OrderLine, kind: "ready" | "cancel") {
    if (!fresh || !isLive() || item.status !== "NEW" || markers.has(order.id) || !sameAccount())
      return;
    if (source === "online" && kind !== "cancel") return;
    if (kind === "cancel" && source === "queue") {
      const latest = client.getQueryData<InfiniteData<KitchenPage>>([...scope, "NEW"]);
      if (!canCancel(cancellationStatus(latest?.pages, order, item.id))) return;
    }
    const op = ops.start(order.id);
    if (!op) return;
    const current = () => op.isCurrent() && sameAccount();
    setBusy((ids) => [...ids, order.id]);
    setWriting((ids) => [...ids, order.id]);
    markers.add({ orderId: order.id, sessionId: order.sessionId, kind, itemId: item.id });
    try {
      const signal = withTimeout(op.signal);
      const result =
        kind === "cancel"
          ? await cancelItem(order.id, item.id, signal)
          : await markReady(order.id, item.id, signal);
      if (!current()) return;
      if (
        result.sessionId !== order.sessionId ||
        result.items.find((line) => line.id === item.id)?.status !==
          (kind === "ready" ? "READY" : "CANCELLED")
      )
        throw new Error("Invalid item operation result");
      await acceptOrder(result, current);
      if (!current()) return;
      markers.remove(order.id);
      setFeedbackSessionId(order.sessionId);
      // Feedback is replaced when the result arrives, not cleared on tap, so it does not flicker.
      setError("");
      const dish = displayName(item, order.defaultLanguage, language).text;
      setNotice(m.done(`${sessionTitle(result, language)} · ${dish} ×${item.quantity}`, kind));
      return result;
    } catch (e) {
      if (!current()) return;
      setFeedbackSessionId(order.sessionId);
      setNotice("");
      if (e instanceof ApiError && e.status < 500) {
        // A rejection is a definite answer: nothing was written, so nothing is left to recover.
        markers.remove(order.id);
        setError(errorMessage(e, undefined, language));
        if (e.status === 409) {
          // A cancellation confirmation cannot survive the target item becoming terminal.
          try {
            const updated = await readKitchenOrder(order.id, withTimeout(op.signal));
            if (current()) await acceptOrder(updated, current);
          } catch {
            if (current()) void refresh();
          }
        }
      } else setError(m.writeUnknown);
    } finally {
      if (op.finish()) {
        setBusy((ids) => ids.filter((id) => id !== order.id));
        setWriting((ids) => ids.filter((id) => id !== order.id));
      }
    }
  }

  return {
    feedbackSessionId,
    notice,
    error,
    busy,
    pending: markers.markers.filter((p) => !writing.includes(p.orderId)),
    lockedSession: (id: string) => markers.markers.some((p) => p.sessionId === id),
    storageWarning: markers.storageWarning,
    perform,
    recover,
    refresh,
    setNotice,
    clearError: () => setError(""),
    clearFeedback: () => {
      setError("");
      setNotice("");
    },
  };
}
