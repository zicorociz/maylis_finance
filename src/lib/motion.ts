import { useEffect, useState } from "react";

/** The behaviour behind src/motion.css that CSS cannot express on its own. */

const CARDS =
  ".card-surface, .metric-card, .period-card, .wealth-card, .account-mini, .add-account-tile, [data-reveal-item]";
const STAGGER_MS = 70;
const MAX_STAGGER = 5;

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Cards and marked sections fade in once, as they enter the screen; those arriving together
 * follow each other. Content is only hidden while this observer is alive to show it, so without
 * JavaScript, without IntersectionObserver or with reduced motion everything is simply there. */
export function startScrollReveal(): () => void {
  if (typeof IntersectionObserver === "undefined" || prefersReducedMotion()) return () => {};

  const seen = new WeakSet<Element>();
  const show = new IntersectionObserver(
    (entries) => {
      let order = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        show.unobserve(el);
        el.style.setProperty("--reveal-delay", `${Math.min(order++, MAX_STAGGER) * STAGGER_MS}ms`);
        el.dataset["reveal"] = "in";
      }
    },
    { rootMargin: "0px 0px -24px" },
  );

  function add(root: Element, onScreenToo: boolean) {
    const found = root.matches(CARDS) ? [root] : [...root.querySelectorAll(CARDS)];
    for (const el of found) {
      // Dialogs have their own entrance, and a card inside a card moves with it.
      if (seen.has(el) || !el.closest("main") || el.parentElement?.closest(CARDS)) continue;
      seen.add(el);
      if (!onScreenToo && el.getBoundingClientRect().top < window.innerHeight) continue;
      (el as HTMLElement).dataset["reveal"] = "wait";
      show.observe(el);
    }
  }

  // What the server already painted must not blink; only what is still below the fold waits.
  add(document.body, false);
  const inserted = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) if (node instanceof Element) add(node, true);
  });
  inserted.observe(document.body, { childList: true, subtree: true });
  const finished = (event: AnimationEvent) => {
    const el = event.target as HTMLElement;
    if (event.animationName === "reveal-in" && el.dataset["reveal"] === "in")
      el.dataset["reveal"] = "done";
  };
  document.addEventListener("animationend", finished);

  return () => {
    inserted.disconnect();
    show.disconnect();
    document.removeEventListener("animationend", finished);
    document
      .querySelectorAll('[data-reveal="wait"]')
      .forEach((el) => el.setAttribute("data-reveal", "done"));
  };
}

/** True once the page has left the top; used to give headers a background. */
export function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  return scrolled;
}
