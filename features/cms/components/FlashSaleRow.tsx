import Link from "next/link";
import { ChevronRight, Zap } from "lucide-react";
import { ProductCard } from "@/features/products/components/ProductCard";
import { listProductsByTag } from "@/features/products/queries";
import { CountdownTimer } from "./CountdownTimer";
import { ProductScroller } from "./ProductScroller";
import type { FlashSalePayload } from "../types";

export async function FlashSaleRow({ p }: { p: FlashSalePayload }) {
  const products = await listProductsByTag("flash-sale", 12);
  if (products.length === 0) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-6 mt-12">
      <div className="bg-gradient-to-r from-orange-500 to-orange-600 rounded-xl p-5 md:p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-white/15 flex items-center justify-center text-white">
              <Zap size={20} strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-white/85">
                {p.eyebrow ?? "FLASH SALE"}
              </div>
              <h2 className="font-display font-extrabold text-2xl text-white tracking-tight">{p.title}</h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {p.end_date && (
              <CountdownTimer endDate={p.end_date} label={p.countdown_label} doneLabel={p.countdown_done_label} />
            )}
            {p.view_all_href && (
              <Link
                href={p.view_all_href}
                className="text-[13px] font-bold text-white inline-flex items-center gap-1 hover:text-white/80"
              >
                View all
                <ChevronRight size={14} strokeWidth={1.75} />
              </Link>
            )}
          </div>
        </div>
        <ProductScroller>
          {products.map(pr => (
            <div key={pr.id} className="snap-start shrink-0 w-[158px] sm:w-[180px] md:w-[200px]">
              <ProductCard p={pr} />
            </div>
          ))}
        </ProductScroller>
      </div>
    </section>
  );
}
