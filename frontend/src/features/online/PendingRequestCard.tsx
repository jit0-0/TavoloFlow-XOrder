import { useRef, useState } from "react";
import { Notice } from "@/components/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { errorTranslations } from "@/lib/api-messages";
import { formatTime, formatKm, formatMoney } from "@/lib/format";
import { displayName, type Language } from "@/lib/language";
import { optionSummary } from "@/lib/options";
import { formatPhone } from "@/lib/phone";
import { staffMessages } from "@/lib/staff-messages";
import { appointmentTime, staffTime } from "@/lib/staff-time";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import type { OnlinePendingPage, OnlinePendingRequest } from "./api";
import { CallIcon, DeliveryAddress, MapButton } from "./DeliveryAddress";
import { onlineOrdersMessages } from "./messages";
import type { Capture } from "./OnlineOrderDialogs";
import { pickupMessages } from "./pickup-messages";
import {
  bandMinOrderShortfall,
  deliveryFeeForTier,
  deliveryFeeFits,
  discountedTotal,
  formatCountdown,
  pendingDecisionIssue,
  PICKUP_MINUTES,
  URGENT_SECONDS,
  requestTimes,
  sameDeliveryTier,
  showsCountdown,
  type DeliveryTier,
} from "./state";
import { acceptChoices } from "./workspace";
import { workspaceMessages } from "./workspace-messages";
import type { useOnlineOrders } from "./useOnlineOrders";

// An amount that never wraps between the euro sign and the digits inside a longer line.
const amount = (cents: number, language: Language) =>
  formatMoney(cents, language).replace(" ", "\u00a0");

