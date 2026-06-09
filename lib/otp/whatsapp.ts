import "server-only";

// Delivers a 6-digit OTP to a phone over WhatsApp via the Meta WhatsApp Cloud
// API (graph.facebook.com), using an approved "authentication"-category template.
//
// In OTP_MOCK mode (local/CI, or before the production WhatsApp template is
// approved) this is a no-op that reports success — the rest of the flow runs
// unchanged and the e2e suite uses the fixed mock code from features/checkout/phone.ts.
//
// Env:
//   OTP_MOCK=1                  — skip the real send
//   WHATSAPP_PHONE_NUMBER_ID    — the Cloud API phone-number ID (the sender)
//   WHATSAPP_ACCESS_TOKEN       — a System User / permanent access token
//   WHATSAPP_OTP_TEMPLATE       — approved authentication template name
//   WHATSAPP_TEMPLATE_LANG      — template language code (default "en")
//   WHATSAPP_GRAPH_VERSION      — Graph API version (default "v21.0")
export type SendResult = { ok: true } | { ok: false; reason: string };

export async function sendWhatsappOtp(phoneE164: string, code: string): Promise<SendResult> {
  if (process.env.OTP_MOCK === "1") return { ok: true };

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const template = process.env.WHATSAPP_OTP_TEMPLATE;
  const lang = process.env.WHATSAPP_TEMPLATE_LANG ?? "en";
  const version = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";
  if (!phoneNumberId || !accessToken || !template) {
    return { ok: false, reason: "whatsapp_not_configured" };
  }

  // Meta Cloud API wants the recipient as digits only (no leading "+").
  const to = phoneE164.replace(/^\+/, "");

  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: template,
          language: { code: lang },
          // Authentication template: the body shows the code, and the
          // one-time-password (copy-code) button carries the same code.
          // Reconcile this shape with the EXACT template you got approved if
          // it differs (e.g. a plain template without the OTP button would
          // drop the second component).
          components: [
            { type: "body", parameters: [{ type: "text", text: code }] },
            {
              type: "button",
              sub_type: "url",
              index: "0",
              parameters: [{ type: "text", text: code }]
            }
          ]
        }
      })
    });
    if (!res.ok) return { ok: false, reason: `whatsapp_http_${res.status}` };
    return { ok: true };
  } catch {
    return { ok: false, reason: "whatsapp_network_error" };
  }
}
