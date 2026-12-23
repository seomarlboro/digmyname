import { flushSync } from "react-dom";

/**
 * Switches the theme with the new one spreading in a circle from `origin`.
 * Browsers without View Transitions, and visitors who asked for less motion,
 * get the plain switch.
 */
export function revealTheme(origin: Element, apply: () => void) {
  const start = (document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }).startViewTransition;
  if (!start || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    apply();
    return;
  }
  const box = origin.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  start
    .call(document, () => flushSync(apply))
    .ready.then(() =>
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 450, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {
      /* transition skipped (tab hidden, another one started): the theme has switched anyway */
    });
}
