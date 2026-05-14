"use client";

declare global {
  interface Window {
    Razorpay?: new (opts: RazorpayOptions) => { open: () => void; on: (event: string, cb: (resp: unknown) => void) => void };
  }
}

type RazorpayHandlerResponse = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description?: string;
  order_id: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color?: string };
  handler: (resp: RazorpayHandlerResponse) => void;
  modal?: { ondismiss?: () => void };
};

let loading: Promise<void> | null = null;

export function loadRazorpay(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("server"));
  if (window.Razorpay) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("Failed to load Razorpay"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export async function openRazorpay(opts: {
  key_id: string;
  rzp_order_id: string;
  amount: number;
  currency: string;
  order_no: string;
  onSuccess: (r: RazorpayHandlerResponse) => void;
  onDismiss: () => void;
}) {
  await loadRazorpay();
  const rzp = new window.Razorpay!({
    key: opts.key_id,
    amount: opts.amount,
    currency: opts.currency,
    name: "Tweekart",
    description: `Order ${opts.order_no}`,
    order_id: opts.rzp_order_id,
    theme: { color: "#FF7A0F" },
    handler: opts.onSuccess,
    modal: { ondismiss: opts.onDismiss }
  });
  rzp.open();
}
