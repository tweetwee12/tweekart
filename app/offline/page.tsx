import { WifiOff } from "lucide-react";
import Link from "next/link";

// Served by the service worker (app/sw.ts) as the navigation fallback when a
// page request fails with no cached match and no network — e.g. opening the
// installed app with no connection. Deliberately static: no data fetching,
// so it always renders from the precache with nothing that can fail.
export const metadata = { title: "You're offline" };

export default function OfflinePage() {
  return (
    <main className="min-h-[70vh] flex items-center justify-center px-4">
      <div className="text-center max-w-sm">
        <div className="w-16 h-16 rounded-pill bg-ink-100 text-ink-500 flex items-center justify-center mx-auto mb-5">
          <WifiOff size={28} strokeWidth={1.75} />
        </div>
        <h1 className="font-display font-extrabold text-2xl tracking-tight">You&apos;re offline</h1>
        <p className="text-ink-600 text-sm mt-2.5 leading-relaxed">
          This page needs a connection to load. Pages you&apos;ve already visited may still work — check your
          connection and try again.
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center h-12 px-6 mt-6 rounded-md bg-orange-500 text-white font-semibold text-[15px] shadow-orange hover:bg-orange-600 transition-colors"
        >
          Back to home
        </Link>
      </div>
    </main>
  );
}
