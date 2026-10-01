#!/usr/bin/env node
// Resumable catalogue backfill / worker for search by photo.
//
//   node scripts/image-index.mjs --base http://localhost:3000 --all       # backfill: queue every product, until done
//   node scripts/image-index.mjs --base http://localhost:3000             # until done
//   node scripts/image-index.mjs --base https://tweekart.com --watch 300  # forever, every 5 min
//
// Calls POST /api/cron/image-index (≈50 s of work each) with CRON_SECRET
// (read from the environment or .env.local) until the change queue and the
// pending rows are both empty. All progress is in the database, so stopping
// and re-running carries on where it left off. Queue every product first
// with the admin page's "Re-queue everything" (or POST /api/admin/image-search).
import nextEnv from "@next/env";
import { fileURLToPath } from "node:url";

nextEnv.loadEnvConfig(fileURLToPath(new URL("..", import.meta.url)));
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const base = (arg("base", "http://localhost:3000") || "").replace(/\/$/, "");
const watch = Number(arg("watch", "0"));
const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("CRON_SECRET is not set");
  process.exit(1);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
let enqueueAll = process.argv.includes("--all");
for (;;) {
  let body;
  try {
    const res = await fetch(`${base}/api/cron/image-index${enqueueAll ? "?enqueue_all=1" : ""}`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` }
    });
    body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) throw new Error(body.reason || `HTTP ${res.status}`);
    failures = 0;
    if (enqueueAll) console.log(`queued ${body.enqueued} products`);
    enqueueAll = false;
    console.log(
      `${new Date().toISOString()} synced=${body.queued_synced} +rows=${body.rows_added} -rows=${body.rows_removed} embedded=${body.embedded} reused=${body.reused} failed=${body.failed} | queue=${body.remaining_queue} pending=${body.remaining_pending} retrying_later=${body.retrying}`
    );
  } catch (e) {
    failures++;
    console.error(`${new Date().toISOString()} run failed: ${e.message} (attempt ${failures})`);
    if (failures >= 5) process.exit(1); // bounded retries
    await sleep(Math.min(60_000, 2 ** failures * 2000));
    continue;
  }
  const done = body.remaining_queue === 0 && body.remaining_pending === 0;
  if (done && !watch) break;
  if (done) await sleep(watch * 1000);
}
console.log("Index is up to date.");
