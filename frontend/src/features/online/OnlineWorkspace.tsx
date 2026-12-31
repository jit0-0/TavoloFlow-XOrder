import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Settings, ShoppingBag } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { MasterDetail } from "@/components/master-detail";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { WakeLockButton, WakeLockNotice, type WakeLock } from "@/components/queue-screen";
import { RefreshButton } from "@/components/refresh-button";
import { SyncStatus } from "@/components/sync-status";
import { buttonVariants } from "@/components/ui/button-variants";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CurrentAccount } from "@/features/accounts/api";
import { accountMessages } from "@/features/accounts/messages";
import { HistoryContent } from "@/features/billing/HistoryPage";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import { onlineSettingsQuery, type OnlineActiveOrder, type OnlinePendingRequest } from "./api";
import { onlineMessages, onlineOrdersMessages } from "./messages";
import { NotAcceptedRequests } from "./NotAcceptedRequests";
import { ClosedOrderNotice, OnlineDetail } from "./OnlineDetail";
import type { Capture } from "./OnlineOrderDialogs";
import { OnlineOrderRow } from "./OnlineOrderRow";
import { OrderFeedback } from "./OrderFeedback";
import { PendingRequestCard } from "./PendingRequestCard";
import { MAX_WAITING_REQUESTS } from "./state";
import type { useOnlineOrders } from "./useOnlineOrders";
import { useOrderActions } from "./useOrderActions";
import { inProgress, type OrdersSearch, type OrdersTab } from "./workspace";
import { orderingRestriction, paymentLabel, workspaceMessages } from "./workspace-messages";

