/**
 * Tells the card under the cursor where the cursor is (`--px`, `--py`), so its
 * edge lights up there (`.card-hover::before` in index.css). One passive
 * listener for the whole page, at most one write per frame, and none at all on
 * touch screens — a results page has 50 cards and must not have 50 listeners.
 */
export function initPointerGlow() {
  if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
  let last: PointerEvent | null = null;
  let frame = 0;
  const paint = () => {
    frame = 0;
    const card = last?.target instanceof Element ? last.target.closest<HTMLElement>(".card-hover") : null;
    if (!card || !last) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty("--px", `${Math.round(last.clientX - box.left)}px`);
    card.style.setProperty("--py", `${Math.round(last.clientY - box.top)}px`);
  };
  document.addEventListener(
    "pointermove",
    (e) => {
      last = e;
      if (!frame) frame = requestAnimationFrame(paint);
    },
    { passive: true },
  );
}
