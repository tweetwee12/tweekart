"use client";

import { useEffect } from "react";
import confetti from "canvas-confetti";

export function ConfettiEffect() {
  useEffect(() => {
    const timer = setTimeout(() => {
      confetti({
        particleCount: 120,
        spread: 80,
        origin: { y: 0.55 },
        colors: ["#FF7A0F", "#FFB347", "#FFDD99", "#1FA463", "#ffffff"],
        scalar: 1.1,
        gravity: 0.9,
        ticks: 200,
      });
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  return null;
}
