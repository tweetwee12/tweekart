// Nested portal layout — the parent (b2b) layout enforces requireB2BUser and
// supplies the storefront-styled B2BTopNav + Footer. The B2B surface now reads
// like the main store (no sidebar): a full-width container holding a store-style
// catalog, cart, orders, and account. Primary nav lives in B2BTopNav.
export default function B2BPortalLayout({ children }: { children: React.ReactNode }) {
  return <div className="max-w-[1280px] mx-auto px-4 md:px-6 py-6">{children}</div>;
}
