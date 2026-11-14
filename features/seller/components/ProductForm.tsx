"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, X, Plus, Video as VideoIcon } from "lucide-react";
import type { ProductDraft, ProductVariantDraft, SellerProduct, CatalogTemplate, VariationSource } from "../types";
import { validateProductDraft } from "../types";
import { VariantBuilder } from "./VariantBuilder";
import { DeliveryEstimate } from "./DeliveryEstimate";
import { EarningsCalculator } from "./EarningsCalculator";
import { ApparelSizeTabs } from "./ApparelSizeTabs";
import { SearchableSelect } from "./SearchableSelect";
import { imageUploadError } from "@/lib/upload-image-error";
import { rupees } from "@/lib/format";
import { ProductImage } from "@/features/products/components/ProductImage";
import { HsnCodeField } from "@/components/HsnCodeField";
import type { MainCategory } from "@/features/categories/taxonomy";
import { categoryTakesWarranty, ELECTRONICS_PARENT_SLUG } from "@/features/categories/taxonomy";
import { WARRANTY_MONTH_OPTIONS, warrantyDuration } from "@/lib/warranty";
import type { SizeChart } from "@/lib/size-chart";
import {
  DEFAULT_RETURN_POLICY,
  DEFAULT_RETURN_WINDOW_DAYS,
  RETURN_POLICIES,
  RETURN_POLICY_LABEL,
  RETURN_WINDOW_OPTIONS,
  type ReturnPolicy
} from "@/lib/return-policy";
import { SizeChartEditor } from "./SizeChartEditor";
import { buildCategoryGroups, parentGroupOf, type CategoryOption } from "@/features/categories/select-tree";
import {
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_VIDEOS,
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_VIDEO_BYTES
} from "@/lib/product-media";
import { MAX_VARIANT_GROUP_SIZE, MAX_VARIANT_LABEL_LENGTH } from "@/lib/variant-group";
import {
  apparelSizeGroupFor,
  garmentTypeOf,
  inferGarmentType,
  sizeValuesOf,
  withSizeAttribute,
  CUSTOM_GARMENT_ID,
  SIZE_ATTRIBUTE_NAME
} from "@/lib/apparel-sizes";
import {
  billableWeightKg,
  dimensionsMatchPreset,
  formatDimensions,
  MAX_PACKAGE_CM,
  MAX_PACKAGE_KG,
  MIN_PACKAGE_KG,
  PACKAGE_SIZES,
  packageSizeOption,
  volumetricWeightKg,
  type PackageSize
} from "@/lib/shipping-package";

type RefOption = { slug: string; name: string };

/** Which bottom-of-form button was pressed — they save the same draft, and differ only in where the seller lands afterwards. */
type SubmitAction = "submit" | "variations";

type Props = {
  // Variant-group fields are OPTIONAL rather than required: a surface that
  // passes them (the seller edit page) gets a field for renaming the variation,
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
    // Shipping package (migration 056). Nullable, not optional: every edit
    // surface fetches these four, and a listing created before the migration
    // simply has nulls — which render as an unanswered package section the
    // seller must fill in before saving.
    package_size: PackageSize | null;
    package_length_cm: number | null;
    package_width_cm: number | null;
    package_height_cm: number | null;
    package_weight_kg: number | null;
    // Warranty in months (migration 058). Nullable like the package columns:
    // a listing created before the migration, or one outside the warranty
    // categories, simply has none — which reopens as an unanswered select for
    // electronics and appliances, and no field at all for everything else.
    warranty_months: number | null;
    // Size chart and return terms (migration 093). Optional so a surface that
    // does not load them still compiles; every edit page passes them.
    size_chart?: SizeChart | null;
    return_policy?: ReturnPolicy;
    return_window_days?: number;
    /**
     * The listing's saved variants (sizes, colours), loaded with
     * `getProductVariantDrafts`. Saving replaces the whole variant set, so a
     * surface that omits these wipes them — every edit page passes them.
     */
    variants?: ProductVariantDraft[];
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
   * one in another variation, and joins its group on save. Pre-fills more than
   * `template` does — price and MOQ too, since the seller already set those
   * on a listing they own. Ignored when `existing` is set; a listing never
   * changes family through the edit form.
   */
  variationOf?: VariationSource;
  /** When provided, renders admin-only override toggles and sends them with PATCH. */
  adminFlags?: { cod_available: boolean; visible: boolean };
  /**
   * Where the package section asks for its delivery-charge estimate. Defaults
   * to the seller route (the signed-in seller's pickup pincode); admin passes
   * its own with the listing's seller. null hides the estimate.
   */
  estimateUrl?: string | null;
};

