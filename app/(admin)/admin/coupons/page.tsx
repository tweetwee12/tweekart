import { listCoupons } from "@/features/admin/server";
import { CouponManager } from "@/features/admin/components/CouponManager";

export const dynamic = "force-dynamic";

export default async function AdminCouponsPage() {
  const coupons = await listCoupons();
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Coupons</h1>
        <p className="text-sm text-ink-600 mt-1">
          Create discount codes, set validity and per-user caps, disable when finished.
          Coupons with redemptions can&apos;t be deleted — disable them instead.
        </p>
      </header>
      <CouponManager coupons={coupons} />
    </div>
  );
}
