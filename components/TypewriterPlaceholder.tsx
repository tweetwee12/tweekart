"use client";
import { useEffect, useState } from "react";

/**
 * A placeholder that types one word at a time, deletes it, and moves to the
 * next — the search-bar hint used across Indian marketplaces.
 *
 * Only the WORD animates. The lead-in ("Search for ") is static, because a
 * prefix that retypes itself every few seconds reads as a page glitch rather
 * than as a hint, and it is the word that tells a shopper what this box is for.
 *
 * Rendered as an overlay on top of a real input rather than by rewriting the
 * `placeholder` attribute:
 *   - a native placeholder cannot carry a caret, and the caret is what makes
 *     it read as typing rather than as text flickering;
 *   - the input keeps a plain `placeholder` for anyone who arrives before
 *     hydration or with JS off, hidden (`placeholder:text-transparent`) only
 *     once this overlay is actually on screen.
 *
 * It is decorative — aria-hidden, pointer-events-none — so screen readers get
 * the input's own label and clicks fall through to the input beneath.
 */

type Props = {
  /** Static lead-in, e.g. "Search for ". Never animated. */
  prefix: string;
  /** The words to cycle through, in order. */
  words: readonly string[];
  /** Positioning/typography, supplied by the input this sits over. */
  className?: string;
};

// Human typing rhythm: deleting is roughly twice as fast as typing (a
// backspace held down), and the finished word rests long enough to be read —
// about as long as it takes to say it.
const TYPE_MS = 80;
const DELETE_MS = 40;
const HOLD_MS = 1500;
const BETWEEN_MS = 400;

type Phase = "holding" | "typing" | "deleting";

export function TypewriterPlaceholder({ prefix, words, className }: Props) {
  const { text, animating } = useTypewriter(words);
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute truncate select-none ${className ?? ""}`}>
      {prefix}
      <span className="text-ink-500">{text}</span>
      {animating && <span className="tk-caret" />}
    </span>
  );
}

/**
 * The word currently on screen, one character at a time.
 *
 * Starts at the FIRST WORD IN FULL rather than at an empty string: the first
 * paint (and the server's) then shows a complete hint, and the loop enters at
 * the pause before deleting it. Starting empty would flash a bare "Search for"
 * on every page load.
 */
function useTypewriter(words: readonly string[]): { text: string; animating: boolean } {
  const [wordIndex, setWordIndex] = useState(0);
  const [len, setLen] = useState(() => words[0]?.length ?? 0);
  const [phase, setPhase] = useState<Phase>("holding");
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    if (reduced || words.length === 0) return;
    const word = words[wordIndex] ?? "";

    let delay = HOLD_MS;
    let next = () => setPhase("deleting");
    if (phase === "typing") {
      if (len < word.length) {
        delay = TYPE_MS;
        next = () => setLen(l => l + 1);
      }
      // A finished word falls straight through to "deleting" after the hold —
      // there is no separate holding step, or the pause would run twice.
    } else if (phase === "deleting") {
      if (len > 0) {
        delay = DELETE_MS;
        next = () => setLen(l => l - 1);
      } else {
        delay = BETWEEN_MS;
        next = () => {
          setWordIndex(i => (i + 1) % words.length);
          setPhase("typing");
        };
      }
    }

    const t = setTimeout(next, delay);
    return () => clearTimeout(t);
  }, [phase, len, wordIndex, words, reduced]);

  const word = words[wordIndex] ?? "";
  // Reduced motion keeps the hint but drops the movement: one whole word, no
  // caret, no cycling.
  return { text: reduced ? word : word.slice(0, len), animating: !reduced };
}

function usePrefersReducedMotion(): boolean {
  // Always false on the server and on the first client render, so the two
  // agree; a reader who asked for less motion loses it one frame later.
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}
