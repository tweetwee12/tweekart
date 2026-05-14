import { Coins, Clock, ArrowUpRight, ArrowDownToLine } from "lucide-react";
import type { CoinSummary } from "../types";

function coins(n: number): string {
  return `${n.toLocaleString("en-IN")} coins`;
}

export function BalanceCards({ summary }: { summary: CoinSummary }) {
  return (
    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <Card icon={Coins} label="Available balance" value={coins(summary.confirmed_balance)} accent="orange" />
      <Card icon={ArrowUpRight} label="Total earned" value={coins(summary.confirmed_earned)} accent="success" />
      <Card icon={Clock} label="Pending coins" value={coins(summary.pending_earned)} accent="warning" />
      <Card icon={ArrowDownToLine} label="Total withdrawn" value={coins(summary.confirmed_withdrawn)} />
    </section>
  );
}

function Card({
  icon: Icon,
  label,
  value,
  accent
}: {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  label: string;
  value: string;
  accent?: "orange" | "success" | "warning";
}) {
  const tone =
    accent === "orange"
      ? "bg-orange-50 text-orange-700 border-orange-100"
      : accent === "success"
      ? "bg-success-50 text-success-700 border-success-100"
      : accent === "warning"
      ? "bg-warning-50 text-warning-700 border-warning-100"
      : "bg-white text-navy-800 border-ink-200";
  return (
    <div className={`rounded-xl border p-5 ${tone}`}>
      <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider opacity-80">
        <Icon size={14} strokeWidth={1.75} />
        {label}
      </div>
      <div
        className="font-display font-extrabold text-2xl tracking-tight mt-2"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {value}
      </div>
    </div>
  );
}
