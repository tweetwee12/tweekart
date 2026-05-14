"use client";
import { CreditCard, Banknote, ShieldCheck, ArrowRight, ArrowLeft } from "lucide-react";
import type { PaymentMethod } from "@/features/orders/types";
import { rupees } from "@/lib/format";

type Props = {
  selected: PaymentMethod;
  onSelect: (m: PaymentMethod) => void;
  codEligible: boolean;
  codReason?: string;
  total: number;
  pending: boolean;
  onBack: () => void;
  onPlace: () => void;
};

export function PaymentStep({ selected, onSelect, codEligible, codReason, total, pending, onBack, onPlace }: Props) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-6">
      <h2 className="font-display font-extrabold text-lg mb-4">Payment method</h2>

      <MethodOption
        id="razorpay"
        title="Pay online"
        subtitle="Razorpay · UPI, cards, netbanking, wallets"
        Icon={CreditCard}
        selected={selected === "razorpay"}
        onSelect={() => onSelect("razorpay")}
        disabled={false}
      />
      <MethodOption
        id="cod"
        title="Cash on delivery"
        subtitle={codEligible ? "Pay when your order arrives" : codReason ?? "Not eligible for this order"}
        Icon={Banknote}
        selected={selected === "cod"}
        onSelect={() => onSelect("cod")}
        disabled={!codEligible}
      />

      <div className="flex gap-2.5 px-3.5 py-3 bg-success-50 rounded-md mt-3.5 text-[13px] text-success-700">
        <ShieldCheck size={18} strokeWidth={1.75} className="shrink-0" />
        <span>
          <b>Buyer protection</b> — full refund if your order doesn't match the listing.
        </span>
      </div>

      <div className="flex gap-2.5 mt-5">
        <button
          type="button"
          onClick={onBack}
          className="h-12 px-5 rounded-md border border-ink-300 font-semibold hover:bg-ink-100"
        >
          <ArrowLeft size={16} strokeWidth={1.75} className="inline mr-1" /> Back
        </button>
        <button
          type="button"
          onClick={onPlace}
          disabled={pending}
          className="flex-1 h-12 px-5 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 hover:bg-orange-600"
        >
          {pending ? "Placing…" : `Place order · ${rupees(total)}`}
          {!pending && <ArrowRight size={16} strokeWidth={1.75} />}
        </button>
      </div>
    </section>
  );
}

function MethodOption({
  title,
  subtitle,
  Icon,
  selected,
  onSelect,
  disabled
}: {
  id: string;
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  selected: boolean;
  onSelect: () => void;
  disabled: boolean;
}) {
  return (
    <label
      className={`flex items-center gap-3 p-3.5 rounded-md mb-2.5 cursor-pointer transition-colors ${
        disabled
          ? "border border-ink-200 bg-ink-100 opacity-60 cursor-not-allowed"
          : selected
          ? "border-2 border-orange-500 bg-orange-50"
          : "border border-ink-200 bg-white"
      }`}
    >
      <input
        type="radio"
        name="payment"
        checked={selected && !disabled}
        onChange={onSelect}
        disabled={disabled}
        className="accent-[var(--tk-orange-500)]"
      />
      <div className="w-9 h-9 rounded-md bg-white border border-ink-100 flex items-center justify-center text-orange-600">
        <Icon size={18} strokeWidth={1.75} />
      </div>
      <div className="flex-1">
        <div className="font-bold text-sm">{title}</div>
        <div className="text-[12px] text-ink-600 mt-0.5">{subtitle}</div>
      </div>
    </label>
  );
}