const route = getRouteApi("/staff/online");
export function OnlineWorkspace({
  account,
  wakeLock,
  model,
  onReject,
  onCapture,
  onCancel,
}: {
  account: CurrentAccount;
  wakeLock: WakeLock;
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
  const settings = useQuery({ ...onlineSettingsQuery(account), enabled: model.view.active });
  const page = pending.data;
  const waiting = page?.items ?? [];
  const progress = inProgress(active.data?.items ?? []);
  const request = waiting.find((row) => row.id === search.requestId);
  const selected = active.data?.items.find((row) => row.sessionId === search.sessionId);
  const detailId = search.sessionId ?? search.requestId;
  const open = !!detailId;
  const source = search.requestId ? sync.pending : sync.active;
  const reading = search.requestId ? pending.isFetching : active.isFetching;
  // The pending list updates more often. Its full-queue banner takes precedence
  // and a recent departure must not leave the slower settings read saying "busy".
  const queueKnown =
    waiting.length >= MAX_WAITING_REQUESTS ||
    (sync.pending.fresh && pending.dataUpdatedAt >= settings.dataUpdatedAt);
  const restriction = settings.isError
    ? w.statusUnknown
    : settings.data && !(settings.data.status === "BUSY" && queueKnown)
      ? orderingRestriction(settings.data, language, now)
      : null;
  const fetching = pending.isFetching || active.isFetching || notAccepted.isFetching;
  const newOrders = waiting.filter((row) => row.id !== search.requestId).length;
  const feedback = <OrderFeedback model={model} actions={actions} detailId={detailId} />;
  function select(next: OrdersSearch) {
    actions.clear();
    void navigate({ search: { tab: search.tab, ...next }, resetScroll: false, replace: open });
  }
  function changeTab(next: OrdersTab) {
    void navigate({ search: { tab: next === "all" ? undefined : next }, replace: true });
  }
  function rows(orders: OnlineActiveOrder[], title: string) {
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
          />
        ))}
      </section>
    );
  }
  const summary = selected ?? request;
  const missing =
    !summary &&
    !source.stalled &&
    !(search.requestId && model.notice?.detailId === search.requestId);
  const header = summary
    ? "#" +
      summary.number +
      " · " +
      m.fulfillment["channel" in summary ? summary.channel : summary.fulfillment]
    : a.nav.orderList.label;
  const title = summary ? header + " · " + paymentLabel(summary, language) : header;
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
    </>
  );
  const detail = (
    <div key={detailId} className="min-w-0 space-y-3">
      {feedback}
      {source.stalled && !request && (
        <Notice
          tone="warning"
          action={
            <RefreshButton
              label={m.refresh}
              fetching={reading}
              disabled={!model.view.active}
              onClick={model.refresh}
            />
          }
        >
          {search.requestId ? m.stale : m.activeStale}
        </Notice>
      )}
      {request && page ? (
        <PendingRequestCard
          detail
          request={request}
          page={page}
          model={model}
          onReject={onReject}
          onCapture={onCapture}
        />
      ) : selected ? (
        <OnlineDetail
          key={selected.sessionId + ":" + model.view.resumeAfter}
          account={account}
          model={model}
          actions={actions}
          active={selected}
          onCancel={onCancel}
        />
      ) : null}
      {missing &&
        (!source.fresh || reading ? (
          <LoadingState label={m.loading} />
        ) : search.sessionId ? (
          <ClosedOrderNotice id={search.sessionId} />
        ) : (
          <Notice tone="warning">{w.gone}</Notice>
        ))}
    </div>
  );
  const empty = all ? !waiting.length && !active.data?.items.length : progress.length === 0;
  const headerTitle = a.nav.orderList.label;
  const tabs = (
    <TabsList className="w-full lg:w-auto" aria-label={headerTitle}>
      {(["all", "progress", "history"] as const).map((key) => (
        <TabsTrigger key={key} value={key} className="px-1 text-[0.8125rem] sm:px-4 sm:text-sm">
          {w.tabs[key]}
        </TabsTrigger>
      ))}
    </TabsList>
  );
  // The tabs keep their position while the history query loads or changes filters.
  function ordersHeader(refresh: ReactNode, historyAt?: number, historyFailed = false) {
    return (
      <>
        <PageHeader
          title={headerTitle}
          status={
            <div className="min-w-0 lg:w-28 lg:[&:lang(it)]:w-40">
              {historyAt === undefined ? (
                <SyncStatus
                  receivedAt={sync.receivedAt}
                  stalled={sync.stalled}
                  partial={sync.partial}
                />
              ) : (
                <SyncStatus
                  receivedAt={historyAt}
                  stalled={historyFailed}
                  updatedLabel={w.updated}
                />
              )}
            </div>
          }
          tabs={tabs}
          actions={
            <>
              <WakeLockButton wakeLock={wakeLock} />
              {refresh}
            </>
          }
        />
        <WakeLockNotice wakeLock={wakeLock} className="mb-4" />
      </>
    );
  }
  const width = cn("gap-0", !open && "mx-auto max-w-3xl");
  if (tab === "history")
    return (
      <Tabs value={tab} onValueChange={(value) => changeTab(value as OrdersTab)} className={width}>
        <HistoryContent
          account={account}
          search={search}
          navigate={(next) => void navigate({ search: { ...next, tab: "history" } })}
          orders={{ header: ordersHeader, sheetNotice }}
        />
      </Tabs>
    );
  return (
    <Tabs value={tab} onValueChange={(value) => changeTab(value as OrdersTab)} className={width}>
      {ordersHeader(
        <RefreshButton
          label={m.refresh}
          fetching={fetching}
          disabled={!model.view.active}
          onClick={() => {
            model.refresh();
            void settings.refetch({ cancelRefetch: false });
          }}
        />,
      )}
      <TabsContent value={tab} className="min-w-0 text-base">
        <MasterDetail
          open={open}
          title={title}
          detailKey={detailId}
          pinHeader
          sheetNotice={sheetNotice}
          onClose={() => select({})}
          detail={detail}
        >
          <div className="space-y-4">
            {search.passwordChanged && <Notice tone="success">{a.changeSuccess}</Notice>}
            {!open && feedback}
            {restriction && (
              <Link
                to="/staff/online-settings"
                className="surface surface-action flex min-h-11 items-center gap-2 bg-warning-soft px-3 py-1 text-sm font-medium text-warning-soft-foreground"
              >
                <span className="min-w-0 flex-1 wrap-break-word">{restriction}</span>
                <span className="sr-only">{onlineMessages[language].title}</span>
                <Settings aria-hidden className="size-4 shrink-0" />
              </Link>
            )}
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
            {rows(progress, w.tabs.progress)}
            {(!active.data || (all && !page)) && fetching && <LoadingState label={m.loading} />}
            {empty && model.activeFresh && (!all || model.fresh) && (
              <EmptyState
                icon={ShoppingBag}
                title={tab === "progress" ? m.noActive : w.empty}
                description={all && !restriction ? m.noPendingHint : undefined}
              />
            )}
            {all && sync.notAccepted.stalled && <Notice tone="warning">{m.historyStale}</Notice>}
            {all && <NotAcceptedRequests now={now} requests={notAccepted.data?.items ?? []} />}
          </div>
        </MasterDetail>
      </TabsContent>
    </Tabs>
  );
}
