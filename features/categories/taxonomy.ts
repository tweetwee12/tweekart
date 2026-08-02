// Two-level category taxonomy for the mobile /categories page. Client-safe (no
// server-only) so the storefront reader, the page, and the admin editor can all
// import the types + defaults. Stored in cms_sections (surface "categories",
// kind "category_taxonomy") as { mains: MainCategory[] } so admins can edit
// names, icons and images. Falls back to DEFAULT_TAXONOMY when unset.

export type SubCategory = {
  slug: string;
  name: string;
  icon: string; // lucide icon name; ignored when image_url is set
  image_url?: string;
};

export type MainCategory = {
  slug: string;
  name: string;
  icon: string;
  image_url?: string;
  subs: SubCategory[];
};

export type CategoryTaxonomyPayload = { mains: MainCategory[] };

export const CATEGORY_SURFACE = "categories";
export const CATEGORY_TAXONOMY_KIND = "category_taxonomy";

// The only main-category slug whose sub-categories currently map to real,
// sellable product categories (the `categories` table is PC-hardware/
// electronics only today) — and the only one products may be marked
// "refurbished" under. See ProductForm / CatalogProductForm.
export const ELECTRONICS_PARENT_SLUG = "electronics";

// Sub-category tiles link to a filtered product listing. Electronics sub-slugs
// match real product categories (so they show products); the rest resolve to an
// empty listing until products are added under those slugs.
export function subCategoryHref(slug: string): string {
  return `/products?category=${encodeURIComponent(slug)}`;
}

export const DEFAULT_TAXONOMY: MainCategory[] = [
  {
    slug: "mobile-accessories",
    name: "Mobile & Accessories",
    icon: "Smartphone",
    subs: [
      { slug: "smartphones", name: "Smartphones", icon: "Smartphone" },
      { slug: "cases-covers", name: "Cases & Covers", icon: "Shell" },
      { slug: "power-charging", name: "Power & Charging", icon: "BatteryCharging" },
      { slug: "screen-protectors", name: "Screen Protectors", icon: "ShieldCheck" },
      { slug: "audio-wearables", name: "Audio & Wearables", icon: "Headphones" },
      { slug: "mounts-holders", name: "Mounts & Holders", icon: "TabletSmartphone" }
    ]
  },
  {
    // The original storefront electronics categories live here as sub-categories.
    slug: "electronics",
    name: "Electronics",
    icon: "Cpu",
    subs: [
      { slug: "monitor", name: "Monitor", icon: "Monitor" },
      { slug: "graphics-card", name: "Graphics Card", icon: "Microchip" },
      { slug: "keyboard-mouse", name: "Keyboard & Mouse", icon: "Keyboard" },
      { slug: "cabinet", name: "Cabinet", icon: "PcCase" },
      { slug: "printer-scanner", name: "Printer & Scanner", icon: "Printer" },
      { slug: "speaker-headphone", name: "Speaker & Headphone", icon: "Headphones" }
    ]
  },
  {
    slug: "tv-appliances",
    name: "TVs & Large Appliances",
    icon: "Tv",
    subs: [
      { slug: "televisions", name: "Televisions", icon: "Tv" },
      { slug: "refrigerators", name: "Refrigerators", icon: "Refrigerator" },
      { slug: "washing-machines", name: "Washing Machines", icon: "WashingMachine" },
      { slug: "air-conditioners", name: "Air Conditioners", icon: "AirVent" },
      { slug: "kitchen-heavy-appliances", name: "Kitchen Heavy Appliances", icon: "Microwave" }
    ]
  },
  {
    slug: "home-furniture",
    name: "Home & Furniture",
    icon: "Sofa",
    subs: [
      { slug: "furniture", name: "Furniture", icon: "Armchair" },
      { slug: "home-decor", name: "Home Decor", icon: "Lamp" },
      { slug: "bedding-linens", name: "Bedding & Linens", icon: "BedDouble" },
      { slug: "kitchen-dining", name: "Kitchen & Dining", icon: "Utensils" },
      { slug: "lighting", name: "Lighting", icon: "Lightbulb" },
      { slug: "home-improvement", name: "Home Improvement", icon: "Hammer" }
    ]
  },
  {
    slug: "fashion-lifestyle",
    name: "Fashion & Lifestyle",
    icon: "Shirt",
    subs: [
      { slug: "mens-apparel", name: "Men's Apparel", icon: "Shirt" },
      { slug: "womens-apparel", name: "Women's Apparel", icon: "Shirt" },
      { slug: "footwear", name: "Footwear", icon: "Footprints" },
      { slug: "beauty-grooming", name: "Beauty & Grooming", icon: "Sparkles" },
      { slug: "fashion-accessories", name: "Accessories", icon: "Watch" },
      { slug: "luggage-bags", name: "Luggage & Bags", icon: "Luggage" }
    ]
  },
  {
    slug: "groceries",
    name: "Groceries & Daily Essentials",
    icon: "ShoppingBasket",
    subs: [
      { slug: "fresh-produce", name: "Fresh Produce", icon: "Apple" },
      { slug: "staples-pantry", name: "Staples & Pantry", icon: "Wheat" },
      { slug: "snacks-packaged", name: "Snacks & Packaged Food", icon: "Cookie" },
      { slug: "beverages", name: "Beverages", icon: "CupSoda" },
      { slug: "household-supplies", name: "Household Supplies", icon: "SprayCan" },
      { slug: "personal-care", name: "Personal Care", icon: "ShowerHead" }
    ]
  },
  {
    slug: "baby-kids-toys",
    name: "Baby, Kids & Toys",
    icon: "Baby",
    subs: [
      { slug: "baby-care", name: "Baby Care", icon: "Baby" },
      { slug: "kids-fashion", name: "Kids' Fashion", icon: "Shirt" },
      { slug: "toys-games", name: "Toys & Games", icon: "ToyBrick" },
      { slug: "educational-toys", name: "Educational Toys", icon: "GraduationCap" },
      { slug: "baby-gear", name: "Baby Gear", icon: "Blocks" }
    ]
  },
  {
    slug: "books-media",
    name: "Books, CDs & DVDs",
    icon: "BookOpen",
    subs: [
      { slug: "fiction-literature", name: "Fiction & Literature", icon: "BookOpen" },
      { slug: "non-fiction", name: "Non-Fiction", icon: "BookMarked" },
      { slug: "academic-education", name: "Academic & Education", icon: "GraduationCap" },
      { slug: "childrens-books", name: "Children's Books", icon: "BookA" },
      { slug: "music-cds-vinyl", name: "Music CDs & Vinyl", icon: "Disc3" },
      { slug: "movies-tv", name: "Movies & TV Shows", icon: "Clapperboard" }
    ]
  },
  {
    slug: "pet-supplies",
    name: "Pet Supplies",
    icon: "PawPrint",
    subs: [
      { slug: "dog-supplies", name: "Dog Supplies", icon: "Dog" },
      { slug: "cat-supplies", name: "Cat Supplies", icon: "Cat" },
      { slug: "fish-aquatic", name: "Fish & Aquatic", icon: "Fish" },
      { slug: "small-pet-supplies", name: "Small Pet Supplies", icon: "Rabbit" },
      { slug: "pet-grooming-health", name: "Pet Grooming & Health", icon: "HeartPulse" }
    ]
  }
];
