"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, X, Plus, Video as VideoIcon } from "lucide-react";
import type { ProductDraft, ProductVariantDraft, SellerProduct, CatalogTemplate, VariationSource } from "../types";
import { validateProductDraft } from "../types";
import { VariantBuilder } from "./VariantBuilder";
import { SearchableSelect } from "./SearchableSelect";
import { imageUploadError } from "@/lib/upload-image-error";
import { rupees } from "@/lib/format";
import { ProductImage } from "@/features/products/components/ProductImage";
import { HsnCodeField } from "@/components/HsnCodeField";
import type { MainCategory } from "@/features/categories/taxonomy";
import { ELECTRONICS_PARENT_SLUG } from "@/features/categories/taxonomy";
import { buildCategoryGroups, parentGroupOf, type CategoryOption } from "@/features/categories/select-tree";
import {
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_VIDEOS,
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_VIDEO_BYTES
} from "@/lib/product-media";
import { MAX_VARIANT_GROUP_SIZE, MAX_VARIANT_LABEL_LENGTH } from "@/lib/variant-group";

type RefOption = { slug: string; name: string };

type Props = {
  // Variant-group fields are OPTIONAL rather than required: a surface that
  // passes them (the seller edit page) gets a field for renaming the swatch,
  // and the admin/agent edit pages, which don't fetch these two columns, keep
  // compiling and simply don't offer it.
  existing?: Omit<SellerProduct, "variant_group_id" | "variant_label"> & {
    variant_group_id?: string | null;
    variant_label?: string | null;
    description: string;
    specs: Record<string, string>;
    b2b_moq: number | null;
    category_slug: string;
    brand_slug?: string | null;
    channel: "b2c" | "b2b";
    sku: string | null;
    hsn_code: string | null;
  };
  /** Brand options for the dropdown. */
  brands: RefOption[];
  /** Every row of the real `categories` table, with its parent (admin Category Management). */
  categories: CategoryOption[];
  /** CMS taxonomy — a grouping hint for the parent select, not the source of truth. */
  taxonomy: MainCategory[];
  /** Admin-only: allow creating a brand that doesn't exist yet. Off for seller/agent. */
  allowNewBrand?: boolean;
  /** Where to POST a brand-new draft. Defaults to seller route. */
  createUrl?: string;
  /** Where to PATCH an existing draft. Defaults to the seller route `/api/seller/products/:id`. */
  updateUrl?: string;
  /** Where to navigate after a successful save. Defaults to seller list. */
  redirectTo?: string;
  /**
   * Presign endpoint for image uploads. Each surface guards its own role, so
   * non-seller surfaces (admin, agent) MUST override this — the seller route
   * (requireSeller) 403s an admin/agent. Defaults to the seller route.
   */
  uploadUrl?: string;
  /** Override the primary button label for a non-seller surface (e.g. admin). */
  submitLabel?: string;
  /** Helper sentence shown beneath the form. */
  helperText?: string;
  /** Pre-fill descriptive fields for a brand-new listing from a catalog product. Ignored when `existing` is set. */
  template?: CatalogTemplate;
  /**
   * Add-variation mode (migration 051): the new listing is a copy of this
   * one in another colour, and joins its group on save. Pre-fills more than
   * `template` does — price and MOQ too, since the seller already set those
   * on a listing they own. Ignored when `existing` is set; a listing never
   * changes family through the edit form.
   */
  variationOf?: VariationSource;
  /** When provided, renders admin-only override toggles and sends them with PATCH. */
  adminFlags?: { cod_available: boolean; visible: boolean };
};

