import Link from "next/link";
import type { HeroSlide } from "../types";
import { Carousel } from "./Carousel";

// Server component — only Carousel itself (auto-rotation, touch state) needs
// "use client"; don't add it back here, it'd opt this whole subtree out of RSC.
export function HeroCarousel({ slides }: { slides: HeroSlide[] }) {
  // Phones only show slides that have a dedicated 2:1 mobile image — slides
  // without one are skipped entirely (rather than falling back to the wide
  // desktop banner). Desktop shows every slide. Two independent tracks so the
  // slide *counts* can differ per breakpoint; CSS picks which one is visible,
  // so there's no viewport JS / hydration mismatch.
  const mobileSlides = slides.filter(s => (s.mobile_image_url ?? "").trim());

  if (!slides.length) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-6">
      <div className="md:hidden">
        <Carousel count={mobileSlides.length} aspectClass="aspect-[2/1]">
          {mobileSlides.map((s, i) => (
            <Slide key={i} slide={s} i={i} src={s.mobile_image_url ?? s.image_url} />
          ))}
        </Carousel>
      </div>
      <div className="hidden md:block">
        <Carousel count={slides.length} aspectClass="aspect-[1280/360]">
          {slides.map((s, i) => (
            <Slide key={i} slide={s} i={i} src={s.image_url} />
          ))}
        </Carousel>
      </div>
    </section>
  );
}

function Slide({ slide, i, src }: { slide: HeroSlide; i: number; src: string }) {
  return (
    <Link
      href={slide.href}
      className="shrink-0 w-full h-full block relative"
      aria-label={slide.alt ?? `Banner ${i + 1}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={slide.alt ?? ""}
        className="w-full h-full object-cover"
        loading={i === 0 ? "eager" : "lazy"}
      />
    </Link>
  );
}
