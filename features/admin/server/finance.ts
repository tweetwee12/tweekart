import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { presignDownload } from "@/lib/r2";

// Build the admin-only redirect URL the UI uses to fetch a private file.
// Clicking this hits /api/admin/r2/download, which re-checks admin auth and
// presigns the R2 GET URL at request time — the signed URL itself is never
// embedded in the page.
function adminDownloadHref(key: string): string {
  return `/api/admin/r2/download?key=${encodeURIComponent(key)}`;
}

// ----------- Finance: B2B payments --------------------------------------

export async function listPendingB2BPayments() {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("b2b_payment_receipts")
    .select(`
      id, file_url, file_name, file_size, content_type, payer_note, status, uploaded_at,
      order:b2b_orders!inner(id, order_no, total, user_id, status)
    `)
    .eq("status", "verification_pending")
    .order("uploaded_at", { ascending: true })
    .limit(50);
  if (error) throw error;

  // `file_url` holds the R2 object KEY (receipts live in the private bucket).
  // Two URLs are returned:
  //   * download_url — admin route that re-checks auth and redirects to a
  //     freshly-signed GET URL on click. Use this as the link target.
  //   * preview_url — a presigned URL for inline <img> thumbnails. Short TTL
  //     and rendered with referrerPolicy="no-referrer" so the signed URL
  //     does not leak via Referer or page navigations.
  // The raw object key is never sent to the client.
  type ReceiptRow = { id: string; file_url: string; content_type: string; [k: string]: unknown };
  const rows = (data ?? []) as ReceiptRow[];
  return Promise.all(
    rows.map(async row => {
      const isImage = String(row.content_type).startsWith("image/");
      const preview_url = isImage
        ? await presignDownload(row.file_url, 120).catch(() => "")
        : "";
      const { file_url: _key, ...rest } = row;
      return {
        ...rest,
        download_url: adminDownloadHref(row.file_url),
        preview_url
      };
    })
  );
}

// ----------- Finance: Payouts --------------------------------------------

export async function listPayouts(status: "payable" | "processing" | "paid" | "all" = "payable") {
  const sb = await supabaseServer();
  let q = sb
    .from("payouts")
    .select("id, seller_id, period_start, period_end, gross, commission_pct, commission_amount, net, status, utr, paid_at")
    .order("period_end", { ascending: false })
    .limit(100);
  if (status !== "all") q = q.eq("status", status);
  const { data } = await q;
  return data ?? [];
}

// ----------- Finance: Agent withdrawals ----------------------------------

export async function listAgentWithdrawals(status: "pending" | "approved" | "paid" | "rejected" | "all" = "pending") {
  const sb = await supabaseServer();
  let q = sb
    .from("agent_withdrawals")
    .select("id, agent_id, amount, destination, status, requested_at, reviewer_note, utr, paid_at")
    .order("requested_at", { ascending: false })
    .limit(100);
  if (status !== "all") q = q.eq("status", status);
  const { data } = await q;
  return data ?? [];
}
