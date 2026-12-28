import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { staffMessages } from "@/lib/staff-messages";
import { useClosingContent } from "@/lib/useClosingContent";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import { useMediaQuery, WIDE_SCREEN } from "@/lib/useMediaQuery";

// Before a column sticks, the page heading and any wrapped alerts also take up
// space. Keep the order actions inside the viewport in both positions.
function fitDetail(column: HTMLElement | null) {
  if (!column) return;
  const update = () => {
    const top = Math.max(0, column.getBoundingClientRect().top);
    column.style.setProperty("--detail-top", `${top}px`);
  };
  update();
  const observer = new ResizeObserver(update);
  observer.observe(column.closest("main") ?? document.body);
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  return () => {
    observer.disconnect();
    window.removeEventListener("scroll", update);
    window.removeEventListener("resize", update);
  };
}

// A list with the selected record's detail. Wide screens show the detail as a non-modal column beside
// the list, so the list stays usable and visible to assistive technology; narrower screens open it as a
// full-height sheet that Escape, the close button or (with URL-driven selection) Back closes.
export function MasterDetail({
  open,
  title,
  onClose,
  detail,
  closeLabel,
  detailKey,
  pinHeader = false,
  sheetNotice,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  detail: ReactNode;
  closeLabel?: string;
  // Long order details keep their identity visible. A modal also needs its own
  // attention prompt, since the page banner behind it is inert.
  detailKey?: string;
  pinHeader?: boolean;
  sheetNotice?: ReactNode;
  children: ReactNode;
}) {
  const wide = useMediaQuery(WIDE_SCREEN);
  const fallbackClose = staffMessages[useStaffLanguage()].close;
  const closeText = closeLabel ?? fallbackClose;
  // Opening the sheet focuses its close button rather than the first field inside the detail.
  const close = useRef<HTMLButtonElement>(null);
  const previous = useRef(detailKey);
  useEffect(() => {
    const changed = previous.current && detailKey && previous.current !== detailKey;
    previous.current = detailKey;
    // Accepting replaces the request in place, removing the focused time button.
    if (!pinHeader || !changed) return;
    const frame = requestAnimationFrame(() => close.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [pinHeader, detailKey]);
  // The sheet slides out after the selection is cleared: it keeps the record it showed until then.
  const shownTitle = useClosingContent(open, title);
  const shownDetail = useClosingContent(open, detail);
  const shownKey = useClosingContent(open, detailKey);
  const shownNotice = useClosingContent(open, sheetNotice);
  if (wide)
    return (
      <div
        className={cn(
          "grid items-start gap-6",
          open && "grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)]",
        )}
      >
        <div className="min-w-0">{children}</div>
        {open && (
          <aside
            key={detailKey}
            ref={pinHeader ? fitDetail : undefined}
            aria-label={title}
            data-slot={pinHeader ? undefined : "detail-scroll"}
            className={cn(
              "surface sticky top-[calc(1.5rem+var(--staff-banner-height,0px))]",
              pinHeader
                ? "flex max-h-[calc(100dvh-var(--detail-top,6rem)-1rem)] flex-col overflow-hidden short:static short:max-h-none"
                : "max-h-[calc(100dvh-3rem-var(--staff-banner-height,0px))] overflow-y-auto p-5",
            )}
          >
            <div
              className={cn(
                "flex items-start justify-between gap-3",
                pinHeader ? "shrink-0 border-b px-5 pt-5 pb-3" : "mb-4",
              )}
            >
              <h2 className="min-w-0 text-lg font-semibold wrap-break-word">{title}</h2>
              <Button
                ref={close}
                variant="ghost"
                size="icon"
                aria-label={closeText}
                className="-mt-2 -mr-2"
                onClick={onClose}
              >
                <X />
              </Button>
            </div>
            {pinHeader ? (
              <div data-slot="detail-scroll" className="overflow-y-auto px-5 pt-4">
                {detail}
              </div>
            ) : (
              detail
            )}
          </aside>
        )}
      </div>
    );
  return (
    <>
      {children}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <SheetContent
          side="right"
          showCloseButton={false}
          initialFocus={close}
          className={cn(
            "gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg",
            pinHeader && "pb-safe",
          )}
        >
          <SheetHeader className="flex-row items-start justify-between gap-3 border-b pt-[max(1rem,env(safe-area-inset-top))]">
            <SheetTitle className="min-w-0 text-lg font-semibold wrap-break-word">
              {shownTitle}
            </SheetTitle>
            <SheetClose
              ref={close}
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={closeText}
                  className="-mt-2 -mr-2"
                />
              }
            >
              <X />
            </SheetClose>
          </SheetHeader>
          {shownNotice}
          <div
            key={shownKey}
            data-slot="detail-scroll"
            className={cn("flex-1 overflow-y-auto p-4", pinHeader ? "pb-0" : "pb-safe")}
          >
            {shownDetail}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