export function ProductForm({ existing, template, variationOf, createUrl, updateUrl, redirectTo, uploadUrl, submitLabel, helperText, adminFlags, brands, categories, taxonomy, allowNewBrand, estimateUrl = "/api/seller/shipping-estimate" }: Props) {
  const router = useRouter();
  const isResubmit = !!existing;
  // Add-variation mode. Only ever active for a brand-new listing.
  const variation = isResubmit ? undefined : variationOf;
  const targetCreateUrl = createUrl ?? "/api/seller/products";
  const targetUpdateUrl = updateUrl ?? (existing ? `/api/seller/products/${existing.id}` : "");
  const targetRedirect = redirectTo ?? "/seller/products";
  const targetUploadUrl = uploadUrl ?? "/api/seller/products/upload-url";
  // The bottom "Add variations" step is a seller-flow thing: it chains into
  // /seller/products/new?from=<id>, a seller-only route. So it is offered
  // only when a seller is creating a fresh standalone listing — not on the
  // admin/agent surfaces (their own create route), not when editing, and not
  // when this form IS the variation being added.
  const canChainVariations = !isResubmit && !variationOf && targetCreateUrl === "/api/seller/products";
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
    // Nor are photos: a different variation needs its own. Copying the original's
    // would leave the seller deleting five images before uploading theirs, and
    // the 256 GB listing showing the 64 GB photos if they forgot.
    images: existing?.images ?? (variation ? [] : template?.images ?? []),
    videos: existing?.videos ?? [],
    specs: existing?.specs ?? variation?.specs ?? template?.specs ?? {},
    b2b_moq: existing?.b2b_moq ?? variation?.b2b_moq ?? ("" as number | ""),
    sku: existing?.sku ?? "",
    hsn_code: existing?.hsn_code ?? variation?.hsn_code ?? template?.hsn_code ?? "",
    // Shipping package (migration 056). Copied from the source on Add
    // variation — a 128 GB phone ships in the same box as the 64 GB one — and
    // still editable, because sometimes it genuinely doesn't (a 5 kg pack vs a
    // 1 kg pack of the same rice).
    package_size: (existing?.package_size ?? variation?.package_size ?? null) as PackageSize | null,
    package_length_cm: existing?.package_length_cm ?? variation?.package_length_cm ?? ("" as number | ""),
    package_width_cm: existing?.package_width_cm ?? variation?.package_width_cm ?? ("" as number | ""),
    package_height_cm: existing?.package_height_cm ?? variation?.package_height_cm ?? ("" as number | ""),
    package_weight_kg: existing?.package_weight_kg ?? variation?.package_weight_kg ?? ("" as number | ""),
    // Warranty (migration 058). Copied on Add variation — the 256 GB phone is
    // covered for exactly as long as the 128 GB one — and still editable. "" is
    // "not answered yet", which is what an electronics listing created before
    // the migration reopens as; 0 is the deliberate "No warranty".
    warranty_months: existing?.warranty_months ?? variation?.warranty_months ?? ("" as number | ""),
    // Migration 093. A variation starts from the source's chart and terms.
    size_chart: (existing?.size_chart ?? variation?.size_chart ?? null) as SizeChart | null,
    return_policy: (existing?.return_policy ?? variation?.return_policy ?? DEFAULT_RETURN_POLICY) as ReturnPolicy,
    return_window_days: existing?.return_window_days ?? variation?.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS
  });
  // Variation labels (migration 051). `variantLabel` names the listing being
  // created. `sourceLabel` names the ORIGINAL, and is only collected on the
  // first variation — after that the original already has one.
  // Seeded from the listing when editing one that is already in a family, so
  // a mistyped variation name can be corrected — before this it was write-once
  // and only fixable in the database.
  const [variantLabel, setVariantLabel] = useState(existing?.variant_label ?? "");
  const needsSourceLabel = !!variation && !variation.variant_label;
  const [sourceLabel, setSourceLabel] = useState("");
  const isGroupMember = !!existing?.variant_group_id;
  // Variants (migration 046) — offered when the category has a built-in size
  // scale (apparel) or admin-configured attributes. Seeded from the listing
  // when editing, because saving replaces the whole variant set.
  const [variants, setVariants] = useState<ProductVariantDraft[]>(existing?.variants ?? []);
  const [categoryAttributes, setCategoryAttributes] = useState<Array<{ name: string; values: string[] }>>([]);
  // Apparel sizes (lib/apparel-sizes.ts). Clothing, footwear and the like get a
  // built-in size scale chosen by garment type, so a seller can list a t-shirt
  // in S/M/L without waiting for an admin to configure a Size attribute for
  // the category first. `customSizes` backs the "Other / custom sizes" type.
  // Seeded from the saved variants when editing, so a listing already sold in
  // S/M/L reopens on the garment type it was built with instead of an
  // unanswered picker over rows the seller can no longer explain.
  const [garmentTypeId, setGarmentTypeId] = useState<string | null>(() => {
    const savedSizes = sizeValuesOf(existing?.variants ?? []);
    if (savedSizes.length === 0) return null;
    const slug = existing?.category_slug ?? "";
    return inferGarmentType(apparelSizeGroupFor(slug, categories.find(c => c.slug === slug)?.name), savedSizes);
  });
  const [customSizes, setCustomSizes] = useState<string[]>(() =>
    garmentTypeId === CUSTOM_GARMENT_ID ? sizeValuesOf(existing?.variants ?? []) : []
  );

  const categoryNames = useMemo(() => new Map(categories.map(c => [c.slug, c.name])), [categories]);
  // Null for anything that isn't sold in sizes — a monitor, a bag of rice.
  const apparelGroup = useMemo(
    () => apparelSizeGroupFor(draft.category_slug, categoryNames.get(draft.category_slug)),
    [draft.category_slug, categoryNames]
  );
  const garmentType = garmentTypeOf(apparelGroup, garmentTypeId);
  const usingCustomSizes = !!apparelGroup && garmentTypeId === CUSTOM_GARMENT_ID;
  const sizeValues = useMemo(
    () => (usingCustomSizes ? customSizes : garmentType ? [...garmentType.sizes] : []),
    [usingCustomSizes, customSizes, garmentType]
  );
  const savedAttributes = useMemo(() => attributesOfVariants(existing?.variants ?? []), [existing?.variants]);
  /**
   * What the variant builder actually offers: the admin-configured attributes
   * for this category (Colour, Material, …) with the chosen apparel size scale
   * merged in ahead of them. Any source alone is enough to show the builder.
   */
  const variantAttributes = useMemo(() => {
    const base = withSizeAttribute(categoryAttributes, sizeValues);
    const offered = new Set(base.map(a => a.name.toLowerCase()));
    // An attribute only the SAVED variants carry — admin removed it from the
    // category since — is appended rather than dropped. Admin Category
    // Management promises existing variants keep their values, and a row this
    // form can't show is a row the next save would delete.
    return [...base, ...savedAttributes.filter(a => !offered.has(a.name.toLowerCase()))];
  }, [categoryAttributes, sizeValues, savedAttributes]);
  const hasVariants = variantAttributes.length > 0 && variants.length > 0;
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
  // Electronics and appliances state how long they are covered for (migration
  // 058); nothing else is asked, because a kurta has no warranty to give.
  const takesWarranty = categoryTakesWarranty(parentSlug);
  const subCategoryOptions = useMemo(
    () => categoryGroups.find(g => g.slug === parentSlug)?.subs ?? [],
    [categoryGroups, parentSlug]
  );

  function handleParentChange(next: string) {
    setParentSlug(next);
    set("category_slug", "");
    if (next !== ELECTRONICS_PARENT_SLUG) set("condition", "new");
    // Moving out of electronics/appliances drops the warranty rather than
    // keeping it hidden in state: the field is gone from the form, so a value
    // the seller can no longer see or correct must not be saved with the
    // listing.
    if (!categoryTakesWarranty(next)) set("warranty_months", "");
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  // Which button started the save, so only that one reads "Saving…" while
  // both are disabled — otherwise both claim to be the one doing the work.
  const [pendingAction, setPendingAction] = useState<SubmitAction>("submit");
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

  /** The three dimension keys, in the order they render. */
  const DIMENSION_KEYS = ["package_length_cm", "package_width_cm", "package_height_cm"] as const;

  /**
   * Picking a package size fills the dimensions in from the preset. That is
   * the whole reason the size comes first: three numbers typed from scratch is
   * where sellers guess, and a guessed box size is what gets a pickup rejected.
   */
  function choosePackageSize(size: PackageSize) {
    const preset = packageSizeOption(size)?.dims ?? null;
    setDraft(d => ({
      ...d,
      package_size: size,
      // Custom clears them rather than leaving the last preset's figures
      // behind, which would read as measured when nobody measured anything.
      package_length_cm: preset ? preset.length_cm : "",
      package_width_cm: preset ? preset.width_cm : "",
      package_height_cm: preset ? preset.height_cm : ""
    }));
    setErrors(e => ({ ...e, package_size: "", package_length_cm: "", package_width_cm: "", package_height_cm: "" }));
  }

  function setDimension(key: (typeof DIMENSION_KEYS)[number], raw: string) {
    setDraft(d => {
      const next = { ...d, [key]: raw === "" ? ("" as const) : Number(raw) };
      // Editing a number away from its preset makes the chosen bucket a lie, so
      // the selection moves to Custom instead of a "Small box" that is no
      // longer 20 × 15 × 10. The tile is a starting point, not a claim.
      if (next.package_size && next.package_size !== "custom" && !dimensionsMatchPreset(next.package_size, {
        length_cm: Number(next.package_length_cm),
        width_cm: Number(next.package_width_cm),
        height_cm: Number(next.package_height_cm)
      })) {
        next.package_size = "custom";
      }
      return next;
    });
    setErrors(e => ({ ...e, [key]: "", package_size: "" }));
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

  // Switching to a category that sizes differently (shirts → shoes) makes the
  // chosen garment type a lie, so it resets with the category. Custom sizes go
  // with it — they were written for the old garment. Moving between two
  // categories on the SAME scale keeps it: `apparelSizeGroupFor` returns the
  // one shared group object, so the identity check below sees no change. The
  // ref starts on the mounted value so this never fires on mount and wipes a
  // garment type seeded from a saved listing.
  const lastApparelGroup = useRef(apparelGroup);
  useEffect(() => {
    if (lastApparelGroup.current === apparelGroup) return;
    lastApparelGroup.current = apparelGroup;
    setGarmentTypeId(null);
    setCustomSizes([]);
  }, [apparelGroup]);

  // Changing category orphans whatever variants are on screen — S/M/L means
  // nothing once the listing is a monitor — so they clear with it. Keyed off
  // the category rather than off "the form has no attributes to offer", which
  // would also fire for a listing whose saved variants are the only thing
  // keeping them alive, and delete them on the next save.
  const lastCategorySlug = useRef(draft.category_slug);
  useEffect(() => {
    if (lastCategorySlug.current === draft.category_slug) return;
    lastCategorySlug.current = draft.category_slug;
    setVariants([]);
  }, [draft.category_slug]);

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

  /**
   * "variations" is the bottom-of-form shortcut: same save, but instead of
   * landing back on the products list the seller goes straight into Add
   * variation for the listing they just created. Only offered for a
   * brand-new seller listing, which is the only case where a fresh id comes
   * back from the create route.
   */
  async function submit(action: SubmitAction = "submit") {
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
    //
    // Capped rather than validated: a listing may hold more variants than the
    // gallery holds images (a kids' size run is nineteen rows), and rejecting
    // the save over a gallery cap the seller never typed into would be
    // unexplainable. The variant's own `images` array is untouched by this, so
    // nothing a seller uploaded per-variant is lost — only the roll-up gallery
    // is trimmed, listing photos first.
    const derivedImages = hasVariants
      ? Array.from(new Set([...draft.images, ...variants.flatMap(v => v.images)])).slice(0, MAX_PRODUCT_IMAGES)
      : draft.images;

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
      package_size: draft.package_size,
      package_length_cm: draft.package_length_cm === "" ? null : Number(draft.package_length_cm),
      package_width_cm: draft.package_width_cm === "" ? null : Number(draft.package_width_cm),
      package_height_cm: draft.package_height_cm === "" ? null : Number(draft.package_height_cm),
      package_weight_kg: draft.package_weight_kg === "" ? null : Number(draft.package_weight_kg),
      // Null for every category that isn't asked, so a listing moved out of
      // electronics into Home & Furniture stops claiming a warranty.
      warranty_months: takesWarranty && draft.warranty_months !== "" ? Number(draft.warranty_months) : null,
      // Only clothing and footwear carry a chart; moving the listing out of
      // them drops it rather than leaving a stale table behind.
      size_chart: apparelGroup ? draft.size_chart : null,
      return_policy: draft.return_policy,
      return_window_days: draft.return_policy === "non_returnable" ? 0 : draft.return_window_days,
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

    // Warranty (migration 058) is required wherever it is asked for, and
    // enforced here rather than in validateProductDraft for the same reason as
    // the source label below: the requirement depends on the PARENT category,
    // and the validator only ever sees the sub-category slug. "No warranty" is
    // one of the options, so this asks the seller to answer — not to promise.
    if (takesWarranty && draft.warranty_months === "") {
      const err = { warranty_months: "Required — say how long this is covered for" };
      setErrors(e => ({ ...e, ...err }));
      focusFirstError(err);
      return;
    }

    // Whether the original still needs naming depends on the SOURCE listing,
    // which validateProductDraft never sees — it only gets the draft. So the
    // requirement is enforced here, where `needsSourceLabel` is known. Skip
    // it and the group is created with an unlabelled original whose thumbnail
    // falls back to the product name, which is identical across the family.
    if (needsSourceLabel && !sourceLabel.trim()) {
      const err = { source_variant_label: "Required — name the original variation too" };
      setErrors(e => ({ ...e, ...err }));
      focusFirstError(err);
      return;
    }
    setPendingAction(action);
    setPending(true);
    const url = isResubmit ? targetUpdateUrl : targetCreateUrl;
    const method = isResubmit ? "PATCH" : "POST";
    const body = adminFlags ? { ...v.value, cod_available: flags.cod_available, visible: flags.visible } : v.value;
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({ ok: false, reason: `error_${res.status}` }));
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
      } else if (data.reason === "no_pickup_address") {
        setServerError(
          "Add your pickup address before listing a product — we need somewhere for the courier to collect from. Set it under Account."
        );
      } else if (data.reason === "pickup_not_serviceable") {
        setServerError(
          `Ekart does not collect parcels from your pickup pincode${data.pincode ? ` (${data.pincode})` : ""}. Change it under Account to the nearest pincode they do collect from, then save this listing again.`
        );
      } else setServerError("Couldn't save the listing.");
      return;
    }
    // The create route answers with the new product's id (`{ ok, id }`),
    // which is what Add variation needs to copy from. If it's ever missing,
    // fall back to the list rather than sending the seller to a broken form.
    router.push(action === "variations" && data.id ? `/seller/products/new?from=${data.id}` : targetRedirect);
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
            <b>{variation.name}</b> as a similar product. Details are copied across — add this variation&apos;s own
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
                placeholder="e.g. 128 GB"
                className={input(!!errors.variant_label)}
              />
              <p className="text-[11px] text-ink-500 mt-1">
                What makes this one different — size, capacity, pack, finish. Buyers read it under the thumbnail.
              </p>
            </Field>

            {/* Only on the first variation: the original has no label yet, and
                an unlabelled thumbnail on the storefront is useless to a buyer. */}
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
                  placeholder="e.g. 64 GB"
                  className={input(!!errors.source_variant_label)}
                />
                <p className="text-[11px] text-ink-500 mt-1">
                  What makes <b>{variation.name}</b> different? Asked once, so both thumbnails are labelled.
                </p>
              </Field>
            )}
          </Section>
        </>
      )}

      {/* Editing a listing that already belongs to a variation group: let the
          seller correct the variation name. Not offered for a standalone
          listing, which has no group to be a variation in. */}
      {isGroupMember && (
        <Section
          title="This variation"
          hint="This listing is one variation in a group. The name below captions its thumbnail on every page in that group."
        >
          <Field
            label="Variation name"
            error={errors.variant_label}
            required
            name="variant_label"
            span={2}
            hint="What makes this one different — size, capacity, pack, finish. Buyers read it under the thumbnail."
          >
            <input
              value={variantLabel}
              onChange={e => {
                setVariantLabel(e.target.value);
                setErrors(er => ({ ...er, variant_label: "" }));
              }}
              maxLength={MAX_VARIANT_LABEL_LENGTH}
              placeholder="e.g. 128 GB"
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
        {/* Warranty (migration 058) — electronics and appliances only. Nobody
            buys a ₹40,000 washing machine without knowing the cover, and every
            other category has nothing to state. */}
        {takesWarranty && (
          <Field
            label="Warranty"
            error={errors.warranty_months}
            required
            name="warranty_months"
            hint="How long you or the brand will repair or replace this. Buyers see it on the product page — promise only what you will honour."
          >
            <select
              value={draft.warranty_months === "" ? "" : String(draft.warranty_months)}
              onChange={e => set("warranty_months", e.target.value === "" ? "" : Number(e.target.value))}
              className={input(!!errors.warranty_months)}
            >
              <option value="">Select a warranty period…</option>
              {WARRANTY_MONTH_OPTIONS.map(months => (
                <option key={months} value={months}>{warrantyDuration(months)}</option>
              ))}
            </select>
          </Field>
        )}
        {/* Size chart (migration 093) — clothing and footwear, the way Meesho
            asks for it: garment measurements per size. */}
        {apparelGroup && (
          <Field
            label="Size chart"
            error={errors.size_chart}
            span={2}
            name="size_chart"
            hint="Strongly recommended — buyers who can check measurements return far less. Shown on the product page in inches and cm."
          >
            <SizeChartEditor
              value={draft.size_chart}
              onChange={next => set("size_chart", next)}
              sizes={sizeValues}
              error={errors.size_chart}
            />
          </Field>
        )}
        {/* Return terms (migration 093) — every listing. */}
        <Field
          label="Returns"
          error={errors.return_policy ?? errors.return_window_days}
          span={2}
          required
          name="return_policy"
          hint="Shown on the product page before the buyer pays. Return shipping is always paid by you, the seller. Items that arrive damaged, defective or wrong can always be returned."
        >
          <div className="flex flex-wrap gap-2">
            <select
              value={draft.return_policy}
              onChange={e => set("return_policy", e.target.value as ReturnPolicy)}
              className={input(!!errors.return_policy)}
            >
              {RETURN_POLICIES.map(p => (
                <option key={p} value={p}>{RETURN_POLICY_LABEL[p]}</option>
              ))}
            </select>
            {draft.return_policy !== "non_returnable" && (
              <select
                value={draft.return_window_days}
                onChange={e => set("return_window_days", Number(e.target.value))}
                className={input(!!errors.return_window_days)}
                aria-label="Return window"
              >
                {RETURN_WINDOW_OPTIONS.map(d => (
                  <option key={d} value={d}>Within {d} days of delivery</option>
                ))}
              </select>
            )}
          </div>
        </Field>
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

      {(apparelGroup || categoryAttributes.length > 0) && (
        <Section
          title={apparelGroup ? "Sizes and options" : "Options within this listing"}
          hint="Options a buyer picks on the same page, each with its own stock. To sell a version as its own listing with its own photos and price instead, use Add variations at the bottom of this form."
        >
          {apparelGroup && (
            <ApparelSizeTabs
              group={apparelGroup}
              selectedId={garmentTypeId}
              onSelect={setGarmentTypeId}
              customSizes={customSizes}
              onCustomSizesChange={setCustomSizes}
            />
          )}
          {apparelGroup && !garmentTypeId && categoryAttributes.length === 0 && (
            <p className="col-span-2 text-[12px] text-ink-500">
              Selling this in one size only? Leave the garment type unpicked and set a single stock count below.
            </p>
          )}
          {variantAttributes.length > 0 && (
            <VariantBuilder
              // Remount when the scale itself changes: the builder seeds which
              // values are ticked once, on mount, and S/M/L carries no meaning
              // after the seller switches the garment type to Jeans.
              key={`${garmentTypeId ?? "none"}:${sizeValues.join("|")}`}
              attributes={variantAttributes}
              variants={variants}
              onChange={setVariants}
              uploadUrl={targetUploadUrl}
              error={errors.variants}
              // The seller typed these sizes themselves — no need to tick them back.
              preselect={usingCustomSizes ? [SIZE_ATTRIBUTE_NAME] : undefined}
            />
          )}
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

        {/* Sellers only: the estimate is priced for the signed-in seller (their PAN, their pickup). */}
        {!adminFlags && (
          <EarningsCalculator
            price={Number(draft.discount_price === "" ? draft.base_price : draft.discount_price) || 0}
            categorySlug={draft.category_slug || null}
            productId={existing?.id ?? null}
            hsn={draft.hsn_code.trim() || null}
            pkg={{
              weight_kg: Number(draft.package_weight_kg) || 0,
              length_cm: Number(draft.package_length_cm) || 0,
              width_cm: Number(draft.package_width_cm) || 0,
              height_cm: Number(draft.package_height_cm) || 0
            }}
          />
        )}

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

      {/* Shipping package (migration 056). Placed with price and stock rather
          than beside the SKU: what the parcel weighs and measures decides the
          delivery charge, so it belongs with the other commercial facts, not
          filed away with the codes buyers never see. */}
      <Section
        step={4}
        title="Package size and weight"
        hint="What the courier picks up and weighs. Delivery is charged on this, so measure the packed box — not the bare product."
      >
        <Field
          label="Package size"
          error={errors.package_size}
          span={2}
          required
          name="package_size"
          hint="Pick the closest size. The dimensions fill in for you, and you can adjust them."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {PACKAGE_SIZES.map(size => {
              const selected = draft.package_size === size.value;
              return (
                <label
                  key={size.value}
                  className={`cursor-pointer rounded-md border px-3.5 py-2.5 ${
                    selected ? "border-orange-500 bg-orange-50" : "border-ink-200 hover:border-ink-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="package_size"
                    value={size.value}
                    checked={selected}
                    onChange={() => choosePackageSize(size.value as PackageSize)}
                    className="sr-only"
                  />
                  <span className={`block text-sm font-semibold ${selected ? "text-orange-700" : "text-ink-700"}`}>
                    {size.label}
                  </span>
                  <span
                    className="block text-[11px] font-bold text-ink-600 mt-0.5"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {size.dims ? formatDimensions(size.dims) : "You enter the size"}
                  </span>
                  <span className="block text-[11px] font-medium text-ink-500 mt-0.5 leading-snug">{size.example}</span>
                </label>
              );
            })}
          </div>
        </Field>

        {/* Dimensions appear only once a size is chosen — the preset is what
            fills them, so showing four empty boxes first would invite exactly
            the from-scratch typing the presets exist to avoid. */}
        {draft.package_size ? (
          <>
            {DIMENSION_KEYS.map(key => (
              <Field
                key={key}
                label={`${DIMENSION_LABELS[key]} (cm)`}
                error={errors[key]}
                required
                name={key}
                hint={DIMENSION_HINTS[key]}
              >
                <input
                  type="number"
                  min={1}
                  max={MAX_PACKAGE_CM}
                  step="0.1"
                  inputMode="decimal"
                  value={draft[key] === "" ? "" : draft[key]}
                  onChange={e => setDimension(key, e.target.value)}
                  className={input(!!errors[key])}
                />
              </Field>
            ))}
            <Field
              label="Weight (kg)"
              error={errors.package_weight_kg}
              required
              name="package_weight_kg"
              hint="Packed, on a scale."
            >
              <input
                type="number"
                min={MIN_PACKAGE_KG}
                max={MAX_PACKAGE_KG}
                step="0.01"
                inputMode="decimal"
                value={draft.package_weight_kg === "" ? "" : draft.package_weight_kg}
                onChange={e =>
                  set("package_weight_kg", e.target.value === "" ? "" : Number(e.target.value))
                }
                className={input(!!errors.package_weight_kg)}
              />
            </Field>

            <PackagePreview
              length={Number(draft.package_length_cm) || 0}
              width={Number(draft.package_width_cm) || 0}
              height={Number(draft.package_height_cm) || 0}
              weight={Number(draft.package_weight_kg) || 0}
            />
            {estimateUrl && (
              <DeliveryEstimate
                url={estimateUrl}
                length={Number(draft.package_length_cm) || 0}
                width={Number(draft.package_width_cm) || 0}
                height={Number(draft.package_height_cm) || 0}
                weight={Number(draft.package_weight_kg) || 0}
                price={Number(draft.discount_price === "" ? draft.base_price : draft.discount_price) || 0}
              />
            )}
          </>
        ) : (
          <p className="col-span-2 text-[12px] text-ink-500 -mt-2">
            Choose a size above and the length, width, height and weight fields appear.
          </p>
        )}
      </Section>

      <Section
        step={5}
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
        step={6}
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
        step={7}
        title="Product details"
        hint="Optional. The table of facts on the product page — size, material, warranty, colour. One fact per row."
      >
        <div className="col-span-2 space-y-2">
          {specRows.map((row, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={row.k}
                onChange={e => setSpecRows(rs => rs.map((r, idx) => (idx === i ? { ...r, k: e.target.value } : r)))}
                placeholder="Detail name (e.g. RAM)"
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
        step={8}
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

      {canChainVariations && (
        <Section
          step={9}
          title="Add variations"
          hint="Optional. Selling this in more than one version — a different size, capacity, pack or finish? Save this listing first, then add each version as its own listing. Buyers see them as tappable thumbnails on the product page and can switch between them."
        >
          <div className="col-span-2">
            <button
              type="button"
              onClick={() => submit("variations")}
              disabled={pending}
              className="h-11 px-5 rounded-md border border-orange-500 bg-orange-50 text-orange-700 font-semibold disabled:opacity-50 hover:bg-orange-100"
            >
              {pending && pendingAction === "variations" ? "Saving…" : "Save & add variations"}
            </button>
            <p className="text-[11px] text-ink-500 mt-1.5">
              Sends this listing for review, then opens the variation form already filled in from it. A group holds{" "}
              {MAX_VARIANT_GROUP_SIZE} listings in total — this one plus {MAX_VARIANT_GROUP_SIZE - 1} variations.
            </p>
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
          onClick={() => submit("submit")}
          disabled={pending}
          className="h-12 px-6 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 hover:bg-orange-600"
        >
          {pending && pendingAction === "submit"
            ? "Saving…"
            : submitLabel ?? (isResubmit ? "Resubmit for review" : "Submit for review")}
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
 * Shows the seller the weight the courier will actually bill for, from the
 * four numbers they just entered.
 *
 * Sibling of PricePreview, and for the same reason: the input a seller thinks
 * matters (what it weighs on a scale) is often not the one that decides the
 * charge. Couriers bill max(actual, L × W × H / 5000), so a 2 kg carton of
 * cushions at 50 × 40 × 30 cm is billed as 12 kg. Stating that here — while the
 * box size is still a decision, not a fact — is the only point at which a
 * seller can do anything about it. Discovering it on the first invoice is too
 * late, and the shortfall is ours to absorb or theirs to dispute.
 *
 * Deliberately not styled as money: the figure is a weight, and the design
 * system reserves green for prices.
 */
function PackagePreview({
  length,
  width,
  height,
  weight
}: {
  length: number;
  width: number;
  height: number;
  weight: number;
}) {
  // Nothing useful to say until all four are in — a partial box has no volume.
  if (length <= 0 || width <= 0 || height <= 0 || weight <= 0) return null;

  const dims = { length_cm: length, width_cm: width, height_cm: height };
  const volumetric = volumetricWeightKg(dims);
  const billable = billableWeightKg(weight, dims);
  const volumetricWins = volumetric > weight;

  return (
    <div className="col-span-2 -mt-1">
      <div className="rounded-md border border-ink-200 bg-[var(--bg-page)] px-4 py-3">
        <div className="text-[11px] font-bold text-ink-500 uppercase tracking-wider">Courier will bill for</div>
        <div className="flex items-baseline gap-2.5 mt-1.5 flex-wrap">
          <span className="text-xl font-extrabold text-ink-900" style={{ fontVariantNumeric: "tabular-nums" }}>
            {billable} kg
          </span>
          <span className="text-[12px] text-ink-500">
            {volumetricWins ? "volumetric weight" : "actual weight"} · {formatDimensions(dims)} works out to{" "}
            <b className="font-bold text-ink-600">{volumetric} kg</b> of volume
          </span>
        </div>
        {volumetricWins && (
          <p className="text-[12px] text-ink-600 mt-1.5">
            This parcel is bulky for its weight, so delivery is charged on its size rather than the {weight} kg it
            weighs. Packing it smaller lowers the charge.
          </p>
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
/** Human labels and one-liners for the three dimension inputs. */
const DIMENSION_LABELS = {
  package_length_cm: "Length",
  package_width_cm: "Width",
  package_height_cm: "Height"
} as const;

// One short line each, so all four inputs in the 2-column grid share a
// baseline — a hint that wraps to two lines staggers its neighbour.
const DIMENSION_HINTS = {
  package_length_cm: "The longest side.",
  package_width_cm: "The next longest.",
  package_height_cm: "The depth or rise."
} as const;

const FIELD_LABELS: Record<string, string> = {
  name: "Product name",
  description: "Description",
  category_slug: "Category",
  brand_slug: "Brand",
  condition: "Condition",
  warranty_months: "Warranty",
  size_chart: "Size chart",
  return_policy: "Returns",
  return_window_days: "Return window",
  channel: "Who you are selling to",
  base_price: "MRP",
  discount_price: "Selling price",
  stock: "Stock quantity",
  images: "Photos",
  videos: "Video",
  b2b_moq: "Minimum order quantity",
  hsn_code: "HSN code",
  sku: "SKU",
  package_size: "Package size",
  package_length_cm: "Package length",
  package_width_cm: "Package width",
  package_height_cm: "Package height",
  package_weight_kg: "Package weight",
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

/**
 * The attribute names and values a set of variants actually carries, in the
 * order they first appear — the same derivation the storefront picker does
 * (features/products/components/VariantPicker).
 */
function attributesOfVariants(variants: ProductVariantDraft[]): Array<{ name: string; values: string[] }> {
  const order: string[] = [];
  const values = new Map<string, string[]>();
  for (const v of variants) {
    for (const [name, value] of Object.entries(v.attributes)) {
      if (!values.has(name)) {
        order.push(name);
        values.set(name, []);
      }
      const list = values.get(name)!;
      if (!list.includes(value)) list.push(value);
    }
  }
  return order.map(name => ({ name, values: values.get(name)! }));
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
