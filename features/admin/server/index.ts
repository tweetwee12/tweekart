import "server-only";

// Barrel for the admin server-side data layer. Re-exports every public symbol
// so existing importers of `@/features/admin/server` keep working unchanged.
// Each sub-module owns one admin concern (dashboard, products, orders, …).
export * from "./dashboard";
export * from "./analytics";
export * from "./products";
export * from "./sellers";
export * from "./orders";
export * from "./finance";
export * from "./cms";
export * from "./users";
export * from "./coupons";
export * from "./returns";
export * from "./reviews";
export * from "./b2b-applications";
export * from "./audit";
export * from "./behavior";
export * from "./customerMasterSheet";
export * from "./gstRates";
export * from "./hsn";
export * from "./productMasterSheet";
