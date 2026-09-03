"use client";
import { useState } from "react";
import { LayoutGrid, FilePlus2 } from "lucide-react";
import type { CatalogTemplate } from "../types";
import type { MainCategory } from "@/features/categories/taxonomy";
import type { CategoryOption } from "@/features/categories/select-tree";
import { ProductForm } from "./ProductForm";
import { TemplatePicker } from "./TemplatePicker";

type Step = "choose" | "pick" | "form";
type RefOption = { slug: string; name: string };

export function NewProductFlow({ brands, categories, taxonomy }: { brands: RefOption[]; categories: CategoryOption[]; taxonomy: MainCategory[] }) {
  const [step, setStep] = useState<Step>("choose");
  const [template, setTemplate] = useState<CatalogTemplate | undefined>(undefined);

  if (step === "form") {
    return <ProductForm template={template} brands={brands} categories={categories} taxonomy={taxonomy} />;
  }

  if (step === "pick") {
    return (
      <TemplatePicker
        onBack={() => setStep("choose")}
        onPick={t => {
          setTemplate(t);
          setStep("form");
        }}
      />
    );
  }

  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <button
        type="button"
        onClick={() => setStep("pick")}
        className="bg-white border border-ink-200 rounded-xl p-6 text-left hover:border-orange-500 transition-colors"
      >
        <LayoutGrid size={22} className="text-orange-500" strokeWidth={1.75} />
        <div className="font-display font-extrabold text-lg mt-3">Pick from catalog</div>
        <p className="text-sm text-ink-600 mt-1">
          Start from an existing product. Name, HSN, images and specs are filled in — you just add price and stock.
        </p>
      </button>
      <button
        type="button"
        onClick={() => {
          setTemplate(undefined);
          setStep("form");
        }}
        className="bg-white border border-ink-200 rounded-xl p-6 text-left hover:border-orange-500 transition-colors"
      >
        <FilePlus2 size={22} className="text-orange-500" strokeWidth={1.75} />
        <div className="font-display font-extrabold text-lg mt-3">Create from scratch</div>
        <p className="text-sm text-ink-600 mt-1">
          Build a brand-new product yourself. It goes to admin for review before going live.
        </p>
      </button>
    </div>
  );
}
