"use client";
import { useEffect } from "react";

// Prevents back-nav to /b2b/checkout after the order receipt has been submitted.
export function SubmittedGuard() {
  useEffect(() => {
    window.history.pushState({ b2b_submitted: Date.now() }, "");
    const onPop = () => {
      window.location.replace("/b2b/orders");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return null;
}
