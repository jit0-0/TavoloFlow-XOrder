import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadingState } from "@/components/loading-state";
import { Notice } from "@/components/notice";
import { OpenedAt, OrderTime } from "@/components/order-time";
import { RefreshButton } from "@/components/refresh-button";
import { Button } from "@/components/ui/button";
import type { CurrentAccount } from "@/features/accounts/api";
import { BillOrder } from "@/features/billing/BillViews";
import { DeliveryFeeDialog, type FeeEdit } from "@/features/billing/DeliveryFeeDialog";
import { OrderPayment } from "@/features/billing/OrderSummary";
import { billingMessages, closureTexts } from "@/features/billing/messages";
import {
  billAmounts,
  canEditDeliveryFee,
  confirmationChanged,
  onlineClosureKind,
  type BillSummary,
} from "@/features/billing/state";
import { useBill } from "@/features/billing/useBill";
import { useDeliveryFee } from "@/features/billing/useDeliveryFee";
import { kitchenMessages } from "@/features/kitchen/messages";
import type { OrderLine } from "@/features/orders/api";
import { errorMessage } from "@/lib/api";
import { formatCents, formatMoney, RESTAURANT_TIME_ZONE } from "@/lib/format";
import { displayName } from "@/lib/language";
import { optionSummary } from "@/lib/options";
import { formatPhone } from "@/lib/phone";
import { staffTime } from "@/lib/staff-time";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { ContactActions, DeliveryAddress } from "./DeliveryAddress";
import { onlineOrdersMessages } from "./messages";
import { pickupMessages } from "./pickup-messages";
import { canCancelPickup } from "./state";
import type { OnlineActiveOrder } from "./api";
import type { useOnlineOrders } from "./useOnlineOrders";
import type { OrderActions } from "./useOrderActions";
import { workspaceMessages } from "./workspace-messages";
import { totalAfterCancellation } from "./workspace";

