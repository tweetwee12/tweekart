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
  className,
  fill,
  sizes
}: {
  src: string | null | undefined;
  alt: string;
  width: number;
  height: number;
  className?: string;
  // `fill` mode: the image is absolutely positioned to fill its (positioned)
  // parent, so a portrait/landscape source can't stretch the parent's box.
  // Required for fixed-aspect tiles like the product grid.
  fill?: boolean;
  sizes?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`bg-ink-100 flex items-center justify-center text-ink-400 ${fill ? "absolute inset-0" : "w-full h-full rounded-md"}`}
        style={fill ? undefined : { maxWidth: width, maxHeight: height, aspectRatio: `${width} / ${height}` }}
        aria-label={`${alt} — image unavailable`}
        role="img"
      >
        <ImageOff size={40} strokeWidth={1.5} />
      </div>
    );
  }

  if (fill) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes ?? "(max-width: 768px) 50vw, 25vw"}
        className={className}
        onError={() => setFailed(true)}
      />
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
