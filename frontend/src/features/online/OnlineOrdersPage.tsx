import { useEffect, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RefreshButton } from "@/components/refresh-button";
import { SyncStatus } from "@/components/sync-status";
import { AuthBoundary } from "@/features/accounts/AuthBoundary";
import type { CurrentAccount } from "@/features/accounts/api";
import { ServiceNotOffered } from "@/features/accounts/ServiceNotOffered";
import { closeOrderNotifications } from "@/features/push/device";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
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
import { PendingRequestCard } from "./PendingRequestCard";
import { canCancelPickup } from "./state";
import { useOnlineOrders } from "./useOnlineOrders";

function OnlineOrdersContent({ account }: { account: CurrentAccount }) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const model = useOnlineOrders(account);
  const [cancelling, setCancelling] = useState<Cancellation | null>(null);
  const [rejecting, setRejecting] = useState<Rejection | null>(null);
  const [capturing, setCapturing] = useState<Capture | null>(null);
  const page = model.pending.data;
  const { sync } = model;
  const active = [...(model.active.data?.items ?? [])].sort((a, b) => {
    if (!a.awaitingPreparation || !b.awaitingPreparation)
      return Number(!!a.awaitingPreparation) - Number(!!b.awaitingPreparation);
    return Date.parse(a.estimatedAt) - Date.parse(b.estimatedAt);
  });
  const fetching =
    model.pending.isFetching || model.active.isFetching || model.notAccepted.isFetching;
  // Opening the page, or returning to it, answers the lock-screen notifications on this device.
  useEffect(() => {
    if (model.view.active) void closeOrderNotifications().catch(() => undefined);
  }, [model.view.active]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={m.title}
        status={
          <SyncStatus receivedAt={sync.receivedAt} stalled={sync.stalled} partial={sync.partial} />
        }
        actions={
          <RefreshButton
            label={m.refresh}
            fetching={fetching}
            disabled={!model.view.active}
            onClick={model.refresh}
          />
        }
      />
      <div className="space-y-3">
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
      <CancelReservationDialog
        value={cancelling}
        onChange={setCancelling}
        available={active.some(
          (order) =>
            order.sessionId === cancelling?.order.sessionId && canCancelPickup(order, model.now),
        )}
        model={model}
      />
      <CaptureDialog value={capturing} close={() => setCapturing(null)} model={model} />
      <RejectDialog value={rejecting} onChange={setRejecting} model={model} />
    </div>
  );
}

export function OnlineOrdersPage() {
  return (
    <AuthBoundary mode="account">
      {(account) =>
        account.services.online ? (
          <OnlineOrdersContent
            key={`${account.restaurantId}:${account.userId}`}
            account={account}
          />
        ) : (
          <ServiceNotOffered messages={onlineOrdersMessages} />
        )
      }
    </AuthBoundary>
  );
}