// Who ordered, how, and how long staff still have to decide.
function RequestHeader({
  request,
  times,
  serverNow,
  detail,
}: {
  detail: boolean;
  request: OnlinePendingRequest;
  times: ReturnType<typeof requestTimes>;
  serverNow: number;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  return (
    <header className="space-y-1">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        {detail ? (
          <div className="min-w-0">
            <p className="font-semibold wrap-break-word">{request.customerName}</p>
          </div>
        ) : (
          <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-2xl font-bold">
            <span className="tabular-nums">#{request.number}</span>
            <Badge variant="secondary">{m.fulfillment[request.fulfillment]}</Badge>
            {request.paid && <Badge variant="outline">{m.cardHold}</Badge>}
          </h3>
        )}
        {showsCountdown(times.remainingSeconds) ? (
          <div className="ml-auto max-w-full text-right text-sm">
            <p className="text-muted-foreground">{m.waited(times.waitedMinutes)}</p>
            <p
              className={cn(
                "font-semibold tabular-nums",
                times.remainingSeconds < URGENT_SECONDS && "text-destructive",
              )}
            >
              {m.remaining(formatCountdown(times.remainingSeconds))}
            </p>
          </div>
        ) : (
          // A reservation made outside the hours waits for the opening: by when, not how long.
          <div className="ml-auto max-w-full text-right text-sm tabular-nums">
            <p className="text-muted-foreground">
              {m.submittedAt(staffTime(request.submittedAt, language, serverNow))}
            </p>
            <p className="font-semibold">
              {m.confirmBy(staffTime(request.expiresAt, language, serverNow))}
            </p>
          </div>
        )}
      </div>
      {((!detail && request.customerName) || request.customerPhone) && (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            {!detail && request.customerName && (
              <p className="text-lg font-medium wrap-break-word">{request.customerName}</p>
            )}
            {request.customerPhone && (
              <p className="text-sm text-muted-foreground tabular-nums">
                {formatPhone(request.customerPhone)}
              </p>
            )}
          </div>
          {request.customerPhone && <CallIcon phone={request.customerPhone} />}
        </div>
      )}
    </header>
  );
}

// What was ordered and what it is worth.
function RequestLines({ request, codes }: { request: OnlinePendingRequest; codes: boolean }) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const c = staffMessages[language];
  return (
    <>
      <ul className="divide-y border-y">
        {request.items.map((line, index) => {
          const name = displayName(line, request.defaultLanguage, language);
          return (
            <li key={index} className="space-y-1 py-2">
              <div className="flex items-start justify-between gap-3">
                <p lang={name.language} className="min-w-0 font-medium wrap-break-word">
                  {line.quantity} ×{" "}
                  {codes && line.itemCode && (
                    <span className="text-muted-foreground">{line.itemCode} </span>
                  )}
                  {name.text}
                </p>
                <p className="shrink-0 tabular-nums">
                  {formatMoney(line.unitPriceCents * line.quantity, language)}
                </p>
              </div>
              {line.options.length > 0 && (
                <p className="text-sm text-muted-foreground wrap-break-word">
                  {optionSummary(line.options, request.defaultLanguage, language)}
                </p>
              )}
              {line.remark && (
                <p className="rounded-lg bg-warning-soft px-2.5 py-1.5 text-sm whitespace-pre-wrap wrap-break-word">
                  {c.remark(line.remark)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="space-y-1 text-right tabular-nums">
        {(request.fulfillment === "DELIVERY" || request.coupon) && (
          <p className="text-sm">{m.subtotal(formatMoney(request.itemsTotalCents, language))}</p>
        )}
        {request.coupon && (
          <p className="text-sm wrap-break-word">
            {m.coupon(
              request.coupon.code,
              request.coupon.percentOff,
              formatMoney(request.coupon.discountCents, language),
            )}
          </p>
        )}
        {request.fulfillment === "PICKUP" && (
          <p className="font-semibold">
            {request.heldCents !== null
              ? m.heldAmount(formatMoney(request.heldCents, language))
              : m.toCollect(formatMoney(discountedTotal(request), language))}
          </p>
        )}
      </div>
    </>
  );
}

// Where a delivery goes and its fee: the one quoted to the customer, otherwise the band whoever accepts
// picks by the road distance on the route from the restaurant.
function DeliveryTerms({
  request,
  delivery,
  tier,
  pick,
  disabled,
}: {
  request: OnlinePendingRequest;
  delivery: OnlinePendingPage["delivery"];
  tier: DeliveryTier | null | undefined;
  pick: (tier: DeliveryTier | null) => void;
  disabled: boolean;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const tiers = delivery?.tiers ?? [];
  const origin =
    delivery?.originLat != null && delivery.originLng != null
      ? { lat: delivery.originLat, lng: delivery.originLng }
      : null;
  const quoted = request.deliveryFeeCents;
  const due = discountedTotal(request);
  const tierLabelId = `delivery-tier-${request.id}`;
  return (
    <div className="space-y-2">
      {/* The address decides the band, so it sits right above the band choice. */}
      {request.deliveryAddress && (
        <DeliveryAddress
          address={request.deliveryAddress}
          notes={request.deliveryNotes}
          action={<MapButton address={request.deliveryAddress} origin={origin} compact />}
        />
      )}
      {quoted !== null ? (
        <p className="text-sm font-medium">
          {m.quotedFee(
            quoted === 0 ? m.free : amount(quoted, language),
            formatKm(request.deliveryDistanceMeters ?? 0, language),
          )}
        </p>
      ) : (
        <p id={tierLabelId} className="text-sm font-medium">
          {m.tierChoice}
        </p>
      )}
      {quoted !== null ? null : tiers.length === 0 ? (
        <Notice tone="warning">{m.noTiers}</Notice>
      ) : (
        // Compact cells, four to a row: up to eight bands fit in two rows, and "≤ 3 km" fits a
        // phone's quarter width. The radio covers its cell, so the whole cell is the target;
        // the picked one is filled.
        <RadioGroup
          aria-labelledby={tierLabelId}
          value={tier ? String(tier.maxMeters) : ""}
          disabled={disabled}
          onValueChange={(value) => pick(tiers.find((t) => String(t.maxMeters) === value) ?? null)}
          className="grid-cols-4"
        >
          {tiers.map((band) => {
            const bandFee = deliveryFeeForTier(band, due);
            return (
              <label
                key={band.maxMeters}
                className="relative flex min-h-14 min-w-0 cursor-pointer flex-col items-center justify-center rounded-xl border px-1 py-2 text-center text-sm font-medium tabular-nums transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-data-checked:border-primary has-data-checked:bg-accent has-data-checked:text-accent-foreground has-data-disabled:cursor-not-allowed has-data-disabled:opacity-50"
              >
                <RadioGroupItem
                  value={String(band.maxMeters)}
                  className="absolute inset-0 size-auto aspect-auto rounded-xl border-0 opacity-0 after:hidden"
                />
                <span className="min-w-0 wrap-break-word">
                  {m.tierDistance(formatKm(band.maxMeters, language))}
                </span>
                <span className="min-w-0">
                  {bandFee === 0 ? m.free : amount(bandFee, language)}
                </span>
              </label>
            );
          })}
        </RadioGroup>
      )}
    </div>
  );
}

// Keep the price and shortfall beside the decision even when a long ticket scrolls.
function DeliveryTotal({
  request,
  tier,
  changed,
  fee,
  amountTooLarge,
}: {
  request: OnlinePendingRequest;
  tier: DeliveryTier | null | undefined;
  changed: boolean;
  fee: number | null;
  amountTooLarge: boolean;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const due = discountedTotal(request);
  const shortfall = tier ? bandMinOrderShortfall(tier, due) : 0;
  return (
    <>
      {changed && (
        <Notice tone="warning">{errorTranslations[language].DELIVERY_FEE_CHANGED}</Notice>
      )}
      {amountTooLarge && (
        <Notice tone="error">{errorTranslations[language].DELIVERY_TOTAL_TOO_LARGE}</Notice>
      )}
      {fee !== null && !amountTooLarge && (
        <p
          aria-live="polite"
          className="flex flex-wrap justify-between gap-x-2 rounded-xl bg-secondary px-3 py-1.5 text-sm font-semibold tabular-nums"
        >
          {request.heldCents !== null
            ? m.heldAmount(amount(request.heldCents, language))
            : m.toCollect(amount(due + fee, language))}
          {request.deliveryFeeCents === null && (
            <span className="font-normal text-muted-foreground">
              {m.feeIncluded(amount(fee, language))}
            </span>
          )}
        </p>
      )}
      {/* Without a quote the customer could only be held to the lowest band's minimum; the
          picked band's own minimum is a warning, never a block: staff may still accept, call or
          reject as below the minimum. */}
      {tier && shortfall > 0 && (
        <Notice tone="warning" className="py-1">
          {m.belowBandMinimum(
            amount(tier.minOrderCents ?? 0, language),
            amount(shortfall, language),
          )}
        </Notice>
      )}
    </>
  );
}

// A request waiting for staff. What was ordered comes right after who and how long, the contact being only
// a small icon: staff decide from the dishes and the times, and call only when in doubt.
export function PendingRequestCard({
  request,
  page,
  model,
  onReject,
  onCapture,
  detail = false,
}: {
  detail?: boolean;
  request: OnlinePendingRequest;
  page: OnlinePendingPage;
  model: ReturnType<typeof useOnlineOrders>;
  onReject: (request: OnlinePendingRequest) => void;
  onCapture: (capture: Capture) => void;
}) {
  const language = useStaffLanguage();
  const m = onlineOrdersMessages[language];
  const pickup = pickupMessages[language];
  const serverNow = model.now;
  const times = requestTimes(request, serverNow);
  const check = model.checkState(request.id);
  const retryRead = check === "failed" || (detail && model.sync.pending.stalled);
  const feedback = check
    ? { failed: m.checkFailed, checking: m.checking, checked: m.stillWaiting }[check]
    : retryRead
      ? m.stale
      : null;
  const disabled =
    !model.fresh ||
    !!model.busy ||
    check === "checking" ||
    check === "failed" ||
    !!pendingDecisionIssue(request, serverNow);
  const delivery = request.fulfillment === "DELIVERY";
  const reservation = request.requestedPickupAt;
  const minutesFit = (minutes: number) => !pendingDecisionIssue(request, serverNow, minutes);
  // Delivery is accepted with one of the restaurant's current fee bands. A band edited or removed
  // meanwhile is no longer picked, so a new fee is never sent without being chosen again.
  const tiers = page.delivery?.tiers ?? [];
  const [picked, setPicked] = useState<DeliveryTier | "changed" | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  function pick(band: DeliveryTier | null) {
    setPicked(band);
    // The total and a possible minimum warning grow upward. Keep the chosen
    // band visible above them, without moving the time buttons.
    if (detail && band)
      requestAnimationFrame(() => {
        const footer = controls.current;
        if (!footer || getComputedStyle(footer).position !== "sticky") return;
        const scroll = footer.closest('[data-slot="detail-scroll"]');
        if (scroll) scroll.scrollTop = scroll.scrollHeight;
      });
  }
  const tier =
    picked && picked !== "changed" ? tiers.find((t) => sameDeliveryTier(t, picked)) : null;
  // Don't restore a stale choice if a later poll happens to bring back the original band.
  if (picked && picked !== "changed" && !tier) setPicked("changed");
  // A fee quoted to the customer is kept as it is; acceptance sends none.
  const quoted = request.deliveryFeeCents;
  const fee = quoted ?? (tier ? deliveryFeeForTier(tier, discountedTotal(request)) : null);
  const amountTooLarge = fee !== null && !deliveryFeeFits(request.itemsTotalCents, fee);
  const timeHint = delivery ? m.acceptWithDelivery : reservation ? pickup.prepChoice : m.acceptWith;
  const needsBand = delivery && quoted === null && tiers.length > 0 && fee === null;
  const hintId = `accept-time-${request.id}`;
  return (
    <article className={detail ? "space-y-3" : "surface @container space-y-3 p-4"}>
      <RequestHeader detail={detail} request={request} times={times} serverNow={serverNow} />
      {reservation && (
        <p className="rounded-lg bg-info-soft px-3 py-2 text-base font-semibold text-info-soft-foreground tabular-nums">
          {staffMessages[language].scheduledPickupAt(
            appointmentTime(reservation, language, serverNow),
          )}
        </p>
      )}
      <RequestLines request={request} codes={detail} />
      {delivery && (
        <DeliveryTerms
          request={request}
          delivery={page.delivery}
          tier={tier}
          pick={pick}
          disabled={disabled}
        />
      )}
      <div
        ref={controls}
        className={cn(
          "space-y-2",
          detail &&
            "sticky bottom-0 z-10 border-t bg-card py-2 lg:pb-4 [@media(max-height:36rem)]:static",
        )}
      >
        {delivery && (
          <DeliveryTotal
            request={request}
            tier={tier}
            changed={picked === "changed"}
            fee={fee}
            amountTooLarge={amountTooLarge}
          />
        )}
        {feedback ? (
          <Notice
            tone="warning"
            action={
              retryRead && (
                <Button
                  variant="outline"
                  disabled={!model.view.active || model.pending.isFetching}
                  onClick={model.refresh}
                >
                  {m.refresh}
                </Button>
              )
            }
          >
            {feedback}
          </Notice>
        ) : (
          model.notice?.requestId === request.id && (
            <Notice tone={model.notice.tone}>{model.notice.text}</Notice>
          )
        )}
        {/* The times stay disabled until a band is picked: say so where they are. Rejecting, the other
            way out, sits beside it as a secondary action that opens a confirmation. */}
        <div className="flex items-center justify-between gap-3">
          {detail && reservation ? (
            <Button
              className="flex-1"
              disabled={disabled}
              onClick={() => {
                if (request.heldCents !== null) onCapture({ request });
                else void model.accept(request, undefined, null, null);
              }}
            >
              {request.heldCents !== null ? m.captureConfirm : workspaceMessages[language].accept}
            </Button>
          ) : (
            <p id={hintId} className="min-w-0 text-sm font-medium text-balance">
              {needsBand ? m.acceptAfterBand : timeHint(request.heldCents !== null)}
            </p>
          )}
          <Button
            variant="outline"
            className="shrink-0 text-destructive hover:text-destructive"
            disabled={disabled}
            onClick={() => onReject(request)}
          >
            {m.reject}
          </Button>
        </div>
        {!(detail && reservation) && (
          <>
            {" "}
            {reservation && times.remainingSeconds > 0 && !PICKUP_MINUTES.some(minutesFit) && (
              <Notice tone="warning">{pickup.noPrepOptions}</Notice>
            )}
            <div
              role="group"
              aria-labelledby={hintId}
              className={cn(
                "grid gap-2",
                detail
                  ? "grid-cols-3"
                  : delivery
                    ? "grid-cols-3 @xl:grid-cols-6"
                    : "grid-cols-2 sm:grid-cols-4",
              )}
            >
              {acceptChoices(delivery, !!reservation, detail).map((minutes) => {
                const clock = formatTime(
                  reservation
                    ? Date.parse(reservation) - minutes * 60_000
                    : serverNow + minutes * 60_000,
                  language,
                );
                const label = delivery
                  ? m.acceptDeliveryLabel(request.number, minutes)
                  : reservation
                    ? pickup.prepLabel(minutes)
                    : m.acceptLabel(request.number, minutes);
                return (
                  <Button
                    key={minutes}
                    variant="soft"
                    size="lg"
                    className={
                      detail
                        ? "flex-col gap-0 px-1 py-1 tabular-nums"
                        : delivery
                          ? "px-2"
                          : undefined
                    }
                    disabled={
                      disabled ||
                      !minutesFit(minutes) ||
                      amountTooLarge ||
                      (delivery && fee === null)
                    }
                    aria-label={detail ? label + " · " + clock : label}
                    onClick={async () => {
                      // Prepaid requests are pickups or quoted deliveries: no band to send.
                      if (request.heldCents !== null) {
                        onCapture({
                          request,
                          minutes,
                          label: label,
                        });
                        return;
                      }
                      const manual = delivery && quoted === null;
                      const accepted = await model.accept(
                        request,
                        minutes,
                        manual ? fee : null,
                        manual ? (tier?.maxMeters ?? null) : null,
                      );
                      if (!accepted) setPicked(null);
                    }}
                  >
                    {m.minutes(minutes)}
                    {detail && <span className="text-xs font-medium">{clock}</span>}
                  </Button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </article>
  );
}
