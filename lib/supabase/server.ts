import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Read-only server client for ISR/route-handler reads.
// Cookies are wired but typically unused on cached storefront reads —
// auth-bound queries (cart, account) should use a separate session client.
export async function supabaseServer() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: () => {
          // No-op in RSC/route handlers used for cached reads.
        }
      }
    }
  );
}
