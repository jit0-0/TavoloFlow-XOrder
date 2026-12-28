import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronRight, ShoppingBag } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { MasterDetail } from "@/components/master-detail";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RefreshButton } from "@/components/refresh-button";
import { SyncStatus } from "@/components/sync-status";
import { buttonVariants } from "@/components/ui/button-variants";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CurrentAccount } from "@/features/accounts/api";
import { accountMessages } from "@/features/accounts/messages";
import { formatMoney } from "@/lib/format";
import { daysFromToday } from "@/lib/staff-time";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import type { OnlineActiveOrder, OnlinePendingRequest } from "./api";
import { onlineOrdersMessages } from "./messages";
import { NotAcceptedRequests } from "./NotAcceptedRequests";
import { OnlineCompletion } from "./OnlineCompletion";
import { OnlineDetail } from "./OnlineDetail";
import type { Capture } from "./OnlineOrderDialogs";
import { FinishButton, OnlineOrderRow } from "./OnlineOrderRow";
import { OrderFeedback } from "./OrderFeedback";
import { PendingRequestCard } from "./PendingRequestCard";
import { PreparationNotice } from "./PreparationAlerts";
import { requestAmount } from "./state";
import type { useOnlineOrders } from "./useOnlineOrders";
import { useOrderActions } from "./useOrderActions";
import { groupOnlineOrders, needsReview, type OrdersSearch, type OrdersTab } from "./workspace";
import { workspaceMessages } from "./workspace-messages";

