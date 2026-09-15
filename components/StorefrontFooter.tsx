import { Footer } from "@/components/Footer";

// The storefront footer is desktop-only. On phones its job is already done by
// the bottom tab bar (MobileTabBar, md:hidden) and, on the PDP, by the fixed
// add-to-cart bar — the full multi-column footer just adds a long scroll past
// the end of the page. Surfaces with no mobile tab bar of their own (B2B, the
// seller apply flow) render <Footer /> directly and keep it at every width.
export function StorefrontFooter() {
  return (
    <div className="hidden md:block">
      <Footer />
    </div>
  );
}
