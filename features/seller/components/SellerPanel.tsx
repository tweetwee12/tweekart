"use client";

import {
  Box,
  ClipboardList,
  FileMinus,
  FileSpreadsheet,
  ImagePlus,
  Landmark,
  LayoutGrid,
  Receipt,
  RotateCcw,
  Tags,
  TrendingUp,
  Truck,
  User,
  Wallet
} from "lucide-react";
import { PanelShell, type PanelNavSection, type PanelUser } from "@/components/panel/PanelShell";

/**
 * Seller navigation. Dashboard sits on its own above the groups — it is the way
 * back out of whatever you are in, not another trading surface.
 *
 * Client Component for the same reason as AdminPanel: the icons are components,
 * which cannot cross the RSC boundary as props.
 */
const SECTIONS: PanelNavSection[] = [
  { items: [{ href: "/seller/dashboard", label: "Dashboard", Icon: LayoutGrid }] },
  {
    heading: "Selling",
    items: [
      { href: "/seller/orders", label: "Orders", Icon: Truck },
      { href: "/seller/returns", label: "Returns", Icon: RotateCcw },
      { href: "/seller/products", label: "Products", Icon: Box },
      { href: "/seller/products/master-sheet", label: "Product master sheet", Icon: FileSpreadsheet },
      { href: "/seller/images", label: "Image upload", Icon: ImagePlus },
      { href: "/seller/inventory", label: "Inventory", Icon: ClipboardList },
      { href: "/seller/pricing", label: "B2B pricing", Icon: Tags }
    ]
  },
  {
    heading: "Money",
    items: [
      { href: "/seller/payments", label: "Payments", Icon: Wallet },
      { href: "/seller/sales/master-sheet", label: "Sales master sheet", Icon: Receipt },
      { href: "/seller/gst", label: "GST statement", Icon: Landmark },
      { href: "/seller/sales/credit-notes", label: "Credit notes", Icon: FileMinus },
      { href: "/seller/reports", label: "Reports", Icon: TrendingUp }
    ]
  },
  { heading: "Account", items: [{ href: "/seller/account", label: "Account", Icon: User }] }
];

export function SellerPanel({ user, children }: { user: PanelUser; children: React.ReactNode }) {
  return (
    <PanelShell brand="Seller" sections={SECTIONS} user={user}>
      {children}
    </PanelShell>
  );
}
