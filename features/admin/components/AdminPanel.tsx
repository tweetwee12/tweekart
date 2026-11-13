"use client";

import {
  BarChart3,
  Boxes,
  FileText,
  Landmark,
  LayoutGrid,
  Megaphone,
  Settings,
  Store,
  Truck,
  TrendingUp,
  Users,
  Wallet
} from "lucide-react";
import { PanelShell, type PanelNavSection, type PanelUser } from "@/components/panel/PanelShell";

/**
 * Admin navigation: twelve entries instead of thirty-eight links. Pages that
 * serve the same job sit in one dropdown, and the groups run in the order a
 * working day does — the money and the orders first, then the catalogue and
 * the people, then growth, then the system itself.
 *
 * Every page is still exactly one click from an open group, Ctrl/⌘-K still
 * searches all of them, and the group holding the current page opens itself.
 *
 * This module is a Client Component because the icons are components, and a
 * component cannot be passed from the server layout across the RSC boundary.
 */
const SECTIONS: PanelNavSection[] = [
  {
    heading: "Operations",
    items: [
      { href: "/admin", label: "Dashboard", Icon: LayoutGrid },
      {
        label: "Sales",
        Icon: TrendingUp,
        children: [
          { href: "/admin/sales", label: "Sales overview" },
          { href: "/admin/sales/execution", label: "Execution sheet (GST)" },
          { href: "/admin/sales/master-sheet", label: "Sales master sheet" }
        ]
      },
      {
        label: "Orders",
        Icon: Truck,
        children: [
          { href: "/admin/orders", label: "All orders" },
          { href: "/admin/returns", label: "Returns & refunds" },
          { href: "/admin/shipping/pickup", label: "Pickup addresses" }
        ]
      },
      {
        label: "Products",
        Icon: Boxes,
        children: [
          { href: "/admin/products", label: "Product approval" },
          { href: "/admin/products/master-sheet", label: "Product master sheet" },
          { href: "/admin/catalog", label: "Catalog" },
          { href: "/admin/categories", label: "Categories" },
          { href: "/admin/reviews", label: "Reviews" },
          { href: "/admin/image-search", label: "Search by photo" }
        ]
      },
      {
        label: "Sellers",
        Icon: Store,
        children: [
          { href: "/admin/sellers", label: "Sellers" },
          { href: "/admin/sellers/master-sheet", label: "Seller master sheet" }
        ]
      },
      {
        label: "Customers",
        Icon: Users,
        children: [
          { href: "/admin/customers", label: "Customer master sheet" },
          { href: "/admin/b2b", label: "B2B applications" },
          { href: "/admin/support", label: "Support tickets" }
        ]
      },
      {
        label: "Finance",
        Icon: Wallet,
        children: [{ href: "/admin/finance", label: "Payments & payouts" }]
      },
      {
        // The GST compliance pages (migration 105) beside the GSTR-8 tools
        // they build on, in the order a month's filing runs.
        label: "GST",
        Icon: Landmark,
        children: [
          { href: "/admin/gst/compliance", label: "Compliance dashboard" },
          { href: "/admin/gst/filings", label: "Filings & challans" },
          { href: "/admin/gst", label: "GSTR-8 working" },
          { href: "/admin/gst/utility", label: "GSTR-8 utility" },
          { href: "/admin/gst/tcs", label: "TCS ledger" },
          { href: "/admin/gst/invoices", label: "Invoice register" },
          { href: "/admin/gst/reconciliation", label: "Reconciliation" },
          { href: "/admin/gst/sellers", label: "Seller GST" },
          { href: "/admin/gst/products", label: "Product tax" },
          { href: "/admin/hsn", label: "HSN manager" }
        ]
      }
    ]
  },
  {
    heading: "Growth",
    items: [
      {
        label: "Marketing",
        Icon: Megaphone,
        children: [
          { href: "/admin/coupons", label: "Coupons" },
          { href: "/admin/push", label: "App push" },
          { href: "/admin/push/analytics", label: "Push analytics" }
        ]
      },
      {
        label: "Analytics",
        Icon: BarChart3,
        children: [
          { href: "/admin/analytics", label: "Traffic" },
          { href: "/admin/behavior", label: "Behavior" }
        ]
      },
      {
        label: "Content",
        Icon: FileText,
        children: [
          { href: "/admin/cms", label: "CMS" },
          { href: "/admin/footer", label: "Footer" }
        ]
      }
    ]
  },
  {
    heading: "System",
    items: [
      {
        label: "Settings",
        Icon: Settings,
        children: [
          { href: "/admin/users", label: "Users" },
          { href: "/admin/audit", label: "Audit log" }
        ]
      }
    ]
  }
];

export function AdminPanel({ user, children }: { user: PanelUser; children: React.ReactNode }) {
  return (
    <PanelShell brand="Admin" sections={SECTIONS} user={user}>
      {children}
    </PanelShell>
  );
}