export function OnlineDetail({
  account,
  active,
  actions,
  model,
  onCancel,
}: {
  account: CurrentAccount;
  active: OnlineActiveOrder;
  actions: OrderActions;
  model: ReturnType<typeof useOnlineOrders>;
  onCancel: (order: OnlineActiveOrder) => void;
}) {
  const language = useStaffLanguage();
  const m = workspaceMessages[language];
  const b = billingMessages[language];
  const k = kitchenMessages[language];
  const o = onlineOrdersMessages[language];
  const id = active.sessionId;
  const detail = useBill(account, id);
  const fees = useDeliveryFee(account);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState(false);
  const [edit, setEdit] = useState<FeeEdit | null>(null);
  const [cancel, setCancel] = useState<{ item: OrderLine; bill: BillSummary } | null>(null);
  const bill = detail.head?.summary;
  const order = detail.orders[0];
  const online = bill?.online;
  const refresh = (
    <RefreshButton
      label={b.refresh}
      fetching={detail.query.isFetching}
      disabled={!model.view.active}
      onClick={() => {
        void detail.refresh();
        model.refresh();
      }}
    />
  );
  if (detail.closed) return <Notice>{m.gone}</Notice>;
  if (!bill || !online || !order) {
    const error = detail.query.error ?? detail.session.error;
    return error || detail.stalled ? (
      <Notice tone="error" action={refresh}>
        {error ? errorMessage(error, undefined, language) : b.stalled}
      </Notice>
    ) : (
      <LoadingState label={o.loading} />
    );
  }
  const totals = billAmounts(bill);
  const kind = onlineClosureKind(bill, active.awaitingPreparation);
  const waiting = active.awaitingPreparation;
  const canCancel = canCancelPickup(active, model.now);
  const consistent =
    bill.totalAmountCents === active.totalAmountCents &&
    bill.newItemCount === active.newItemCount &&
    detail.session.data?.billVersion === bill.billVersion;
  const fresh = model.activeFresh && detail.fresh && consistent;
  const stale =
    detail.stalled || (!consistent && !detail.query.isFetching && !detail.session.isFetching);
  const locked = actions.locked(id) || fees.busy;
  const disabled = locked || !fresh;
  const canEdit = canEditDeliveryFee(bill, account.role) && !!totals.feeCounted;
  const cancelable = waiting ? [] : order.items.filter((item) => item.status === "NEW");
  const noShow = kind === "PAID" && account.role === "OWNER";
  const hasMore = canCancel || noShow || canEdit || cancelable.length > 0;
  const changed = (snapshot: BillSummary) =>
    confirmationChanged({ bill: snapshot, kind: "PAID" }, bill);
  const cancelChanged =
    !!cancel && (changed(cancel.bill) || !cancelable.some((i) => i.id === cancel.item.id));
  const dish = (line: OrderLine) =>
    `${line.quantity} × ${line.itemCode ? line.itemCode + " " : ""}${displayName(line, order.defaultLanguage, language).text}`;
  const name = (line: OrderLine) =>
    [dish(line), optionSummary(line.options, order.defaultLanguage, language), line.remark]
      .filter(Boolean)
      .join(" · ");
  const money = (cents: number) => formatMoney(cents, language);
  const after = cancel && totalAfterCancellation(cancel.bill, cancel.item);
  const paid = online.payment?.paidCents ?? null;
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <OrderTime ticket={online} channel={bill.channel} now={model.now} />
          {waiting && online.kitchenStartsAt && (
            <p className="text-sm">
              {m.prepTime(staffTime(online.kitchenStartsAt, language, model.now))}
            </p>
          )}
          <OpenedAt at={bill.openedAt} now={model.now} appointment={online.requestedPickupAt} />
        </div>
        {refresh}
      </div>
      <div>
        <p className="font-semibold wrap-break-word">{online.customerName}</p>
        {online.customerPhone && (
          <p className="text-sm tabular-nums">{formatPhone(online.customerPhone)}</p>
        )}
      </div>
      {online.deliveryAddress && (
        <DeliveryAddress address={online.deliveryAddress} notes={online.deliveryNotes} />
      )}
      <ContactActions phone={online.customerPhone} address={online.deliveryAddress} />
      <BillOrder
        order={order}
        history={false}
        onlineDetail
        timeZone={RESTAURANT_TIME_ZONE}
        scheduled={waiting}
        now={model.now}
      />
      <div className="space-y-1 border-t pt-3 text-right text-sm tabular-nums">
        <p>{o.subtotal(money(totals.items))}</p>
        {totals.coupon && (
          <p className="wrap-break-word">
            {o.coupon(totals.coupon.code, totals.coupon.percentOff, money(totals.discount))}
          </p>
        )}
        {totals.fee !== null && (
          <p>
            {totals.feeCounted
              ? b.online.deliveryFee + " · " + money(totals.fee)
              : b.online.feeNotCounted}
          </p>
        )}
        <OrderPayment paid={paid} total={bill.totalAmountCents} detail />
      </div>
      {more && hasMore && (
        <div
          ref={menu}
          id={menuId}
          role="group"
          aria-label={m.more}
          tabIndex={-1}
          className="grid grid-cols-1 gap-2 border-t pt-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {canCancel && (
            <Button
              variant="outline"
              className="text-destructive"
              disabled={disabled}
              onClick={() => {
                actions.clear();
                onCancel(active);
              }}
            >
              {pickupMessages[language].cancel}
            </Button>
          )}
          {canEdit && (
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => {
                actions.clear();
                fees.clearNotice();
                setEdit({ bill, text: formatCents(totals.fee!) });
              }}
            >
              {b.online.editFee}
            </Button>
          )}
          {noShow && (
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => actions.confirm(id, bill, true)}
            >
              {closureTexts(language, "NO_SHOW", bill).button}
            </Button>
          )}
          {cancelable.length > 0 && <p className="mt-1 text-sm font-medium">{k.cancelItem}</p>}
          {cancelable.map((item) => (
            <Button
              key={item.id}
              variant="outline"
              disabled={disabled}
              className="justify-start py-2 text-left whitespace-normal text-destructive"
              onClick={() => {
                actions.clear();
                fees.clearNotice();
                setCancel({ item, bill });
              }}
            >
              <span className="min-w-0 wrap-break-word">{name(item)}</span>
            </Button>
          ))}
        </div>
      )}
      <div className="sticky bottom-0 space-y-2 border-t bg-card py-2 short:static lg:pb-4">
        {fees.notice && <Notice tone={fees.notice.tone}>{fees.notice.text}</Notice>}
        {stale && <Notice tone="warning">{b.stalled}</Notice>}
        <div className="flex items-center gap-2">
          {hasMore && (
            <Button
              variant="outline"
              ref={trigger}
              aria-expanded={more}
              aria-controls={more ? menuId : undefined}
              onClick={(e) => {
                setMore(!more);
                if (!more) {
                  actions.clear();
                  const scroll = e.currentTarget.closest('[data-slot="detail-scroll"]');
                  requestAnimationFrame(() => {
                    if (!scroll || !menu.current) return;
                    menu.current.focus({ preventScroll: true });
                    const top =
                      menu.current.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
                    scroll.scrollBy({ top: top - 16 });
                  });
                } else trigger.current?.focus({ preventScroll: true });
              }}
            >
              {m.more}
              <ChevronDown className={more ? "rotate-180" : ""} />
            </Button>
          )}
          {kind && (
            <Button
              variant={kind === "VOIDED" ? "outline" : "success"}
              className="min-w-0 flex-1 px-2 whitespace-normal"
              disabled={disabled}
              onClick={() => actions.confirm(id, bill)}
            >
              {kind === "VOIDED" ? closureTexts(language, kind, bill).button : m.complete}
            </Button>
          )}
        </div>
      </div>
      <DeliveryFeeDialog
        edit={edit}
        setEdit={setEdit}
        changed={!!edit && changed(edit.bill)}
        locked={locked}
        fresh={fresh}
        busy={fees.busy}
        save={async (snapshot, amount) => {
          if (disabled || changed(snapshot.bill)) return;
          await fees.save(snapshot.bill, amount);
          setEdit(null);
        }}
      />
      <ConfirmDialog
        open={!!cancel}
        title={k.cancelTitle("#" + online.number)}
        tone="destructive"
        confirmLabel={k.confirmCancel}
        confirmDisabled={disabled || cancelChanged}
        busy={actions.lines.busy.includes(order.id)}
        onCancel={() => setCancel(null)}
        onConfirm={async () => {
          if (!cancel || disabled || cancelChanged) return;
          const result = await actions.lines.perform(order, cancel.item, "cancel");
          setCancel(null);
          if (result) {
            setMore(false);
            requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
          }
        }}
      >
        {cancel && after !== null && (
          <div className="space-y-2 wrap-break-word">
            <p>
              {m.cancelLine(
                name(cancel.item),
                money(cancel.item.unitPriceCents * cancel.item.quantity),
              )}
            </p>
            <p className="font-semibold">
              {b.online.billTotal} · {money(cancel.bill.totalAmountCents)} → {money(after)}
            </p>
            {paid !== null && <p>{b.online.refundOnClose(money(paid - after))}</p>}
            {cancelChanged && <Notice tone="error">{b.changed}</Notice>}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
