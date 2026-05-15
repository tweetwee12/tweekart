import { getAuthUserId } from "@/features/cart/server";
import { listAddresses } from "@/features/addresses/server";
import { AddressManager } from "@/features/account/components/AddressManager";

export const dynamic = "force-dynamic";

export default async function AccountAddressesPage() {
  const userId = await getAuthUserId();
  if (!userId) return null;
  const addresses = await listAddresses(userId);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Addresses</h1>
        <p className="text-sm text-ink-600 mt-1">
          Save shipping addresses for faster checkout. Mark one as default to pre-fill it.
        </p>
      </header>
      <AddressManager initial={addresses} />
    </div>
  );
}
