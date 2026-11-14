export function ApprovalBadge({ status }: { status: "pending" | "approved" | "rejected" }) {
  const map = {
    pending: { bg: "bg-warning-50", text: "text-warning-700", label: "Pending review" },
    approved: { bg: "bg-success-50", text: "text-success-700", label: "Approved" },
    rejected: { bg: "bg-danger-50", text: "text-danger-700", label: "Rejected" }
  } as const;
  const s = map[status];
  return (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${s.bg} ${s.text}`}>{s.label}</span>
  );
}

const ORDER_LABEL: Record<string, { label: string; bg: string; text: string }> = {
  pending_payment: { label: "Awaiting payment", bg: "bg-warning-50", text: "text-warning-700" },
  placed: { label: "Placed", bg: "bg-ink-100", text: "text-navy-800" },
  confirmed: { label: "Confirmed", bg: "bg-info-50", text: "text-info-700" },
  packed: { label: "Packed", bg: "bg-info-50", text: "text-info-700" },
  shipped: { label: "Shipped", bg: "bg-info-50", text: "text-info-700" },
  delivered: { label: "Delivered", bg: "bg-success-50", text: "text-success-700" },
  cancelled: { label: "Cancelled", bg: "bg-ink-100", text: "text-ink-500" },
  rejected: { label: "Rejected", bg: "bg-danger-50", text: "text-danger-700" }
};

export function OrderStatusBadge({ status }: { status: string }) {
  // An unknown status is shown as itself, never passed off as "Placed".
  const s = ORDER_LABEL[status] ?? { label: status.replace(/_/g, " "), bg: "bg-ink-100", text: "text-ink-700" };
  return (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${s.bg} ${s.text}`}>{s.label}</span>
  );
}
