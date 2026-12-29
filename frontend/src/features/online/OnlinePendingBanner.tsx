import { useContext, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { BellRing } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { onlineOnly } from "@/features/accounts/state";
import type { CurrentAccount } from "@/features/accounts/api";
import { onlineRing, onlineRingTwice } from "@/lib/alert-sound";
import { syncIsFresh } from "@/lib/live-view";
import { useAlertSound } from "@/lib/useAlertSound";
import { isLive, onLifecycleChange, useLiveView } from "@/lib/useLiveView";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { storeKey } from "@/lib/store-views";
import { onlinePendingQuery } from "./api";
import { onlineOrdersMessages } from "./messages";
import { PreparationContext } from "./preparation-context";
import { PreparationNotice } from "./PreparationAlerts";
import { pendingBanner } from "./state";

// Repeats the ring at this interval while someone is waiting.
const RING_EVERY = 3_000;

// The wide detail column sticks below this banner, including any wrapped text or sound prompt.
function measureBanner(banner: HTMLDivElement | null) {
  const main = banner?.closest("main");
  if (!banner || !main) return;
  const update = () => main.style.setProperty("--staff-banner-height", `${banner.offsetHeight}px`);
  update();
  const observer = new ResizeObserver(update);
  observer.observe(banner, { box: "border-box" });
  return () => {
    observer.disconnect();
    main.style.removeProperty("--staff-banner-height");
  };
}

// One line above every staff page while online requests wait, ringing until someone accepts or rejects
// them, twice over while any has a card hold. It has no mute and no device switch, and the kitchen's
// sound switch does not touch it; only a visible, online page polls and rings. It stays mounted at
// zero, so the first tap anywhere already unlocks the browser's audio before an order arrives.
export function OnlinePendingBanner({ account }: { account: CurrentAccount }) {
  const m = onlineOrdersMessages[useStaffLanguage()];
  const view = useLiveView();
  const client = useQueryClient();
  // This banner stays mounted across staff routes. Disabled observers alone
  // would let pre-suspension reads land with a fresh timestamp after resume.
  useEffect(
    () =>
      onLifecycleChange(() => {
        if (isLive()) return;
        for (const view of ["online-pending", "online-active", "online-not-accepted"] as const)
          void client.cancelQueries({ queryKey: storeKey(view, account) });
      }),
    [client, account],
  );
  const pending = useQuery({
    ...onlinePendingQuery(account),
    enabled: view.active,
    refetchInterval: view.active ? 10_000 : false,
    refetchIntervalInBackground: false,
  });
  const banner = pendingBanner(pending.data?.items ?? []);
  const count = banner?.count ?? 0;
  const fresh = syncIsFresh(
    pending.data?.receivedAt ?? 0,
    view.now,
    view.resumeAfter,
    view.active,
    pending.isError,
  );
  const ringing = fresh && count > 0;
  const { play, soundBlocked, soundUnsupported } = useAlertSound(
    null,
    banner?.paid ? onlineRingTwice : onlineRing,
  );
  useEffect(() => {
    if (!ringing) return;
    play();
    const timer = window.setInterval(play, RING_EVERY);
    return () => window.clearInterval(timer);
  }, [ringing, play]);

  // The online-only list can be filtered or showing a detail. Keep a direct way to the
  // incoming requests even on that page.
  const onOrdersPage = !!useMatchRoute()({ to: "/staff/online" });
  const prep = useContext(PreparationContext);
  if (!banner && !prep) return null;
  return (
    <div
      ref={measureBanner}
      className="sticky top-0 z-30 -mx-4 -mt-[max(1.25rem,env(safe-area-inset-top))] mb-4 pt-safe bg-shell sm:-mx-6 md:-mt-8 lg:-mx-8"
    >
      {banner && (
        <div
          role="status"
          className="bg-warning px-4 text-warning-foreground shadow-xs sm:px-6 lg:px-8"
        >
          <div className="mx-auto flex max-w-6xl items-center gap-2 py-1.5 sm:gap-3">
            <BellRing className="size-5 shrink-0" aria-hidden />
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              <p className="font-semibold">{m.banner(count)}</p>
              {banner.paid > 0 && (
                <span className="rounded-full bg-card px-2.5 py-0.5 text-sm font-medium text-card-foreground">
                  {m.bannerHolds(banner.paid)}
                </span>
              )}
            </div>
            {(!onOrdersPage || onlineOnly(account)) && (
              <Link to="/staff/online" className={buttonVariants({ variant: "outline" })}>
                {m.view}
              </Link>
            )}
          </div>
          {banner.full && (
            <p className="mx-auto max-w-6xl pb-2 text-sm font-medium">{m.bannerFull}</p>
          )}
          {/* Hidden while the page itself asks for the same tap (kitchen and pass, QueueDeviceNotices):
          one tap unlocks both. With that page's own sound off it asks nothing, so this line stays. */}
          {(soundBlocked || soundUnsupported) && (
            <p className="mx-auto max-w-6xl pb-2 text-sm [:root:has([data-sound-prompt])_&]:hidden">
              {soundUnsupported ? m.soundUnsupported : m.tapForSound}
            </p>
          )}
        </div>
      )}
      {prep && (
        <div className="mx-auto max-w-6xl">
          <PreparationNotice />
        </div>
      )}
    </div>
  );
}
