const KEY = "chunk-reload-at";
const ONCE_PER_MS = 60_000;

/**
 * A deploy replaces every hashed file, so a tab opened before it asks for page
 * code that is gone, and React unmounts the whole site into a blank page. One
 * reload brings the new version; a second failure within a minute is a network
 * problem, and PageBoundary says so instead of reloading in a loop.
 */
export function reloadOnStaleChunk(reload: () => void = () => window.location.reload(), now: () => number = Date.now) {
  const onError = () => {
    try {
      if (now() - Number(sessionStorage.getItem(KEY) ?? 0) < ONCE_PER_MS) return;
      sessionStorage.setItem(KEY, String(now()));
    } catch {
      return; // No storage means no loop guard, so leave it to the boundary.
    }
    reload();
  };
  window.addEventListener("vite:preloadError", onError);
  return () => window.removeEventListener("vite:preloadError", onError);
}
