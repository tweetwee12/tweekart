import "server-only";

// Razorpay REST client (no SDK dep — keep bundle slim).
// Docs: https://razorpay.com/docs/api/orders/create

const BASE = "https://api.razorpay.com/v1";

function authHeader(): string {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw new Error("RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET not configured");
  return "Basic " + Buffer.from(`${id}:${secret}`).toString("base64");
}

export type RazorpayOrder = {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
};

export async function createRazorpayOrder(opts: {
  amount: number; // paise
  currency?: string;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrder> {
  const res = await fetch(`${BASE}/orders`, {
    method: "POST",
    headers: { Authorization: authHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({
      amount: opts.amount,
      currency: opts.currency ?? "INR",
      receipt: opts.receipt,
      notes: opts.notes ?? {}
    })
  });
  if (!res.ok) throw new Error(`Razorpay order creation failed: ${res.status} ${await res.text()}`);
  return res.json();
}

/**
 * Refund a captured payment. No `amountPaise` refunds whatever is left of it.
 * A payment Razorpay says is already fully refunded counts as success: a
 * webhook retry must not turn a refund that happened into an error.
 */
export async function refundPayment(
  paymentId: string,
  opts: { amountPaise?: number; notes?: Record<string, string> } = {}
): Promise<{ ok: true; refundId: string | null; already: boolean } | { ok: false; message: string }> {
  const res = await fetch(`${BASE}/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: "POST",
    headers: { Authorization: authHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({ ...(opts.amountPaise ? { amount: opts.amountPaise } : {}), notes: opts.notes ?? {} })
  });
  const json = (await res.json().catch(() => null)) as { id?: string; error?: { description?: string } } | null;
  if (res.ok) return { ok: true, refundId: json?.id ?? null, already: false };
  const message = json?.error?.description ?? `Razorpay refund failed (${res.status})`;
  if (/fully refunded/i.test(message)) return { ok: true, refundId: null, already: true };
  return { ok: false, message };
}
