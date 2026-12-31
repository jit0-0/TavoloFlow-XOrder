import { useEffect, useState } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { ShoppingBag } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { WakeLockButton, WakeLockNotice } from "@/components/queue-screen";
import { RefreshButton } from "@/components/refresh-button";
import { SyncStatus } from "@/components/sync-status";
import { AuthBoundary } from "@/features/accounts/AuthBoundary";
import { onlineOnly } from "@/features/accounts/state";
import type { CurrentAccount } from "@/features/accounts/api";
import { ServiceNotOffered } from "@/features/accounts/ServiceNotOffered";
import { closeOrderNotifications } from "@/features/push/device";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { useWakeLock } from "@/lib/useWakeLock";
import { ActiveOrderCard } from "./ActiveOrderCard";
import { onlineOrdersMessages } from "./messages";
import { NotAcceptedRequests } from "./NotAcceptedRequests";
import {
  CancelReservationDialog,
  CaptureDialog,
  RejectDialog,
  type Cancellation,
  type Capture,
  type Rejection,
} from "./OnlineOrderDialogs";
import { OnlineWorkspace } from "./OnlineWorkspace";
import { PendingRequestCard } from "./PendingRequestCard";
import { canCancelPickup } from "./state";
import { useOnlineOrders } from "./useOnlineOrders";
import { inProgress } from "./workspace";

function OnlineOrdersContent({ account }: { account: CurrentAccount }) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const simple = onlineOnly(account);
  const wakeLock = useWakeLock();
  const navigate = getRouteApi("/staff/online").useNavigate();
  const model = useOnlineOrders(
    account,
    simple
      ? (id, sessionId) => {
          void navigate({
            replace: true,
            resetScroll: false,
            search: (prev) =>
              prev.requestId === id || prev.sessionId === id ? { tab: prev.tab, sessionId } : prev,
          });
        }
      : undefined,
  );
  const [cancelling, setCancelling] = useState<Cancellation | null>(null);
  const [rejecting, setRejecting] = useState<Rejection | null>(null);
  const [capturing, setCapturing] = useState<Capture | null>(null);
  const page = model.pending.data;
  const { sync } = model;
  const orders = model.active.data?.items ?? [];
  const fetching =
    model.pending.isFetching || model.active.isFetching || model.notAccepted.isFetching;
  // Opening the page, or returning to it, answers the lock-screen notifications on this device.
  useEffect(() => {
    if (model.view.active) void closeOrderNotifications().catch(() => undefined);
  }, [model.view.active]);
  const dialogs = (
    <>
      <CancelReservationDialog
        value={cancelling}
        onChange={setCancelling}
        available={orders.some(
          (order) =>
            order.sessionId === cancelling?.order.sessionId &&
            canCancelPickup(order, model.now, simple),
        )}
        model={model}
      />
      <CaptureDialog value={capturing} close={() => setCapturing(null)} model={model} />
      <RejectDialog value={rejecting} onChange={setRejecting} model={model} />
    </>
  );
  if (simple)
    return (
      <>
        <OnlineWorkspace
          wakeLock={wakeLock}
          account={account}
          model={model}
          onReject={(request) => setRejecting({ request, reason: null })}
          onCapture={setCapturing}
          onCancel={(order) => setCancelling({ order, reason: null })}
        />
        {dialogs}
      </>
    );
  const active = inProgress(orders);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={m.title}
        status={
          <SyncStatus receivedAt={sync.receivedAt} stalled={sync.stalled} partial={sync.partial} />
        }
        actions={
          <>
            <WakeLockButton wakeLock={wakeLock} />
            <RefreshButton
              label={m.refresh}
              fetching={fetching}
              disabled={!model.view.active}
              onClick={model.refresh}
            />
          </>
        }
      />
      <WakeLockNotice wakeLock={wakeLock} className="mb-4" />
      <div className="sticky top-[var(--staff-banner-height,0px)] z-10 space-y-3 empty:hidden">
        {model.notice && !model.notice.requestId && (
          <Notice tone={model.notice.tone}>{model.notice.text}</Notice>
        )}
        {sync.stalled && <Notice tone="error">{m.readError}</Notice>}
      </div>
      <section aria-labelledby="online-pending" className="mt-4 space-y-3">
        <h2 id="online-pending" className="text-lg font-semibold">
          {m.pendingTitle(page?.items.length ?? null)}
        </h2>
        {sync.partial && sync.pending.stalled && <Notice tone="warning">{m.stale}</Notice>}
        {!page && model.pending.isPending && <LoadingState label={m.loading} />}
        {sync.pending.fresh &&
          sync.active.fresh &&
          page?.items.length === 0 &&
          active.length === 0 && (
            <EmptyState icon={ShoppingBag} title={m.noPending} description={m.noPendingHint} />
          )}
        {page?.items.map((request) => (
          <PendingRequestCard
            key={request.id}
            request={request}
            page={page}
            model={model}
            onReject={(target) => setRejecting({ request: target, reason: null })}
            onCapture={(target) => {
              model.clearNotice();
              setCapturing(target);
            }}
          />
        ))}
      </section>
      <section aria-labelledby="online-active" className="mt-5 space-y-3">
        <h2 id="online-active" className="text-lg font-semibold">
          {m.activeTitle(model.active.data ? active.length : null)}
        </h2>
        {sync.partial && sync.active.stalled && <Notice tone="warning">{m.activeStale}</Notice>}
        {!model.active.data && model.active.isPending && page && <LoadingState label={m.loading} />}
        {sync.active.fresh && active.length === 0 && (
          <p className="text-sm leading-6 text-muted-foreground">
            {m.noActive} · {m.noActiveHint}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {active.map((order) => (
            <ActiveOrderCard
              key={order.sessionId}
              order={order}
              now={model.now}
              role={account.role}
              disabled={!model.activeFresh || !!model.busy}
              onCancel={() => {
                model.clearNotice();
                setCancelling({ order, reason: null });
              }}
            />
          ))}
        </div>
      </section>
      {sync.partial && sync.notAccepted.stalled && (
        <Notice tone="warning" className="mt-4">
          {m.historyStale}
        </Notice>
      )}
      <NotAcceptedRequests now={model.now} requests={model.notAccepted.data?.items ?? []} />
      {dialogs}
    </div>
  );
}

export function OnlineOrdersPage() {
  return (
    <AuthBoundary mode="account">
      {(account) =>
        account.services.online ? (
          <OnlineOrdersContent
            key={`${account.restaurantId}:${account.userId}:${account.services.dineIn}`}
            account={account}
          />
        ) : (
          <ServiceNotOffered messages={onlineOrdersMessages} />
        )
      }
    </AuthBoundary>
  );
}
