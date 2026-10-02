"use client";

import {
  Activity,
  BarChart3,
  Boxes,
  Camera,
  Briefcase,
  ClipboardList,
  Contact,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Hash,
  History,
  Landmark,
  LayoutGrid,
  MapPin,
  PanelBottom,
  Percent,
  Receipt,
  RotateCcw,
  LifeBuoy,
  Star,
  Ticket,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  Wallet,
  BellRing,
  ChartNoAxesColumn
} from "lucide-react";
import { PanelShell, type PanelNavSection, type PanelUser } from "@/components/panel/PanelShell";

/**
 * Admin navigation, grouped by the job being done rather than one flat list of
 * twenty-two links — the rail is long enough that an unbroken column gives an
 * admin nothing to aim at.
 *
 * This module is a Client Component because the icons are components, and a
 * component cannot be passed from the server layout across the RSC boundary.
 */
const SECTIONS: PanelNavSection[] = [
  {
    heading: "Overview",
    items: [
      { href: "/admin", label: "Dashboard", Icon: LayoutGrid },
      { href: "/admin/sales", label: "Sales", Icon: TrendingUp },
      { href: "/admin/analytics", label: "Traffic", Icon: BarChart3 },
      { href: "/admin/behavior", label: "Behavior", Icon: Activity }
    ]
  },
  {
    heading: "Catalogue",
    items: [
      { href: "/admin/products", label: "Product approval", Icon: FileCheck2 },
      { href: "/admin/products/master-sheet", label: "Product master sheet", Icon: FileSpreadsheet },
      { href: "/admin/catalog", label: "Catalog", Icon: Boxes },
      { href: "/admin/categories", label: "Categories", Icon: Percent },
      { href: "/admin/image-search", label: "Search by photo", Icon: Camera }
    ]
  },
  {
    heading: "People",
    items: [
      { href: "/admin/sellers", label: "Sellers", Icon: Users },
      { href: "/admin/sellers/master-sheet", label: "Seller master sheet", Icon: ClipboardList },
      { href: "/admin/b2b", label: "B2B applications", Icon: Briefcase },
      { href: "/admin/customers", label: "Customer master sheet", Icon: Contact },
      { href: "/admin/users", label: "Users", Icon: UserCog }
    ]
  },
  {
    heading: "Commerce",
    items: [
      { href: "/admin/orders", label: "Orders", Icon: Truck },
      { href: "/admin/shipping/pickup", label: "Pickup addresses", Icon: MapPin },
      { href: "/admin/sales/master-sheet", label: "Sales master sheet", Icon: Receipt },
      { href: "/admin/finance", label: "Finance", Icon: Wallet },
      { href: "/admin/gst", label: "GST & TCS", Icon: Landmark },
      { href: "/admin/hsn", label: "HSN manager", Icon: Hash },
      { href: "/admin/gst/utility", label: "GSTR-8 utility", Icon: FileSpreadsheet },
      { href: "/admin/coupons", label: "Coupons", Icon: Ticket },
      { href: "/admin/push", label: "App push", Icon: BellRing },
      { href: "/admin/push/analytics", label: "Push analytics", Icon: ChartNoAxesColumn },
      { href: "/admin/returns", label: "Returns", Icon: RotateCcw },
      { href: "/admin/support", label: "Support", Icon: LifeBuoy },
      { href: "/admin/reviews", label: "Reviews", Icon: Star }
    ]
  },
  {
    heading: "Site",
    items: [
      { href: "/admin/cms", label: "CMS", Icon: FileText },
      { href: "/admin/footer", label: "Footer", Icon: PanelBottom },
      { href: "/admin/audit", label: "Audit log", Icon: History }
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
