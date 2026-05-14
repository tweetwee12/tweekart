"use client";
import { useEffect } from "react";

// Prevents back-nav from returning to /checkout after an order is confirmed.
// On mount, push a sentinel state; if the user hits Back, replace with /products.
export function ConfirmationGuard() {
  useEffect(() => {
    const sentinel = `confirmed-${Date.now()}`;
    window.history.pushState({ sentinel }, "");
    const onPop = () => {
      window.location.replace("/products");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return null;
}
