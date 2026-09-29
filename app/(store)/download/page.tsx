import type { Metadata } from "next";
import { Download, ShieldCheck, Smartphone, Truck, Bell, Wallet } from "lucide-react";
import { ANDROID_APP } from "@/lib/app-download";

// Static (no cookies), like every storefront page.

export const metadata: Metadata = {
  title: "Download the Tweekart app for Android",
  description: "Get the Tweekart Android app: track every parcel, pay by UPI or cash on delivery, and get order updates."
};

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;

export default function DownloadPage() {
  const a = ANDROID_APP;
  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <section className="bg-navy-800 text-white rounded-2xl p-6 md:p-8">
        <div className="flex items-center gap-2 text-orange-500 text-[12px] font-bold uppercase tracking-wider">
          <Smartphone size={16} strokeWidth={2} /> Android app
        </div>
        <h1 className="font-display font-extrabold text-3xl md:text-4xl tracking-tight mt-2">Tweekart on your phone</h1>
        <p className="text-white/80 mt-2 max-w-xl">
          Track every parcel day by day, pay by UPI or cash on delivery, and get a notification when your order ships.
        </p>

        <div className="flex flex-wrap gap-3 mt-6">
          {a.onPlayStore && (
            <a
              href={a.playStoreUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 h-12 px-5 rounded-md bg-white text-navy-800 font-bold hover:bg-ink-100"
            >
              Get it on Google Play
            </a>
          )}
          <a
            href="/download/android"
            className="inline-flex items-center gap-2 h-12 px-5 rounded-md bg-orange-500 text-white font-bold shadow-orange hover:bg-orange-600"
          >
            <Download size={18} strokeWidth={2} /> Download the app (APK)
          </a>
        </div>
        <p className="text-[12px] text-white/60 mt-3">
          Version {a.version} · {mb(a.sizeBytes)} · Needs {a.minAndroid} or newer
        </p>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6">
        {[
          { Icon: Truck, title: "Track every parcel", body: "Ordered, shipped, out for delivery — with the date for each step." },
          { Icon: Wallet, title: "Pay your way", body: "UPI, cards, net banking, or cash on delivery." },
          { Icon: Bell, title: "Order updates", body: "A notification when it ships and when it is out for delivery." }
        ].map(({ Icon, title, body }) => (
          <div key={title} className="bg-white border border-ink-200 rounded-xl p-4">
            <Icon size={20} strokeWidth={1.75} className="text-orange-600" />
            <div className="font-semibold text-ink-900 mt-2">{title}</div>
            <p className="text-[13px] text-ink-600 mt-1">{body}</p>
          </div>
        ))}
      </section>

      <section className="bg-white border border-ink-200 rounded-xl p-5 mt-6 text-sm text-ink-700 leading-relaxed">
        <h2 className="font-display font-extrabold text-lg text-ink-900">How to install the APK</h2>
        <ol className="list-decimal pl-5 mt-2 space-y-1.5">
          <li>
            Tap <b>Download the app (APK)</b>. If Chrome says the file might be harmful, tap <b>Download anyway</b> — Chrome
            says this about every app that does not come from the Play Store.
          </li>
          <li>Open the downloaded file (from the notification, or Files → Downloads).</li>
          <li>
            If Android asks, allow <b>Install unknown apps</b> for Chrome (or your Files app), then go back.
          </li>
          <li>
            Tap <b>Install</b>. Google Play Protect may scan the app first — wait for the scan to finish, then tap{" "}
            <b>Install</b> again if asked.
          </li>
          <li>Open Tweekart and sign in with the same account you use on this website.</li>
        </ol>
        <p className="mt-3 text-ink-600">
          Only download Tweekart from <b>tweekart.com</b>{a.onPlayStore ? " or Google Play" : ""}. Copies from anywhere else
          may not be genuine.
        </p>
      </section>

      <section className="bg-ink-50 border border-ink-200 rounded-xl p-4 mt-4 text-[12px] text-ink-600">
        <div className="flex items-center gap-1.5 font-semibold text-ink-800">
          <ShieldCheck size={14} strokeWidth={2} className="text-success-600" /> Check your download
        </div>
        <p className="mt-1">
          Package <span className="font-mono">{a.packageName}</span> · version {a.version} ({a.versionCode})
        </p>
        <p className="mt-1 break-all">
          SHA-256 <span className="font-mono">{a.sha256}</span>
        </p>
      </section>
    </div>
  );
}
