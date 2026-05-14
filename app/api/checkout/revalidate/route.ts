import { NextResponse } from "next/server";
import { revalidateForCheckout } from "@/features/checkout/server";

export async function POST() {
  return NextResponse.json(await revalidateForCheckout());
}
