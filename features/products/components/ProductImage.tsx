"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ImageOff } from "lucide-react";

// A GET against a key we just PUT to R2 can occasionally miss once right
// after upload (edge propagation) even though the object is durably
// written — retry a couple of times before giving up, so a seller who just
// added a photo doesn't see a permanently broken tile.
const RETRY_DELAYS_MS = [600, 1200];

// next/image wrapper with a graceful fallback + short retry. Product image
// URLs can also genuinely 404 (e.g. seed assets not yet uploaded to R2) —
// after retries are exhausted, fall back to a neutral placeholder tile
// instead of a broken image.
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
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (retryTimer.current) clearTimeout(retryTimer.current); }, []);

  function handleError() {
    const delay = RETRY_DELAYS_MS[attempt];
    if (delay === undefined) {
      setFailed(true);
      return;
    }
    retryTimer.current = setTimeout(() => setAttempt(a => a + 1), delay);
  }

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

  // Cache-bust each retry and force a remount (key) so the browser issues a
  // fresh GET instead of replaying a cached failure against the same URL.
  const retrySrc = attempt === 0 ? src : `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}`;

  if (fill) {
    return (
      <Image
        key={attempt}
        src={retrySrc}
        alt={alt}
        fill
        sizes={sizes ?? "(max-width: 768px) 50vw, 25vw"}
        className={className}
        onError={handleError}
      />
    );
  }

  return (
    <Image
      key={attempt}
      src={retrySrc}
      alt={alt}
      width={width}
      height={height}
      className={className}
      onError={handleError}
    />
  );
}
