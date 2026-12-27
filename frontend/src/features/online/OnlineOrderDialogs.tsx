import { ConfirmDialog } from "@/components/confirm-dialog";
import { Notice } from "@/components/notice";
import { OrderIdentity } from "@/components/order-time";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatMoney } from "@/lib/format";
import { staffMessages } from "@/lib/staff-messages";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import type { OnlineActiveOrder, OnlinePendingRequest } from "./api";
import { onlineOrdersMessages } from "./messages";
import { pickupMessages } from "./pickup-messages";
import {
  rejectReasons,
  reservationCancelReasons,
  type RejectReason,
  type ReservationCancelReason,
} from "./state";
import type { useOnlineOrders } from "./useOnlineOrders";

// The confirmations of the online orders page. The page owns what is being decided (null while closed),
// and each dialog closes after its write: the outcome shows on the card or the page.
type Model = ReturnType<typeof useOnlineOrders>;

export type Rejection = { request: OnlinePendingRequest; reason: RejectReason | null };

export function RejectDialog({
  value,
  onChange,
  model,
}: {
  value: Rejection | null;
  onChange: (value: Rejection | null) => void;
  model: Model;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const request = value?.request;
  const warning = request && !model.busy ? model.decisionWarning(request.id) : null;
  async function reject() {
    if (!value) return;
    if ((await model.reject(value.request, value.reason)) !== null) onChange(null);
  }
  return (
    <ConfirmDialog
      open={!!value}
      tone="destructive"
      title={request ? m.rejectTitle(request.number) : ""}
      description={m.rejectHint}
      confirmLabel={m.rejectConfirm}
      busy={!!request && model.busy === request.id}
      confirmDisabled={!!warning || !!model.busy}
      onConfirm={() => void reject()}
      onCancel={() => onChange(null)}
    >
      {request && (
        <OrderIdentity
          ticket={request}
          channel={request.fulfillment}
          submittedAt={request.submittedAt}
        />
      )}
      {value && (
        <RadioGroup
          disabled={!!warning || !!model.busy}
          value={value.reason ?? "NONE"}
          onValueChange={(reason) =>
            onChange({ ...value, reason: reason === "NONE" ? null : (reason as RejectReason) })
          }
          aria-label={m.rejectHint}
        >
          {(["NONE", ...rejectReasons(value.request.fulfillment)] as const).map((reason) => (
            <label key={reason} className="choice-row font-medium">
              <RadioGroupItem value={reason} />
              {reason === "NONE" ? m.noReason : m.reasons[reason]}
            </label>
          ))}
        </RadioGroup>
      )}
      {/* After the reasons, which the hint's colon leads into. */}
      {request?.heldCents != null && (
        <p className="text-sm font-medium">
          {m.rejectRelease(formatMoney(request.heldCents, language))}
        </p>
      )}
      {/* Whoever booked ahead may not look at the order page again before coming. */}
      {request?.requestedPickupAt && (
        <p className="text-sm font-medium">{m.rejectReservationCall}</p>
      )}
      {warning && <Notice tone="warning">{warning}</Notice>}
    </ConfirmDialog>
  );
}

// A prepaid request is charged when it is accepted, so its time opens a confirmation first.
export type Capture = { request: OnlinePendingRequest; minutes: number; label: string };

export function CaptureDialog({
  value,
  close,
  model,
}: {
  value: Capture | null;
  close: () => void;
  model: Model;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const warning =
    value && !model.busy ? model.decisionWarning(value.request.id, value.minutes) : null;
  async function capture() {
    if (!value) return;
    if ((await model.accept(value.request, value.minutes, null, null)) !== null) close();
  }
  return (
    <ConfirmDialog
      open={!!value}
      title={value ? m.captureTitle(value.request.number) : ""}
      description={
        value?.request.heldCents != null
          ? m.captureHint(formatMoney(value.request.heldCents, language))
          : undefined
      }
      confirmLabel={m.captureConfirm}
      busy={!!value && model.busy === value.request.id}
      confirmDisabled={!!warning || !!model.busy}
      onConfirm={() => void capture()}
      onCancel={close}
    >
      {value && (
        <OrderIdentity
          ticket={value.request}
          channel={value.request.fulfillment}
          submittedAt={value.request.submittedAt}
        />
      )}
      {value && <p className="text-sm font-medium">{value.label}</p>}
      {warning && <Notice tone="warning">{warning}</Notice>}
    </ConfirmDialog>
  );
}

export type Cancellation = { order: OnlineActiveOrder; reason: ReservationCancelReason | null };

// Cancels a reservation before its preparation starts. Unlike the other two it stays open with the result
// when that failed or is unknown.
export function CancelReservationDialog({
  value,
  onChange,
  available,
  model,
}: {
  value: Cancellation | null;
  onChange: (value: Cancellation | null) => void;
  // Still awaiting preparation in the latest list.
  available: boolean;
  model: Model;
}) {
  const language = useStaffLanguage();
  const pickup = pickupMessages[language];
  const order = value?.order;
  const busy = !!order && model.busy === order.sessionId;
  const notice = order && model.notice?.requestId === order.sessionId ? model.notice : null;
  return (
    <ConfirmDialog
      open={!!value}
      tone="destructive"
      title={order ? `${pickup.cancel} #${order.number}` : pickup.cancel}
      description={available && !notice ? pickup.cancelHint : undefined}
      confirmLabel={available ? pickup.confirmCancel : undefined}
      cancelLabel={notice || !available ? staffMessages[language].close : pickup.keep}
      busy={busy}
      confirmDisabled={!model.activeFresh || model.active.isFetching || !!model.busy}
      onConfirm={async () => {
        if (value && (await model.cancelPickup(value.order.sessionId, value.reason)))
          onChange(null);
      }}
      onCancel={() => {
        if (notice) model.clearNotice();
        onChange(null);
      }}
    >
      {order && (
        <OrderIdentity ticket={order} channel={order.channel} acceptedAt={order.acceptedAt} />
      )}
      {available && !notice && order?.paidCents != null && (
        <p className="rounded-lg bg-warning-soft p-3 text-sm font-semibold text-warning-soft-foreground">
          {pickup.cancelRefund(formatMoney(order.paidCents, language))}
        </p>
      )}
      {available && value && (
        <div className="space-y-2">
          <Label htmlFor="reservation-cancel-reason">{pickup.cancelReason}</Label>
          <NativeSelect
            id="reservation-cancel-reason"
            className="w-full"
            value={value.reason ?? ""}
            disabled={busy}
            onChange={(event) => {
              const reason = event.target.value as ReservationCancelReason | "";
              onChange({ ...value, reason: reason || null });
            }}
          >
            <NativeSelectOption value="">{pickup.noCancelReason}</NativeSelectOption>
            {reservationCancelReasons.map((reason) => (
              <NativeSelectOption key={reason} value={reason}>
                {pickup.cancelReasons[reason]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      )}
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {!available && !notice && <Notice tone="warning">{pickup.cancelUnavailable}</Notice>}
    </ConfirmDialog>
  );
}
