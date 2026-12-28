import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate } from "@tanstack/react-router";
import { ChevronRight, Receipt } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { MasterDetail } from "@/components/master-detail";
import { Notice } from "@/components/notice";
import { OpenedAt, OrderTime } from "@/components/order-time";
import { PageHeader } from "@/components/page-header";
import { RefreshButton } from "@/components/refresh-button";
import { SyncStatus } from "@/components/sync-status";
import { buttonVariants } from "@/components/ui/button-variants";
import { onlineOnly } from "@/features/accounts/state";
import type { CurrentAccount } from "@/features/accounts/api";
import { AuthBoundary } from "@/features/accounts/AuthBoundary";
import { OwnerOnlyNotice } from "@/features/accounts/OwnerOnlyNotice";
import { useRestaurantTime } from "@/features/online/useRestaurantTime";
import { syncIsFresh, syncIsStalled } from "@/lib/live-view";
import { sessionTitle } from "@/lib/session-label";
import { checkoutLabel, staffMessages } from "@/lib/staff-messages";
import { useLiveView } from "@/lib/useLiveView";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import { OrderPayment, OrderStatus } from "./OrderSummary";
import { ActiveBillPanel } from "./ActiveBillPanel";
import { activeSessionsQuery } from "./api";
import { billingMessages } from "./messages";
import { billGroups, billPhase, groupBills, type BillSummary } from "./state";

function BillCard({
  bill,
  selected,
  select,
  now,
  payable,
}: {
  bill: BillSummary;
  selected: boolean;
  select: (id: string) => void;
  now: number;
  payable: boolean;
}) {
  const language = useStaffLanguage();
  const m = billingMessages[language];
  const ticket = bill.online;
  const phase = billPhase(bill, now);
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => select(bill.sessionId)}
      className={cn(
        "surface surface-action flex min-w-0 flex-col gap-2.5 p-4 text-left",
        selected && "ring-2 ring-primary",
      )}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-xl leading-tight font-bold wrap-break-word">
          {sessionTitle(bill, language)}
        </span>
        <OrderStatus
          phase={phase}
          count={bill.newItemCount}
          channel={bill.channel}
          empty={!bill.orderCount}
        />
      </span>
      {ticket && (
        <>
          {ticket.customerName && (
            <span className="font-medium wrap-break-word">{ticket.customerName}</span>
          )}
          {phase !== "cancelled" && (
            <OrderTime ticket={ticket} channel={bill.channel} now={now} phase={phase} />
          )}
        </>
      )}
      <OpenedAt
        at={bill.openedAt}
        now={now}
        appointment={ticket?.requestedPickupAt}
        tableSummary={ticket ? undefined : (time) => m.tableSummary(bill.orderCount, time)}
      />
      <span className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
        {bill.orderCount > 0 && (
          <OrderPayment paid={ticket?.payment?.paidCents ?? null} total={bill.totalAmountCents} />
        )}
        <span
          className={
            payable
              ? buttonVariants({ className: "ml-auto font-semibold" })
              : "ml-auto inline-flex items-center gap-1 text-sm font-semibold text-primary"
          }
        >
          {payable
            ? checkoutLabel(bill.channel, !!ticket?.payment, language)
            : phase === "cancelled"
              ? m.billLink
              : m.detailsLink}
          <ChevronRight className="size-4" aria-hidden />
        </span>
      </span>
    </button>
  );
}

type Props = { sessionId?: string; select: (id: string) => void };
function BillingContent({ account, sessionId, select }: Props & { account: CurrentAccount }) {
  const language = useStaffLanguage();
  const m = billingMessages[language];
  const view = useLiveView();
  const sessions = useQuery({
    ...activeSessionsQuery(account),
    enabled: view.active,
    refetchInterval: view.active ? 30_000 : false,
  });
  const [openedAt] = useState(Date.now);
  const { dataUpdatedAt: receivedAt, isError: failed } = sessions;
  // The list is read every 30 seconds, so it is late only some time after that.
  const stalled = syncIsStalled(
    syncIsFresh(receivedAt, view.now, view.resumeAfter, view.active, failed, 45_000),
    view.now,
    Math.max(view.resumeAfter, openedAt),
    view.active,
    failed,
  );
  const active = sessions.data?.items ?? [];
  const now = useRestaurantTime(account, view.now);
  const groups = groupBills(active, now);
  const selected = active.find((bill) => bill.sessionId === sessionId);
  return (
    <div>
      <PageHeader
        title={m.title}
        status={<SyncStatus receivedAt={receivedAt} stalled={stalled} />}
        actions={
          <RefreshButton
            label={m.refreshTables}
            fetching={sessions.isFetching}
            disabled={!view.active}
            onClick={() => void sessions.refetch()}
          />
        }
      />
      {stalled && (
        <Notice tone="error" className="mb-5">
          {m.tablesError}
        </Notice>
      )}
      <MasterDetail
        open={!!sessionId}
        title={selected ? sessionTitle(selected, language) : m.bill}
        onClose={() => select("")}
        detail={
          sessionId && (
            <ActiveBillPanel
              key={`${account.restaurantId}:${account.userId}:${sessionId}`}
              account={account}
              sessionId={sessionId}
            />
          )
        }
      >
        {sessions.isPending && <LoadingState label={m.loadingTables} />}
        {sessions.data && active.length === 0 && (
          <EmptyState
            icon={Receipt}
            title={m.noVisits}
            description={m.noVisitsHint(account.services.dineIn, account.services.online)}
          />
        )}
        <div className="@container space-y-6">
          {billGroups.map(
            (group) =>
              groups[group].length > 0 && (
                <section key={group} aria-labelledby={group}>
                  <h2 id={group} className="mb-2.5 text-lg font-semibold">
                    {group === "payable" ? staffMessages[language].readyBills : m[group]} ·{" "}
                    {groups[group].length}
                  </h2>
                  <div className="grid gap-3 @2xl:grid-cols-2 @4xl:grid-cols-3">
                    {groups[group].map((bill) => (
                      <BillCard
                        key={bill.sessionId}
                        bill={bill}
                        selected={sessionId === bill.sessionId}
                        select={select}
                        now={now}
                        payable={group === "payable"}
                      />
                    ))}
                  </div>
                </section>
              ),
          )}
        </div>
      </MasterDetail>
    </div>
  );
}
export function BillingPage(props: Props) {
  const m = billingMessages[useStaffLanguage()];
  return (
    <AuthBoundary mode="account">
      {(account) =>
        onlineOnly(account) ? (
          <Navigate to="/staff/online" replace />
        ) : account.role === "OWNER" ? (
          <BillingContent
            key={`${account.restaurantId}:${account.userId}`}
            account={account}
            {...props}
          />
        ) : (
          <OwnerOnlyNotice account={account}>{m.ownerOnly}</OwnerOnlyNotice>
        )
      }
    </AuthBoundary>
  );
}
