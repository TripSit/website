// Scroll-in animations (#285). They replaced the AOS library: an element with
// data-reveal="up", "left" or "right" fades in, moving that way, the first time it scrolls
// into view (as AOS's fade-up, fade-left and fade-right did). The CSS is in
// src/styles/tailwind.css. Nothing is hidden until this has run, so pages without JavaScript,
// and people who ask for less motion, see everything in place.

export const REVEAL_READY = "reveal-ready";
const WAITING = "[data-reveal]:not([data-revealed])";

// Starts watching the page; returns a function that stops. Pages that client-side navigation
// brings in later are watched too.
export function startScrollReveal(doc: Document = document): () => void {
  const view = doc.defaultView;
  if (
    !view ||
    typeof view.IntersectionObserver !== "function" ||
    view.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return () => {};
  }

  const shown = new view.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute("data-revealed", "");
        shown.unobserve(entry.target);
      }
    },
    // A little of the element in view, so even a short one at the end of a page gets there.
    { threshold: 0.1 },
  );
  const watch = () => {
    for (const element of doc.querySelectorAll(WAITING)) shown.observe(element);
  };
  const added = new view.MutationObserver(watch);

  watch();
  added.observe(doc.body, { childList: true, subtree: true });
  doc.documentElement.classList.add(REVEAL_READY);

  return () => {
    added.disconnect();
    shown.disconnect();
    doc.documentElement.classList.remove(REVEAL_READY);
  };
}
