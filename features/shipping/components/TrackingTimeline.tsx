import { ExternalLink, MapPin } from "lucide-react";
import type { ParcelTracking, TimelineEvent } from "@/features/shipping/tracking";

/**
 * A parcel's courier tracking: who has it, where it has been, when it should
 * arrive. The same view for customer, seller and admin — they are looking at
 * the same parcel, so they should see the same story (features/shipping/tracking.ts).
 *
 * Server component: nothing here needs the browser. Long histories fold
 * behind a native <details>, which works without JavaScript.
 */

const VISIBLE = 4;

const DOT: Record<TimelineEvent["tone"], string> = {
  good: "bg-success-600",
  bad: "bg-danger-500",
  neutral: "bg-orange-500"
};

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit"
  });
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
}

export function TrackingTimeline({
  tracking,
  showEtd = true
}: {
  tracking: ParcelTracking;
  /** The expected-delivery line; pointless once delivered. */
  showEtd?: boolean;
}) {
  const { events } = tracking;
  const first = events.slice(0, VISIBLE);
  const rest = events.slice(VISIBLE);
  const delivered = events.some(e => e.tone === "good" && e.source === "ekart");

  return (
    <div className="text-[12px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="text-ink-600">
          {tracking.courier_name ?? "Ekart"}
          {tracking.tracking_id && (
            <>
              {" · "}
              <span className="font-mono text-ink-800">{tracking.tracking_id}</span>
            </>
          )}
        </div>
        {tracking.tracking_url && (
          <a
            href={tracking.tracking_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-bold text-orange-600 hover:text-orange-700"
          >
            Track on Ekart <ExternalLink size={12} strokeWidth={2} />
          </a>
        )}
      </div>
      {showEtd && !delivered && tracking.etd && (
        <div className="mt-1 font-semibold text-ink-800">Expected by {day(tracking.etd)}</div>
      )}

      {events.length === 0 ? (
        <p className="mt-2.5 text-ink-500 leading-snug">
          No updates from Ekart yet. The first one arrives when the courier scans the parcel.
        </p>
      ) : (
        <>
          <Steps events={first} />
          {rest.length > 0 && (
            <details className="mt-1 group">
              <summary className="cursor-pointer list-none font-semibold text-orange-600 hover:text-orange-700 pl-5">
                <span className="group-open:hidden">Show {rest.length} earlier update{rest.length === 1 ? "" : "s"}</span>
                <span className="hidden group-open:inline">Hide earlier updates</span>
              </summary>
              <Steps events={rest} continued />
            </details>
          )}
        </>
      )}
    </div>
  );
}

function Steps({ events, continued = false }: { events: TimelineEvent[]; continued?: boolean }) {
  return (
    <ol className={continued ? "mt-1" : "mt-3"}>
      {events.map((e, i) => (
        <li key={`${e.status}-${e.at}-${i}`} className="relative pl-5 pb-3 last:pb-0">
          {/* The line joining this step to the older one below it. */}
          {i < events.length - 1 && <span aria-hidden className="absolute left-[4px] top-3 bottom-0 w-px bg-ink-200" />}
          <span
            aria-hidden
            className={`absolute left-0 top-[5px] w-[9px] h-[9px] rounded-full ${DOT[e.tone]} ${
              i === 0 && !continued ? "ring-4 ring-orange-100" : ""
            }`}
          />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className={`font-semibold ${i === 0 && !continued ? "text-ink-900" : "text-ink-700"}`}>{e.label}</span>
            <span className="text-ink-500 tabular-nums">{when(e.at)}</span>
          </div>
          {e.description && e.description.toLowerCase() !== e.label.toLowerCase() && (
            <div className="text-ink-600 leading-snug">{e.description}</div>
          )}
          {e.location && (
            <div className="text-ink-500 inline-flex items-center gap-1">
              <MapPin size={11} strokeWidth={2} /> {e.location}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
