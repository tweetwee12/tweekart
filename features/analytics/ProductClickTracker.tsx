"use client";
import { track } from "./beacon";

/**
 * Counts a click on a product card — the step before the product page, and the
 * one that tells a seller whether their photo, title and price are winning the
 * browse (see migration 062).
 *
 * Wraps the card's `Link` rather than replacing it: the anchor stays a real
 * anchor, so middle-click, cmd-click, "open in new tab" and crawlers all behave
 * exactly as before, and a blocked beacon can never stop the navigation.
 *
 * `path` is the product page the click leads TO, so clicks and views attribute
 * to the same listing.
 */
export function ProductClickTracker({
  path,
  children
}: {
  path: string;
  children: React.ReactNode;
}) {
  function onClickCapture(e: React.MouseEvent<HTMLDivElement>) {
    // Cards carry their own controls — the wishlist heart sits on top of the
    // image. Those clicks are not "went to look at the product", so counting
    // them would inflate clicks against views and make the ratio meaningless.
    if ((e.target as HTMLElement).closest?.("button")) return;
    // Right-click and modifier-clicks open the product too, but a plain
    // contextmenu press does not; only count what actually navigates or opens.
    if (e.button !== 0 && e.button !== 1) return;
    track("product_click", path);
  }

  return (
    // Capture phase so the click is recorded even if something inside stops
    // propagation; `display: contents` keeps the wrapper out of the grid layout,
    // so the card still sits directly in its parent's grid track.
    <div style={{ display: "contents" }} onClickCapture={onClickCapture}>
      {children}
    </div>
  );
}
