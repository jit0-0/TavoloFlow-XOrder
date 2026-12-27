// Where the category row scrolls to bring the marked category to its middle (offset: how far that
// category's centre is from the row's), as far as the row can go.
export const centeredScroll = (scrollLeft: number, offset: number, maxScroll: number) =>
  Math.min(Math.max(scrollLeft + offset, 0), Math.max(maxScroll, 0));

type Rail = Pick<HTMLElement, "scrollWidth" | "clientWidth" | "scrollLeft">;

// Allow for a rounded scroll position at the end and iOS rubber-banding at either edge.
export const hasMoreCategories = (rail: Rail) =>
  rail.scrollWidth - rail.clientWidth - Math.max(0, rail.scrollLeft) > 1;

export function categoryFade(rail: Rail) {
  if (rail.scrollWidth - rail.clientWidth <= 1) return "none";
  if (rail.scrollLeft <= 1) return "right";
  return hasMoreCategories(rail) ? "both" : "left";
}

// The selected category sits in the middle, so the ones before and after it show too. A change of
// category glides there (never with reduced motion), however far: a row that jumps sideways reads as a
// flash, most of all under the category directory as it closes. The first paint and a resize put it
// there at once.
export function centerCategory(rail: HTMLElement, mayGlide: boolean) {
  if (rail.scrollWidth <= rail.clientWidth) return;
  const chip = rail
    .querySelector('button[aria-current="true"], button[aria-pressed="true"]')
    ?.getBoundingClientRect();
  if (!chip) return;
  const bounds = rail.getBoundingClientRect();
  const current = Math.max(0, rail.scrollLeft);
  const left = centeredScroll(
    current,
    chip.left + chip.width / 2 - (bounds.left + bounds.width / 2),
    rail.scrollWidth - rail.clientWidth,
  );
  if (Math.abs(left - current) < 1) return;
  const smooth = mayGlide && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  rail.scrollTo({ left, behavior: smooth ? "smooth" : "instant" });
}