const route = getRouteApi("/staff/online");
export function OnlineWorkspace({
  account,
  model,
  onReject,
  onCapture,
  onCancel,
}: {
  account: CurrentAccount;
  model: ReturnType<typeof useOnlineOrders>;
  onReject: (request: OnlinePendingRequest) => void;
  onCapture: (value: Capture) => void;
  onCancel: (order: OnlineActiveOrder) => void;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const w = workspaceMessages[language];
  const a = accountMessages[language];
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const tab = search.tab ?? "all";
  const all = tab === "all";
  const actions = useOrderActions(account, model);
  const { pending, active, notAccepted, now, sync } = model;
  const page = pending.data;
  const waiting = page?.items ?? [];
  const groups = groupOnlineOrders(active.data?.items ?? [], now);
  const request = waiting.find((row) => row.id === search.requestId);
  const selected = active.data?.items.find((row) => row.sessionId === search.sessionId);
  const open = !!(search.sessionId || search.requestId);
  const fetching = pending.isFetching || active.isFetching || notAccepted.isFetching;
  const newOrders = waiting.filter((row) => row.id !== search.requestId).length;
  const feedback = <OrderFeedback model={model} actions={actions} />;
  function select(next: OrdersSearch) {
    actions.clear();
    void navigate({ search: { tab: search.tab, ...next }, resetScroll: false, replace: open });
  }
  function changeTab(next: OrdersTab) {
    void navigate({ search: { tab: next === "all" ? undefined : next }, replace: true });
  }
  function closed(id: string) {
    if (search.sessionId === id)
      void navigate({ search: { tab: search.tab }, replace: true, resetScroll: false });
  }
  function rows(orders: OnlineActiveOrder[], title: string, shortcut = false) {
    if (!orders.length) return null;
    return (
      <section className="space-y-2">
        <h2 className="font-semibold">
          {title} · {orders.length}
        </h2>
        {orders.map((order) => (
          <OnlineOrderRow
            key={order.sessionId}
            order={order}
            selected={search.sessionId === order.sessionId}
            now={now}
            select={() => select({ sessionId: order.sessionId })}
            action={
              shortcut && (
                <FinishButton
                  order={order}
                  disabled={!model.activeFresh || actions.locked(order.sessionId)}
                  onClick={() => actions.confirm(order.sessionId)}
                />
              )
            }
          />
        ))}
      </section>
    );
  }
  const summary = selected ?? request;
  const header = summary
    ? "#" +
      summary.number +
      " · " +
      m.fulfillment["channel" in summary ? summary.channel : summary.fulfillment]
    : a.nav.orderList.label;
  const amount = selected?.totalAmountCents ?? (request && requestAmount(request));
  const missingFee = request?.fulfillment === "DELIVERY" && request.deliveryFeeCents === null;
  const title =
    amount === undefined
      ? header
      : header +
        " · " +
        (missingFee ? m.subtotal(formatMoney(amount, language)) : formatMoney(amount, language));
  const sheetNotice = (
    <>
      {newOrders > 0 && (
        <Link
          className={buttonVariants({ variant: "soft", className: "w-full" })}
          to="/staff/online"
          search={{}}
        >
          {m.banner(newOrders)} · {m.view}
        </Link>
      )}
      <PreparationNotice />
    </>
  );
  const detail = (
    <div key={search.requestId ?? search.sessionId} className="min-w-0 space-y-3">
      {feedback}
      {request && page ? (
        <>
          {sync.pending.stalled && <Notice tone="warning">{m.stale}</Notice>}
          <PendingRequestCard
            detail
            request={request}
            page={page}
            model={model}
            onReject={onReject}
            onCapture={onCapture}
          />
        </>
      ) : selected ? (
        <>
          {sync.active.stalled && <Notice tone="warning">{m.activeStale}</Notice>}
          <OnlineDetail
            key={selected.sessionId + ":" + model.view.resumeAfter}
            account={account}
            model={model}
            actions={actions}
            active={selected}
            onCancel={onCancel}
          />
        </>
      ) : fetching ? (
        <LoadingState label={m.loading} />
      ) : (
        <Notice tone="warning">{w.gone}</Notice>
      )}
    </div>
  );
  const empty = all ? !waiting.length && !active.data?.items.length : groups[tab].length === 0;
  const headerTitle = a.nav.orderList.label;
  return (
    <div className={cn(!open && "mx-auto max-w-3xl")}>
      <PageHeader
        title={headerTitle}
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
        tabs={
          <Tabs value={tab} onValueChange={(value) => changeTab(value as OrdersTab)}>
            <TabsList className="w-full lg:w-auto" aria-label={headerTitle}>
              {(["all", "progress", "due"] as const).map((key) => (
                <TabsTrigger
                  key={key}
                  value={key}
                  className="px-1 text-[0.8125rem] sm:px-4 sm:text-sm"
                >
                  {w.tabs[key]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        }
      />
      <MasterDetail
        open={open}
        title={title}
        detailKey={search.requestId ?? search.sessionId}
        pinHeader
        sheetNotice={sheetNotice}
        onClose={() => select({})}
        detail={detail}
      >
        <div className="space-y-4">
          {search.passwordChanged && <Notice tone="success">{a.changeSuccess}</Notice>}
          {!open && feedback}
          {sync.stalled ? (
            <Notice tone="error">{m.readError}</Notice>
          ) : (
            <>
              {sync.pending.stalled && <Notice tone="warning">{m.stale}</Notice>}
              {sync.active.stalled && <Notice tone="warning">{m.activeStale}</Notice>}
            </>
          )}
          {all && waiting.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">{m.pendingTitle(waiting.length)}</h2>
              {waiting.map((row) => (
                <OnlineOrderRow
                  key={row.id}
                  order={row}
                  selected={search.requestId === row.id}
                  now={now}
                  select={() => select({ requestId: row.id })}
                />
              ))}
            </section>
          )}
          {tab !== "due" && rows(groups.progress, w.tabs.progress)}
          {all && rows(groups.scheduled, w.future)}
          {all && groups.due.length > 0 && (
            <button
              className="surface surface-action flex w-full items-center justify-between gap-2 p-4 text-left"
              onClick={() => changeTab("due")}
            >
              <span className="min-w-0">
                <span className="font-semibold">
                  {w.tabs.due} · {groups.due.length}
                </span>
                {groups.due.some(needsReview) && (
                  <span className="block text-sm font-medium text-warning-soft-foreground">
                    {w.review}
                  </span>
                )}
                {groups.due.some((row) => daysFromToday(row.estimatedAt, now) < 0) && (
                  <span className="block text-sm text-muted-foreground">{w.previous}</span>
                )}
              </span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
            </button>
          )}
          {tab === "due" && rows(groups.due, w.tabs.due, true)}
          {(!active.data || (all && !page)) && fetching && <LoadingState label={m.loading} />}
          {empty && model.activeFresh && (!all || model.fresh) && (
            <EmptyState
              icon={ShoppingBag}
              title={tab === "due" ? w.noDue : tab === "progress" ? m.noActive : w.empty}
              description={all ? m.noPendingHint : undefined}
            />
          )}
          {all && sync.notAccepted.stalled && <Notice tone="warning">{m.historyStale}</Notice>}
          {all && <NotAcceptedRequests now={now} requests={notAccepted.data?.items ?? []} />}
        </div>
      </MasterDetail>
      {actions.target && (
        <OnlineCompletion
          account={account}
          actions={actions}
          model={model}
          target={actions.target}
          onClosed={closed}
        />
      )}
    </div>
  );
}
