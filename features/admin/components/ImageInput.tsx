"use client";
import { useState } from "react";
import { ImagePlus } from "lucide-react";

export type ImageInputBanner = {
  id: string;
  image_url: string;
  title: string | null;
  placement: string;
};

export function ImageInput({
  value,
  onChange,
  banners,
  placeholder = "https://… (paste a URL or pick from library)"
}: {
  value: string;
  onChange: (next: string) => void;
  banners: ImageInputBanner[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <input
          type="url"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1 h-9 px-3 border border-ink-200 rounded text-sm"
        />
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          className="h-9 px-3 rounded border border-ink-200 text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-ink-100"
        >
          <ImagePlus size={14} strokeWidth={1.75} />
          Browse
        </button>
      </div>

      {value && (
        <div className="mt-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={value}
            alt=""
            className="h-12 w-auto rounded border border-ink-200 bg-ink-100"
          />
        </div>
      )}

      {open && (
        <div className="absolute z-20 mt-2 w-[360px] max-h-80 overflow-y-auto bg-white border border-ink-200 rounded-lg shadow-lg p-3">
          {banners.length === 0 ? (
            <p className="text-[12px] text-ink-500 py-4 text-center">
              No banners yet. Upload one in the CMS &gt; Banner library, or paste a URL directly.
            </p>
          ) : (
            <ul className="grid grid-cols-3 gap-2">
              {banners.map(b => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(b.image_url);
                      setOpen(false);
                    }}
                    className="block w-full aspect-[4/3] rounded border border-ink-200 overflow-hidden hover:ring-2 hover:ring-orange-500"
                    title={b.title ?? b.image_url}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={b.image_url} alt={b.title ?? ""} className="object-cover w-full h-full" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 text-right">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[12px] font-semibold text-ink-500 hover:text-ink-700"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
