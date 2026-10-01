import "server-only";
import { imageSearchConfig as cfg } from "./config";

/**
 * Calls to the Python inference service (services/image-search), authenticated
 * with a bearer token. Bounded by timeouts; failures come back as a code the
 * caller maps to a customer message — never thrown with image data in them.
 */

export type ServiceError = { ok: false; code: string; status: number };
type Ok<T> = { ok: true } & T;

async function call<T>(path: string, init: RequestInit, timeoutMs: number): Promise<Ok<T> | ServiceError> {
  if (!cfg.serviceUrl || !cfg.apiKey) return { ok: false, code: "not_configured", status: 503 };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(cfg.serviceUrl + path, {
      ...init,
      headers: { ...(init.headers ?? {}), authorization: `Bearer ${cfg.apiKey}` },
      signal: ctrl.signal,
      cache: "no-store"
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: { code?: string } }) | null;
    if (!res.ok || !body) return { ok: false, code: body?.error?.code ?? `http_${res.status}`, status: res.status };
    return { ok: true, ...body };
  } catch (e) {
    return { ok: false, code: (e as Error)?.name === "AbortError" ? "timeout" : "unreachable", status: 503 };
  } finally {
    clearTimeout(timer);
  }
}

export type ServiceInfo = { model_name: string; revision: string; version: string; dims: number; preprocessing: Record<string, unknown> };

export function serviceInfo() {
  return call<ServiceInfo>("/v1/info", { method: "GET" }, 10_000);
}

/** One customer photo → unit-length embedding. */
export function embedQuery(bytes: Uint8Array, contentType: string) {
  return call<{ version: string; dims: number; embedding: number[] }>(
    "/v1/embed/query",
    { method: "POST", headers: { "content-type": contentType }, body: new Blob([bytes as Uint8Array<ArrayBuffer>]) },
    cfg.queryTimeoutMs
  );
}

/** Catalogue images (bytes already fetched from an allowed host) → embeddings, per item. */
export function embedBatch(items: Array<{ id: string; bytes: Uint8Array }>) {
  return call<{ version: string; dims: number; items: Array<{ id: string; embedding?: number[]; error?: { code: string } }> }>(
    "/v1/embed/batch",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: items.map(i => ({ id: i.id, data_b64: Buffer.from(i.bytes).toString("base64") })) })
    },
    cfg.batchTimeoutMs
  );
}

export async function serviceHealthy(): Promise<boolean> {
  if (!cfg.serviceUrl) return false;
  try {
    const res = await fetch(`${cfg.serviceUrl}/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}
