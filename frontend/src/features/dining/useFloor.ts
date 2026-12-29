import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CurrentAccount } from "@/features/accounts/api";
import { ApiError, errorMessage, withTimeout } from "@/lib/api";
import { invalidateStoreViews } from "@/lib/store-views";
import { syncIsFresh, syncIsStalled } from "@/lib/live-view";
import { isLive, onLifecycleChange, useLiveView } from "@/lib/useLiveView";
import { useOperations } from "@/lib/useOperations";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import {
  floorKey,
  floorQuery,
  openTable,
  readFloor,
  readStaffJoinCode,
  sessionKey,
  sessionQuery,
  setAcceptingOrders,
  type CodeResult,
  type FloorTable,
} from "./api";
import { diningMessages } from "./messages";
import {
  parsePendingAction,
  pendingDiningKey,
  recoveredOpen,
  type PendingDiningAction,
} from "./state";

// The floor: the tables with their open visits, opening a table, the accepting-orders switch and the
// staff view of a visit's join code. The page runs one operation at a time. Opening and the switch are
// marked before their POST, so a lost result is checked by reading the floor again, never resent.
export function useFloor(account: CurrentAccount, selected: string, select: (id: string) => void) {
  const client = useQueryClient();
  const language = useStaffLanguage();
  const m = diningMessages[language];

  const view = useLiveView();
  const [openedAt] = useState(Date.now);
  const since = Math.max(view.resumeAfter, openedAt);
  const floor = useQuery({ ...floorQuery(account), enabled: view.active });
  const session = useQuery({
    ...sessionQuery(account, selected),
    enabled: view.active && !!selected,
  });
  // Allow a 30-second poll to finish before the previous read expires.
  const fresh = syncIsFresh(
    floor.dataUpdatedAt,
    view.now,
    since,
    view.active,
    floor.isError,
    60_000,
  );
  const sessionFresh = syncIsFresh(
    session.dataUpdatedAt,
    view.now,
    since,
    view.active,
    session.isError,
    60_000,
  );
  const stalled = syncIsStalled(fresh, view.now, since, view.active, floor.isError);
  useEffect(
    () =>
      onLifecycleChange(() => {
        if (isLive()) return;
        void client.cancelQueries({ queryKey: floorKey(account) });
        if (selected) void client.cancelQueries({ queryKey: sessionKey(account, selected) });
      }),
    [client, account, selected],
  );

  const [busy, setBusy] = useState(false);
  // Session-specific feedback belongs inside the detail sheet, above the join code.
  const [detail, setDetail] = useState<{
    sessionId: string;
    tone: "error" | "success" | "info";
    text: string;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const ops = useOperations();
  const storageKey = pendingDiningKey(account.restaurantId, account.userId);
  const [pending, setPending] = useState<PendingDiningAction | null>(() => {
    try {
      return parsePendingAction(sessionStorage.getItem(storageKey));
    } catch {
      return null;
    }
  });
  const remember = useCallback(
    (action: PendingDiningAction | null) => {
      setPending(action);
      try {
        if (action) sessionStorage.setItem(storageKey, JSON.stringify(action));
        else sessionStorage.removeItem(storageKey);
      } catch {
        /* GET recovery remains available. */
      }
    },
    [storageKey],
  );

  // The join code shows only while the page is live and the visit open. Hiding it moves the
  // generation on, so a code read still in flight is discarded without aborting anything else.
  const [code, setCode] = useState<CodeResult | null>(null);
  const codeGeneration = useRef(0);
  const hideCode = useCallback(() => {
    codeGeneration.current++;
    setCode(null);
  }, []);
  useEffect(() => onLifecycleChange(hideCode), [hideCode]);
  useEffect(() => {
    // A failed read or a closed visit withdraws the code for good (deriving it would bring it back once
    // the error clears), and discards a code read still in flight.
    // oxlint-disable-next-line react/set-state-in-effect
    if (floor.isError || session.isError || session.data?.status === "CLOSED") hideCode();
  }, [floor.isError, session.isError, session.data?.status, hideCode]);

  async function refresh() {
    await floor.refetch();
    if (selected) await session.refetch();
    invalidateStoreViews(client, account, ["tables"]);
  }

  const recover = useCallback(async () => {
    if (!pending || !isLive()) return;
    const op = ops.start("floor");
    if (!op) return;
    setBusy(true);
    setError("");
    setCode(null);
    try {
      // Both writes are checked on the floor: the switch's state, or the table's open visit.
      const data = await readFloor(withTimeout(op.signal));
      if (!op.isCurrent()) return;
      client.setQueryData(floorQuery(account).queryKey, data);
      if (pending.kind === "accepting") setNotice(m.checkedAccepting(data.orderingEnabled));
      else {
        const table = data.tables.find((t) => t.id === pending.tableId);
        const result = recoveredOpen(table?.session?.id);
        if (result.kind === "active") {
          select(result.sessionId);
          setDetail({
            sessionId: result.sessionId,
            tone: "info",
            text: m.foundVisit(data.joinCodeRequired),
          });
        } else {
          select("");
          setNotice(table ? m.checkedFree : m.tableGone);
        }
      }
      remember(null);
    } catch (e) {
      if (op.isCurrent()) setError(errorMessage(e, m.recoverUnknown, language));
    } finally {
      if (op.finish()) setBusy(false);
    }
  }, [pending, ops, client, account, remember, select, m, language]);

  useEffect(() => {
    // Scheduled after mount, so StrictMode's setup/cleanup probe cannot cancel the only recovery.
    const initial = window.setTimeout(() => void recover(), 0);
    const stop = onLifecycleChange(() => {
      if (isLive()) void recover();
      else {
        ops.cancelAll();
        setBusy(false);
      }
    });
    return () => {
      window.clearTimeout(initial);
      stop();
    };
  }, [recover, ops]);

  async function open(table: FloorTable) {
    if (pending || !fresh || !isLive()) return;
    const op = ops.start("floor");
    if (!op) return;
    const action: PendingDiningAction = { kind: "open", tableId: table.id };
    remember(action);
    setBusy(true);
    setError("");
    setNotice("");
    setCode(null);
    try {
      const result = await openTable(action.tableId, withTimeout(op.signal));
      if (!op.isCurrent()) return;
      select(result.session.sessionId);
      client.setQueryData(sessionKey(account, result.session.sessionId), result.session);
      if (result.joinCode && isLive())
        setCode({ sessionId: result.session.sessionId, joinCode: result.joinCode });
      setDetail({
        sessionId: result.session.sessionId,
        tone: "success",
        text: m.opened(!!result.joinCode),
      });
      remember(null);
      void refresh();
    } catch (e) {
      if (!op.isCurrent()) return;
      if (e instanceof ApiError && e.status < 500) remember(null);
      setError(errorMessage(e, m.openUnknown, language));
      if (e instanceof ApiError && e.status === 409) void refresh();
    } finally {
      if (op.finish()) setBusy(false);
    }
  }

  // Sends the target state, so a pause confirmed after another device already changed the switch
  // still pauses instead of flipping it back.
  async function setAccepting(enabled: boolean) {
    if (!floor.data || pending || !fresh || !isLive()) return;
    const op = ops.start("floor");
    if (!op) return;
    remember({ kind: "accepting", enabled });
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await setAcceptingOrders(enabled, withTimeout(op.signal));
      if (!op.isCurrent()) return;
      remember(null);
      setNotice(m.acceptingSaved(enabled));
      void refresh();
    } catch (e) {
      if (!op.isCurrent()) return;
      if (e instanceof ApiError && e.status < 500) remember(null);
      setError(errorMessage(e, m.acceptingUnknown, language));
    } finally {
      if (op.finish()) setBusy(false);
    }
  }

  async function viewCode() {
    if (!selected || !sessionFresh || !fresh || !isLive()) return;
    const op = ops.start("floor");
    if (!op) return;
    const generation = ++codeGeneration.current;
    setBusy(true);
    setDetail(null);
    try {
      const result = await readStaffJoinCode(selected, op.signal);
      if (op.isCurrent() && generation === codeGeneration.current && isLive()) setCode(result);
    } catch (e) {
      if (!op.isCurrent() || generation !== codeGeneration.current) return;
      setCode(null);
      setDetail({ sessionId: selected, tone: "error", text: errorMessage(e, undefined, language) });
      void refresh();
    } finally {
      if (op.finish()) setBusy(false);
    }
  }

  return {
    floor,
    fresh,
    sessionFresh,
    view,
    stalled,
    session,
    busy,
    pending,
    notice,
    detail: detail?.sessionId === selected ? detail : null,
    error,
    code,
    refresh,
    recover,
    open,
    setAccepting,
    viewCode,
    // Selecting another table starts from a clean slate.
    clearFeedback: () => {
      hideCode();
      setDetail(null);
      setError("");
      setNotice("");
    },
  };
}
