"use client";
import { useState } from "react";
import Image from "next/image";
import { ImageOff } from "lucide-react";

// next/image wrapper with a graceful fallback. Product image URLs can 404
// (e.g. seed assets not yet uploaded to R2) — rather than render a broken
// image, fall back to a neutral placeholder tile.
export function ProductImage({
  src,
  alt,
  width,
  height,
  className
}: {
  src: string | null | undefined;
  alt: string;
  width: number;
  height: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className="bg-ink-100 rounded-md flex items-center justify-center text-ink-400"
        style={{ width, height }}
        aria-label={`${alt} — image unavailable`}
        role="img"
      >
        <ImageOff size={Math.min(width, height) * 0.3} strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