export function ProductForm({ existing, template, variationOf, createUrl, updateUrl, redirectTo, uploadUrl, submitLabel, helperText, adminFlags, brands, categories, taxonomy, allowNewBrand }: Props) {
  const router = useRouter();
  const isResubmit = !!existing;
  // Add-variation mode. Only ever active for a brand-new listing.
  const variation = isResubmit ? undefined : variationOf;
  const targetCreateUrl = createUrl ?? "/api/seller/products";
  const targetUpdateUrl = updateUrl ?? (existing ? `/api/seller/products/${existing.id}` : "");
  const targetRedirect = redirectTo ?? "/seller/products";
  const targetUploadUrl = uploadUrl ?? "/api/seller/products/upload-url";
  const rejectedReason = existing?.rejection_reason ?? null;
  const [flags, setFlags] = useState({
    cod_available: adminFlags?.cod_available ?? true,
    visible: adminFlags?.visible ?? true
  });
  // Brand is chosen from a dropdown of existing brands. On admin surfaces only,
  // "__new__" reveals a text input to name a brand created on save.
  const NEW_BRAND = "__new__";
  const [brandChoice, setBrandChoice] = useState(existing?.brand_slug ?? variation?.brand_slug ?? "");
  const [newBrandName, setNewBrandName] = useState("");

  const [draft, setDraft] = useState({
    name: existing?.name ?? variation?.name ?? template?.name ?? "",
    description: existing?.description ?? variation?.description ?? template?.description ?? "",
    category_slug: existing?.category_slug ?? variation?.category_slug ?? template?.category_slug ?? "",
    condition: (existing?.condition ?? variation?.condition ?? template?.condition ?? "new") as "new" | "refurbished",
    channel: (existing?.channel ?? variation?.channel ?? "b2c") as "b2c" | "b2b",
    base_price: existing?.mrp ?? variation?.base_price ?? 0,
    discount_price: existing?.price && existing.price < existing.mrp
      ? existing.price
      : (variation?.discount_price ?? ("" as number | "")),
    // Stock is never copied — it is the one field that is always wrong to
    // carry over, and a variation starts with none until the seller stocks it.
    stock: existing?.stock ?? 0,
    // Nor are photos: a different colour needs its own. Copying the original's
    // would leave the seller deleting five images before uploading theirs, and
    // a red listing showing grey photos if they forgot.
    images: existing?.images ?? (variation ? [] : template?.images ?? []),
    videos: existing?.videos ?? [],
    specs: existing?.specs ?? variation?.specs ?? template?.specs ?? {},
    b2b_moq: existing?.b2b_moq ?? variation?.b2b_moq ?? ("" as number | ""),
    sku: existing?.sku ?? "",
    hsn_code: existing?.hsn_code ?? variation?.hsn_code ?? template?.hsn_code ?? ""
  });
  // Swatch labels (migration 051). `variantLabel` names the listing being
  // created. `sourceLabel` names the ORIGINAL, and is only collected on the
  // first variation — after that the original already has one.
  // Seeded from the listing when editing one that is already in a family, so
  // a mistyped swatch name can be corrected — before this it was write-once
  // and only fixable in the database.
  const [variantLabel, setVariantLabel] = useState(existing?.variant_label ?? "");
  const needsSourceLabel = !!variation && !variation.variant_label;
  const [sourceLabel, setSourceLabel] = useState("");
  const isGroupMember = !!existing?.variant_group_id;
  // Variants (migration 046) — only offered when the selected category has
  // admin-configured attributes. Existing variant data isn't pre-loaded on
  // resubmit yet; a seller resubmitting a variant listing rebuilds them here.
  const [variants, setVariants] = useState<ProductVariantDraft[]>([]);
  const [categoryAttributes, setCategoryAttributes] = useState<Array<{ name: string; values: string[] }>>([]);
  const hasVariants = categoryAttributes.length > 0 && variants.length > 0;
  const derivedStock = hasVariants ? variants.reduce((s, v) => s + (Number(v.stock) || 0), 0) : draft.stock;
  const [specRows, setSpecRows] = useState<Array<{ k: string; v: string }>>(() => {
    const seedSpecs = existing?.specs ?? variation?.specs ?? template?.specs;
    return seedSpecs && Object.keys(seedSpecs).length > 0
      ? Object.entries(seedSpecs).map(([k, v]) => ({ k, v }))
      : [{ k: "", v: "" }];
  });

  // Parent/sub options come from the real `categories` table (what admin
  // Category Management writes and products.category_id points at); the CMS
  // taxonomy only groups the top-level rows whose slugs it recognises. Every
  // category row is reachable — see features/categories/select-tree.ts.
  const categoryGroups = useMemo(() => buildCategoryGroups(categories, taxonomy), [categories, taxonomy]);
  const [parentSlug, setParentSlug] = useState<string>(() =>
    parentGroupOf(categoryGroups, existing?.category_slug ?? variation?.category_slug ?? template?.category_slug ?? "")
  );
  const isElectronics = parentSlug === ELECTRONICS_PARENT_SLUG;
  const subCategoryOptions = useMemo(
    () => categoryGroups.find(g => g.slug === parentSlug)?.subs ?? [],
    [categoryGroups, parentSlug]
  );

  function handleParentChange(next: string) {
    setParentSlug(next);
    set("category_slug", "");
    if (next !== ELECTRONICS_PARENT_SLUG) set("condition", "new");
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);

  // Only the errors still standing, named for a human. Recomputed on every
  // keystroke so the summary shrinks as the seller fixes things.
  const errorSummary = Object.entries(errors)
    .filter(([, message]) => !!message)
    .map(([key, message]) => ({ key, label: FIELD_LABELS[key] ?? key, message }));

  function set<K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: "" }));
  }

  // Which variant attributes (Color, Size, ...) the selected category
  // offers, if any — drives whether the variant builder shows at all.
  useEffect(() => {
    const slug = draft.category_slug;
    if (!slug) {
      setCategoryAttributes([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/categories/${encodeURIComponent(slug)}/attributes`)
      .then(r => r.json())
      .then(res => {
        if (!cancelled) setCategoryAttributes(res.ok ? res.attributes : []);
      })
      .catch(() => {
        if (!cancelled) setCategoryAttributes([]);
      });
    return () => { cancelled = true; };
  }, [draft.category_slug]);

  // Dropping to a category with no configured attributes clears any
  // in-progress variants rather than silently keeping orphaned data.
  useEffect(() => {
    if (categoryAttributes.length === 0 && variants.length > 0) setVariants([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryAttributes]);

  async function uploadImage(file: File) {
    if (draft.images.length >= MAX_PRODUCT_IMAGES) return;
    if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
      setServerError(imageUploadError(400, "too_large", "image"));
      return;
    }
    setUploadingImage(true);
    setServerError(null);
    try {
      const r1 = await fetch(targetUploadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size })
      });
      const sig = await r1.json().catch(() => ({}));
      if (!sig.ok) {
        setServerError(imageUploadError(r1.status, sig.reason, "image"));
        return;
      }
      // Direct PUT to R2 — fetch only rejects on network errors, so check the
      // response too or a failed upload would silently persist a broken URL.
      const put = await fetch(sig.upload_url, { method: "PUT", headers: { "Content-Type": sig.content_type }, body: file });
      if (!put.ok) {
        setServerError("Upload failed. Please try again.");
        return;
      }
      set("images", [...draft.images, sig.public_url]);
    } catch (e) {
      setServerError("Couldn't upload image. Check your connection and try again.");
      console.error(e);
    } finally {
      setUploadingImage(false);
    }
  }

  async function uploadVideo(file: File) {
    if (draft.videos.length >= MAX_PRODUCT_VIDEOS) return;
    if (file.size > MAX_PRODUCT_VIDEO_BYTES) {
      setServerError(imageUploadError(400, "too_large", "video"));
      return;
    }
    setUploadingVideo(true);
    setServerError(null);
    try {
      const r1 = await fetch(targetUploadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size })
      });
      const sig = await r1.json().catch(() => ({}));
      if (!sig.ok) {
        setServerError(imageUploadError(r1.status, sig.reason, "video"));
        return;
      }
      const put = await fetch(sig.upload_url, { method: "PUT", headers: { "Content-Type": sig.content_type }, body: file });
      if (!put.ok) {
        setServerError("Upload failed. Please try again.");
        return;
      }
      set("videos", [...draft.videos, sig.public_url]);
    } catch (e) {
      setServerError("Couldn't upload video. Check your connection and try again.");
      console.error(e);
    } finally {
      setUploadingVideo(false);
    }
  }

  function removeImage(idx: number) {
    set("images", draft.images.filter((_, i) => i !== idx));
  }

  function removeVideo(idx: number) {
    set("videos", draft.videos.filter((_, i) => i !== idx));
  }

  function syncSpecs() {
    const specs: Record<string, string> = {};
    for (const r of specRows) {
      const k = r.k.trim();
      const v = r.v.trim();
      if (k && v) specs[k] = v;
    }
    set("specs", specs);
    return specs;
  }

  async function submit() {
    setServerError(null);
    const specs = syncSpecs();
    const isNewBrand = allowNewBrand && brandChoice === NEW_BRAND;
    const brand_slug = isNewBrand ? slugify(newBrandName) : (brandChoice || null);
    if (isNewBrand && !brand_slug) {
      setErrors(e => ({ ...e, brand_slug: "Enter a brand name." }));
      return;
    }
    // With variants, stock is a derived total (sum of every variant's
    // stock). Images stay the union of whatever's uploaded in the general
    // Images section below PLUS every variant's own photos — variants add
    // to the gallery, they don't replace it.
    const derivedImages = hasVariants ? Array.from(new Set([...draft.images, ...variants.flatMap(v => v.images)])) : draft.images;

    const payload: Partial<ProductDraft> = {
      name: draft.name,
      description: draft.description,
      category_slug: draft.category_slug,
      brand_slug,
      brand_name: isNewBrand ? newBrandName.trim() : null,
      condition: draft.condition,
      channel: draft.channel,
      base_price: Number(draft.base_price),
      discount_price: draft.discount_price === "" ? null : Number(draft.discount_price),
      stock: derivedStock,
      images: derivedImages,
      videos: draft.videos,
      specs,
      b2b_moq: draft.channel === "b2b" && draft.b2b_moq !== "" ? Number(draft.b2b_moq) : null,
      sku: draft.sku.trim() || null,
      hsn_code: draft.hsn_code.trim() || null,
      variants: hasVariants ? variants : null,
      variant_of: variation?.id ?? null,
      // Sent when creating a variation OR when editing a listing already in a
      // family. Left null otherwise so a standalone product never acquires a
      // label, and so resubmitSellerProduct's guard keeps the column untouched.
      variant_label: variation || isGroupMember ? variantLabel.trim() || null : null,
      source_variant_label: needsSourceLabel ? sourceLabel.trim() || null : null
    };
    const v = validateProductDraft(payload);
    if (!v.ok) {
      setErrors(v.errors);
      focusFirstError(v.errors);
      return;
    }

    // Whether the original still needs naming depends on the SOURCE listing,
    // which validateProductDraft never sees — it only gets the draft. So the
    // requirement is enforced here, where `needsSourceLabel` is known. Skip
    // it and the group is created with an unlabelled original whose swatch
    // falls back to the product name, which is identical across the family.
    if (needsSourceLabel && !sourceLabel.trim()) {
      const err = { source_variant_label: "Required — name the colour of the original too" };
      setErrors(e => ({ ...e, ...err }));
      focusFirstError(err);
      return;
    }
    setPending(true);
    const url = isResubmit ? targetUpdateUrl : targetCreateUrl;
    const method = isResubmit ? "PATCH" : "POST";
    const body = adminFlags ? { ...v.value, cod_available: flags.cod_available, visible: flags.visible } : v.value;
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      if (data.errors) {
        setErrors(data.errors);
        focusFirstError(data.errors);
      } else if (data.reason === "variant_group_full") {
        setServerError(
          `This group is full — ${MAX_VARIANT_GROUP_SIZE} listings including the original. Remove one before adding another.`
        );
      } else if (data.reason === "variation_source_not_found") {
        setServerError("Couldn't find the product this variation is based on. Start again from your products list.");
      } else setServerError("Couldn't save the listing.");
      return;
    }
    router.push(targetRedirect);
    router.refresh();
  }

  return (
    <form className="bg-white border border-ink-200 rounded-xl p-6 space-y-5" onSubmit={e => e.preventDefault()}>
      {isResubmit && rejectedReason && (
        <div className="bg-danger-50 border border-danger-100 text-danger-700 rounded-md p-3 text-sm">
          <b>Rejection reason:</b> {rejectedReason}
        </div>
      )}
      {!isResubmit && !variation && template && (
        <div className="bg-orange-50 border border-orange-100 text-orange-700 rounded-md p-3 text-sm">
          Pre-filled from catalog: <b>{template.name}</b>. Set your own price, stock, and SKU, then submit for review.
        </div>
      )}

      {variation && (
        <>
          <div className="bg-orange-50 border border-orange-100 text-orange-700 rounded-md p-3 text-sm">
            This becomes a <b>separate listing</b> with its own page and price, shown alongside{" "}
            <b>{variation.name}</b> as a similar product. Details are copied across — add this colour&apos;s own
            photos, price and stock. {variation.slots_left} of {MAX_VARIANT_GROUP_SIZE} slot
            {variation.slots_left === 1 ? "" : "s"} left in this group.
          </div>

          <Section title="This variation">
            <Field
              label="Variation name"
              error={errors.variant_label}
              span={needsSourceLabel ? 1 : 2}
              required
              name="variant_label"
            >
              <input
                value={variantLabel}
                onChange={e => {
                  setVariantLabel(e.target.value);
                  setErrors(er => ({ ...er, variant_label: "" }));
                }}
                maxLength={MAX_VARIANT_LABEL_LENGTH}
                placeholder="Red"
                className={input(!!errors.variant_label)}
              />
              <p className="text-[11px] text-ink-500 mt-1">
                The colour or finish, as buyers see it under the thumbnail.
              </p>
            </Field>

            {/* Only on the first variation: the original has no label yet, and
                an unlabelled swatch on the storefront is useless to a buyer. */}
            {needsSourceLabel && (
              <Field
                label="Name for the original"
                error={errors.source_variant_label}
                required
                name="source_variant_label"
              >
                <input
                  value={sourceLabel}
                  onChange={e => {
                    setSourceLabel(e.target.value);
                    setErrors(er => ({ ...er, source_variant_label: "" }));
                  }}
                  maxLength={MAX_VARIANT_LABEL_LENGTH}
                  placeholder="Grey"
                  className={input(!!errors.source_variant_label)}
                />
                <p className="text-[11px] text-ink-500 mt-1">
                  What colour is <b>{variation.name}</b>? Asked once, so both swatches are labelled.
                </p>
              </Field>
            )}
          </Section>
        </>
      )}

      {/* Editing a listing that already belongs to a colour family: let the
          seller correct the swatch name. Not offered for a standalone
          listing, which has no family to be a swatch in. */}
      {isGroupMember && (
        <Section
          title="This variation"
          hint="This listing is one colour in a group. The name below captions its thumbnail on every page in that group."
        >
          <Field
            label="Variation name"
            error={errors.variant_label}
            required
            name="variant_label"
            span={2}
            hint="The colour or finish, as buyers see it under the thumbnail."
          >
            <input
              value={variantLabel}
              onChange={e => {
                setVariantLabel(e.target.value);
                setErrors(er => ({ ...er, variant_label: "" }));
              }}
              maxLength={MAX_VARIANT_LABEL_LENGTH}
              placeholder="Red"
              className={input(!!errors.variant_label)}
            />
          </Field>
        </Section>
      )}

      <Section step={1} title="What are you selling?" hint="How buyers find and recognise your product.">
        <Field
          label="Product name"
          error={errors.name}
          span={2}
          required
          name="name"
          hint="What a buyer would search for. Include brand, model and key detail — e.g. “Cotton kurta, full sleeve, navy”."
        >
          <input value={draft.name} onChange={e => set("name", e.target.value)} className={input(!!errors.name)} maxLength={140} />
        </Field>
        <Field
          label="Description"
          error={errors.description}
          span={2}
          required
          name="description"
          hint="Material, size, what's in the box, care instructions. Plain sentences — buyers read this before they buy."
        >
          <textarea
            value={draft.description}
            onChange={e => set("description", e.target.value)}
            rows={4}
            className={`${input(!!errors.description)} h-auto py-2`}
            maxLength={4000}
          />
        </Field>
        <Field
          label="Parent category"
          error={errors.category_slug && !parentSlug ? "Required" : undefined}
          required
          name="category_slug"
        >
          <select value={parentSlug} onChange={e => handleParentChange(e.target.value)} className={input(!!errors.category_slug && !parentSlug)}>
            <option value="">Select a parent category…</option>
            {categoryGroups.map(g => (
              <option key={g.slug} value={g.slug}>{g.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Sub-category" error={parentSlug ? errors.category_slug : undefined} required>
          <select
            value={draft.category_slug}
            onChange={e => set("category_slug", e.target.value)}
            className={input(!!errors.category_slug && !!parentSlug)}
            disabled={!parentSlug || subCategoryOptions.length === 0}
          >
            <option value="">
              {!parentSlug ? "Choose a parent category first" : subCategoryOptions.length === 0 ? "No sub-categories yet" : "Select a sub-category…"}
            </option>
            {subCategoryOptions.map(c => (
              <option key={c.slug} value={c.slug}>{c.name}</option>
            ))}
          </select>
          {parentSlug && subCategoryOptions.length === 0 && (
            <p className="text-[11px] text-ink-500 mt-1">
              No sub-categories are set up under this parent yet. Ask an admin to add one in Category Management.
            </p>
          )}
        </Field>
        <Field
          label="Brand"
          error={errors.brand_slug}
          optional
          name="brand_slug"
          hint="Leave blank for unbranded or handmade goods."
        >
          <SearchableSelect
            options={brands.map(b => ({ value: b.slug, label: b.name }))}
            value={brandChoice}
            onChange={v => { setBrandChoice(v); setErrors(er => ({ ...er, brand_slug: "" })); }}
            placeholder="Search brands…"
            emptyLabel="No brand"
            hasError={!!errors.brand_slug}
            extraOption={allowNewBrand ? { value: NEW_BRAND, label: "+ Add new brand…" } : undefined}
          />
          {allowNewBrand && brandChoice === NEW_BRAND && (
            <input
              value={newBrandName}
              onChange={e => { setNewBrandName(e.target.value); setErrors(er => ({ ...er, brand_slug: "" })); }}
              placeholder="New brand name (e.g. ASUS)"
              className={`${input(!!errors.brand_slug)} mt-2`}
              maxLength={60}
              autoFocus
            />
          )}
        </Field>
        {isElectronics && (
          <Field
            label="Condition"
            error={errors.condition}
            required
            name="condition"
            hint="Refurbished means used and restored. Say so honestly — mismatches cause returns."
          >
            <select value={draft.condition} onChange={e => set("condition", e.target.value as "new" | "refurbished")} className={input(false)}>
              <option value="new">New</option>
              <option value="refurbished">Refurbished</option>
            </select>
          </Field>
        )}
      </Section>

      <Section
        step={2}
        title="Who are you selling to?"
        hint="This decides where the listing appears. You cannot change it later without admin help."
      >
        <Field label="Selling channel" error={errors.channel} span={2} required name="channel">
          <div className="flex gap-2">
            <label className={`flex-1 cursor-pointer rounded-md border px-4 py-2.5 text-sm font-semibold ${draft.channel === "b2c" ? "border-orange-500 bg-orange-50 text-orange-700" : "border-ink-200 text-ink-700"}`}>
              <input
                type="radio"
                name="channel"
                value="b2c"
                checked={draft.channel === "b2c"}
                onChange={() => set("channel", "b2c")}
                className="sr-only"
              />
              <span className="block">B2C — sell to shoppers</span>
              <span className="block text-[11px] font-medium text-ink-500 mt-0.5">
                People buying one or two. Shows on tweekart.com.
              </span>
            </label>
            <label className={`flex-1 cursor-pointer rounded-md border px-4 py-2.5 text-sm font-semibold ${draft.channel === "b2b" ? "border-orange-500 bg-orange-50 text-orange-700" : "border-ink-200 text-ink-700"}`}>
              <input
                type="radio"
                name="channel"
                value="b2b"
                checked={draft.channel === "b2b"}
                onChange={() => set("channel", "b2b")}
                className="sr-only"
              />
              <span className="block">B2B — sell to businesses</span>
              <span className="block text-[11px] font-medium text-ink-500 mt-0.5">
                Bulk buyers with a minimum order. Shows in the B2B portal only.
              </span>
            </label>
          </div>
          <p className="text-[11px] text-ink-500 mt-1.5">
            A listing appears in one place or the other, never both. Pick B2C if you are unsure.
          </p>
        </Field>
      </Section>

      {categoryAttributes.length > 0 && (
        <Section
          title="Options within this listing"
          hint="Sizes or colours a buyer picks on the same page, each with its own stock. To sell a colour as its own listing instead, save this one first and use Add variation."
        >
          <VariantBuilder
            attributes={categoryAttributes}
            variants={variants}
            onChange={setVariants}
            uploadUrl={targetUploadUrl}
            error={errors.variants}
          />
        </Section>
      )}

      <Section
        step={3}
        title="Price and stock"
        hint="Prices include GST — the amount you enter is what the buyer pays, not a pre-tax figure."
      >
        <Field
          label="MRP (₹)"
          error={errors.base_price}
          required
          name="base_price"
          hint="The full price. Shown struck through when you also set a selling price below."
        >
          <input
            type="number"
            min={1}
            value={draft.base_price || ""}
            onChange={e => set("base_price", Number(e.target.value) || 0)}
            className={input(!!errors.base_price)}
          />
        </Field>
        <Field
          label="Selling price (₹)"
          error={errors.discount_price}
          optional
          name="discount_price"
          hint="What the buyer actually pays. Leave blank to sell at MRP with no discount."
        >
          <input
            type="number"
            min={1}
            value={draft.discount_price === "" ? "" : draft.discount_price}
            onChange={e => set("discount_price", e.target.value === "" ? "" : Number(e.target.value))}
            className={input(!!errors.discount_price)}
          />
        </Field>

        <PricePreview base={Number(draft.base_price) || 0} selling={draft.discount_price === "" ? null : Number(draft.discount_price)} />

        <Field
          label={hasVariants ? "Stock quantity (sum of variants)" : "Stock quantity"}
          error={errors.stock}
          required
          name="stock"
          hint={hasVariants ? "Added up from your variants below — edit it there." : "How many you have ready to ship right now."}
        >
          {hasVariants ? (
            <div className={`${input(false)} flex items-center bg-ink-100 text-ink-700 font-semibold`}>{derivedStock}</div>
          ) : (
            <input
              type="number"
              min={0}
              value={draft.stock}
              onChange={e => set("stock", Math.max(0, Number(e.target.value) || 0))}
              className={input(!!errors.stock)}
            />
          )}
        </Field>
        {draft.channel === "b2b" && (
          <Field
            label="Minimum order quantity"
            error={errors.b2b_moq}
            required
            name="b2b_moq"
            hint="The fewest units a business may buy in one order. Often called MOQ."
          >
            <input
              type="number"
              min={1}
              value={draft.b2b_moq === "" ? "" : draft.b2b_moq}
              onChange={e => set("b2b_moq", e.target.value === "" ? "" : Number(e.target.value))}
              className={input(!!errors.b2b_moq)}
            />
          </Field>
        )}
      </Section>

      <Section
        step={4}
        title="Photos"
        hint="The first photo is the one buyers see in search results. Use daylight, a plain background, and show the product filling the frame."
      >
        <div className="col-span-2" data-field="images">
          <p className="text-[11px] text-ink-500 mb-1">
            {draft.images.length}/{MAX_PRODUCT_IMAGES} photos · JPG, PNG, or WEBP, up to 2 MB each
            {draft.images.length === 0 && <span className="text-danger-700 font-bold"> · at least one required</span>}
          </p>
          <div className="grid grid-cols-4 md:grid-cols-6 gap-3">
            {draft.images.map((url, i) => (
              <div key={url} className="relative aspect-square bg-[var(--bg-page)] rounded-md border border-ink-200 overflow-hidden">
                <ProductImage src={url} alt={`Image ${i + 1}`} width={200} height={200} fill className="object-contain p-2" />
                <button
                  type="button"
                  onClick={() => removeImage(i)}
                  className="absolute top-1 right-1 w-6 h-6 rounded-pill bg-white border border-ink-200 flex items-center justify-center text-ink-600 hover:text-danger-700"
                  aria-label="Remove image"
                >
                  <X size={12} strokeWidth={2} />
                </button>
              </div>
            ))}
            {draft.images.length < MAX_PRODUCT_IMAGES && (
              <label className="aspect-square border border-dashed border-ink-300 rounded-md flex items-center justify-center cursor-pointer hover:border-orange-500 text-ink-500 hover:text-orange-600">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) void uploadImage(f);
                    e.currentTarget.value = "";
                  }}
                />
                <div className="text-center">
                  <Upload size={20} strokeWidth={1.75} className="mx-auto" />
                  <div className="text-[11px] font-bold mt-1">{uploadingImage ? "Uploading…" : "Add image"}</div>
                </div>
              </label>
            )}
          </div>
          {errors.images && <p className="text-danger-700 text-xs mt-2 font-semibold">{errors.images}</p>}
        </div>
      </Section>

      <Section
        step={5}
        title="Video"
        hint="Optional. A short clip of the product in use answers questions that photos cannot, and cuts returns."
      >
        <div className="col-span-2">
          <p className="text-[11px] text-ink-500 -mt-2 mb-1">
            {draft.videos.length}/{MAX_PRODUCT_VIDEOS} videos · MP4, WEBM, or MOV, up to 5 MB each
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {draft.videos.map((url, i) => (
              <div key={url} className="relative aspect-square bg-[var(--bg-page)] rounded-md border border-ink-200 overflow-hidden">
                <video src={url} controls className="w-full h-full object-contain" />
                <button
                  type="button"
                  onClick={() => removeVideo(i)}
                  className="absolute top-1 right-1 w-6 h-6 rounded-pill bg-white border border-ink-200 flex items-center justify-center text-ink-600 hover:text-danger-700"
                  aria-label="Remove video"
                >
                  <X size={12} strokeWidth={2} />
                </button>
              </div>
            ))}
            {draft.videos.length < MAX_PRODUCT_VIDEOS && (
              <label className="aspect-square border border-dashed border-ink-300 rounded-md flex items-center justify-center cursor-pointer hover:border-orange-500 text-ink-500 hover:text-orange-600">
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) void uploadVideo(f);
                    e.currentTarget.value = "";
                  }}
                />
                <div className="text-center">
                  <VideoIcon size={20} strokeWidth={1.75} className="mx-auto" />
                  <div className="text-[11px] font-bold mt-1">{uploadingVideo ? "Uploading…" : "Add video"}</div>
                </div>
              </label>
            )}
          </div>
          {errors.videos && <p className="text-danger-700 text-xs mt-2 font-semibold">{errors.videos}</p>}
        </div>
      </Section>

      <Section
        step={6}
        title="Specifications"
        hint="Optional. The table of facts on the product page — size, material, warranty, colour. One fact per row."
      >
        <div className="col-span-2 space-y-2">
          {specRows.map((row, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={row.k}
                onChange={e => setSpecRows(rs => rs.map((r, idx) => (idx === i ? { ...r, k: e.target.value } : r)))}
                placeholder="Spec name (e.g. RAM)"
                className={`flex-1 ${input(false)}`}
              />
              <input
                value={row.v}
                onChange={e => setSpecRows(rs => rs.map((r, idx) => (idx === i ? { ...r, v: e.target.value } : r)))}
                placeholder="Value (e.g. 16 GB DDR4)"
                className={`flex-[2] ${input(false)}`}
              />
              <button
                type="button"
                onClick={() => setSpecRows(rs => rs.filter((_, idx) => idx !== i))}
                className="w-10 h-10 text-ink-500 hover:text-danger-700"
                aria-label="Remove row"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setSpecRows(rs => [...rs, { k: "", v: "" }])}
            className="text-sm font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700"
          >
            <Plus size={14} strokeWidth={1.75} /> Add row
          </button>
        </div>
      </Section>

      <Section
        step={7}
        title="Tax and stock codes"
        hint="Buyers never see these. HSN goes on the GST invoice, so it is required by law."
      >
        <Field
          label="HSN code"
          error={errors.hsn_code}
          required
          name="hsn_code"
          hint="The 4–8 digit GST code for this kind of goods. Search by product name if you don't know it."
        >
          <HsnCodeField value={draft.hsn_code} onChange={v => set("hsn_code", v)} hasError={!!errors.hsn_code} />
        </Field>
        <Field
          label="SKU"
          error={errors.sku}
          optional
          name="sku"
          hint="Your own stock code, if you use one. For your records only."
        >
          <input
            value={draft.sku}
            onChange={e => set("sku", e.target.value)}
            placeholder="e.g. LAP-DELL-XPS13-16GB"
            className={input(!!errors.sku)}
            maxLength={64}
          />
        </Field>
      </Section>

      {adminFlags && (
        <Section title="Admin overrides">
          <div className="col-span-2 flex flex-col gap-3">
            <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-ink-700 cursor-pointer">
              <input
                type="checkbox"
                checked={flags.cod_available}
                onChange={e => setFlags(f => ({ ...f, cod_available: e.target.checked }))}
                className="w-4 h-4 accent-[var(--tk-orange-500)]"
              />
              Cash on delivery available
            </label>
            <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-ink-700 cursor-pointer">
              <input
                type="checkbox"
                checked={flags.visible}
                onChange={e => setFlags(f => ({ ...f, visible: e.target.checked }))}
                className="w-4 h-4 accent-[var(--tk-orange-500)]"
              />
              Visible to buyers
            </label>
          </div>
        </Section>
      )}

      {serverError && <p className="text-danger-700 text-sm font-semibold">{serverError}</p>}

      {/* Named list of what still needs fixing. Without it, submitting a long
          form with one bad field far above the fold looks like the button is
          broken — focusFirstError scrolls there, this says why. */}
      {errorSummary.length > 0 && (
        <div className="bg-danger-50 border border-danger-100 rounded-md p-3" role="alert">
          <p className="text-sm font-bold text-danger-700">
            {errorSummary.length === 1 ? "One field needs fixing" : `${errorSummary.length} fields need fixing`}
          </p>
          <ul className="mt-1.5 space-y-0.5">
            {errorSummary.map(({ key, label, message }) => (
              <li key={key} className="text-[13px] text-danger-700">
                <b>{label}:</b> {message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={submit}
          disabled={pending}
          className="h-12 px-6 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 hover:bg-orange-600"
        >
          {pending ? "Saving…" : submitLabel ?? (isResubmit ? "Resubmit for review" : "Submit for review")}
        </button>
        <button
          type="button"
          onClick={() => router.push(targetRedirect)}
          className="h-12 px-5 rounded-md border border-ink-300 font-semibold hover:bg-ink-100"
        >
          Cancel
        </button>
      </div>
      <p className="text-[12px] text-ink-500">
        {helperText ?? "New listings are reviewed by admin. They stay invisible to buyers until approved."}
      </p>
    </form>
  );
}

/**
 * A numbered step in the form. The number and the one-line `hint` exist so a
 * seller filling this in for the first time can see how much is left and why
 * each group of fields is being asked for — the form is long, and without
 * them it reads as one undifferentiated wall of inputs.
 */
function Section({
  step,
  title,
  hint,
  children
}: {
  step?: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="grid grid-cols-2 gap-4 pt-5 border-t border-ink-100 first:border-t-0 first:pt-0">
      <legend className="sr-only">{title}</legend>
      <div className="col-span-2 mb-1">
        <div className="flex items-center gap-2.5">
          {step != null && (
            <span
              className="shrink-0 w-6 h-6 rounded-pill bg-orange-50 text-orange-700 text-[12px] font-extrabold flex items-center justify-center"
              aria-hidden
            >
              {step}
            </span>
          )}
          <h3 className="font-display font-extrabold text-base">{title}</h3>
        </div>
        {hint && <p className={`text-[12px] text-ink-500 mt-1 ${step != null ? "ml-[34px]" : ""}`}>{hint}</p>}
      </div>
      {children}
    </fieldset>
  );
}

/**
 * `name` matches the key used in the `errors` map, so the submit handler can
 * scroll to the first field that failed — on a form this long an error above
 * the fold is otherwise invisible and the seller just sees nothing happen.
 *
 * `hint` is inline rather than a hover tooltip on purpose: the terms that
 * confuse sellers here (HSN, SKU, MOQ, MRP) need to be readable without
 * discovering that an icon is hoverable, and on touch there is no hover.
 */
function Field({
  label,
  error,
  span = 1,
  required,
  optional,
  hint,
  name,
  children
}: {
  label: string;
  error?: string;
  span?: 1 | 2;
  required?: boolean;
  optional?: boolean;
  hint?: string;
  name?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={span === 2 ? "col-span-2" : undefined} data-field={name}>
      <div className="flex items-baseline gap-2">
        <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</label>
        {required && <span className="text-[10px] font-bold text-danger-700 uppercase tracking-wider">Required</span>}
        {optional && <span className="text-[10px] font-semibold text-ink-400 uppercase tracking-wider">Optional</span>}
      </div>
      {hint && <p className="text-[11px] text-ink-500 mt-0.5 leading-snug">{hint}</p>}
      <div className="mt-1">{children}</div>
      {error && <p className="text-danger-700 text-xs mt-1 font-semibold">{error}</p>}
    </div>
  );
}

/**
 * Shows the seller the price row a buyer will actually see, from the two
 * numbers they just typed.
 *
 * This exists because MRP-vs-selling-price is the single most misread pair of
 * fields in the form: the lower number is what the buyer pays, and entering
 * them the wrong way round produces a listing that looks like a price rise.
 * Restating it as rendered output — struck-through MRP, live discount
 * percentage — catches that before submit rather than after a customer
 * complains.
 *
 * Colours follow the design system: price green, discount badge red. The
 * percentage uses the same floor() as the storefront's mapRow, so the number
 * previewed here is the number that ships.
 */
function PricePreview({ base, selling }: { base: number; selling: number | null }) {
  if (base <= 0) return null;
  const pays = selling && selling > 0 ? selling : base;
  const hasDiscount = pays < base;
  const pct = hasDiscount ? Math.floor(((base - pays) / base) * 100) : 0;
  const invalid = selling != null && selling > 0 && selling >= base;

  return (
    <div className="col-span-2 -mt-1">
      <div className="rounded-md border border-ink-200 bg-[var(--bg-page)] px-4 py-3">
        <div className="text-[11px] font-bold text-ink-500 uppercase tracking-wider">Buyers will see</div>
        {invalid ? (
          <p className="text-sm font-semibold text-danger-700 mt-1.5">
            Your selling price is higher than the MRP. The selling price must be the lower of the two.
          </p>
        ) : (
          <div className="flex items-baseline gap-2.5 mt-1.5 flex-wrap">
            <span className="text-xl font-extrabold text-success-700" style={{ fontVariantNumeric: "tabular-nums" }}>
              {rupees(pays)}
            </span>
            {hasDiscount && (
              <>
                <span className="text-sm text-ink-400 line-through" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(base)}
                </span>
                <span className="text-[12px] font-bold text-danger-700">{pct}% off</span>
              </>
            )}
            <span className="text-[12px] text-ink-500">
              {hasDiscount ? "is what the buyer pays" : "no discount shown"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Plain-English names for the keys `validateProductDraft` returns, so the
 * error summary can say "Photos" rather than "images". Anything missing here
 * falls back to the raw key — a new field shows something readable rather
 * than nothing.
 */
const FIELD_LABELS: Record<string, string> = {
  name: "Product name",
  description: "Description",
  category_slug: "Category",
  brand_slug: "Brand",
  condition: "Condition",
  channel: "Who you are selling to",
  base_price: "MRP",
  discount_price: "Selling price",
  stock: "Stock quantity",
  images: "Photos",
  videos: "Video",
  b2b_moq: "Minimum order quantity",
  hsn_code: "HSN code",
  sku: "SKU",
  variants: "Variants",
  variant_label: "Variation name",
  source_variant_label: "Name for the original"
};

/**
 * Scroll the first failed field into view and focus its control.
 *
 * The form is long enough that a validation error on, say, the product name
 * lands well above the fold when the seller submits from the bottom — without
 * this the button appears to do nothing at all. Ordered by the DOM rather
 * than by the errors object, so "first" means first on screen.
 */
function focusFirstError(errors: Record<string, string>) {
  if (typeof document === "undefined") return;
  const failed = Object.keys(errors).filter(k => errors[k]);
  if (failed.length === 0) return;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-field]"));
  const target = nodes.find(n => failed.includes(n.dataset.field ?? ""));
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  target.querySelector<HTMLElement>("input, textarea, select, button")?.focus({ preventScroll: true });
}

function input(hasError: boolean) {
  return `w-full h-10 px-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
    hasError ? "border-danger-500" : "border-ink-200"
  }`;
}

// Mirror of the server slugify so a new brand's slug matches the server convention.
function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
}
