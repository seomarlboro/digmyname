import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import {
  BADGE_GAP,
  BADGE_HEIGHT,
  DIRECTORY_BADGES,
  badgeRel,
  badgeWidth,
  lapRepeats,
  type DirectoryBadge,
} from "@/lib/directoryBadges";

const PIXELS_PER_SECOND = 32;

/**
 * "Featured on" row: directory badges drifting left, faded at both edges.
 *
 * The images come from the directories' own servers, so none is requested until
 * the footer is about to be seen. The row stops under the pointer or keyboard
 * focus, and for visitors who asked for less motion it is a plain wrapped list.
 */
interface BadgeMarqueeProps {
  badges?: DirectoryBadge[];
  label?: string;
  /** Drift right instead of left, so two rows do not move as one block. */
  reverse?: boolean;
}

const BadgeMarquee = ({ badges = DIRECTORY_BADGES, label = "Featured on", reverse = false }: BadgeMarqueeProps) => {
  const { resolvedTheme } = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNear(true);
        io.disconnect();
      },
      { rootMargin: "300px" },
    );
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);

  const repeats = lapRepeats(badges);
  const lap = repeats * badges.reduce((sum, b) => sum + badgeWidth(b) + BADGE_GAP, 0);

  // Only the first run of the list is real; the rest fill the lap and are hidden from assistive tech and the tab order.
  const run = (key: string, copy: boolean) => (
    <ul
      key={key}
      aria-hidden={copy || undefined}
      className={`flex shrink-0 motion-reduce:flex-wrap motion-reduce:gap-y-3 ${copy ? "motion-reduce:hidden" : "motion-reduce:shrink"}`}
    >
      {badges.map((b) => (
        <li key={b.href} style={{ width: badgeWidth(b), height: BADGE_HEIGHT, marginRight: BADGE_GAP }}>
          <a
            href={b.href}
            target="_blank"
            rel={copy ? "nofollow noopener noreferrer" : badgeRel(b)}
            tabIndex={copy ? -1 : undefined}
            aria-label={b.name}
            className="block h-full opacity-80 transition-opacity hover:opacity-100 focus-visible:opacity-100"
          >
            {near && (
              <img
                src={resolvedTheme === "light" ? b.light : b.dark}
                alt=""
                width={badgeWidth(b)}
                height={BADGE_HEIGHT}
                decoding="async"
                className={`block h-full w-full object-contain ${b.plate ? "rounded-md bg-white" : ""}`}
              />
            )}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <section aria-label={label} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
      <span aria-hidden="true" className="shrink-0 text-sm text-muted-foreground sm:w-20">{label}</span>
      <div
        ref={ref}
        className="group min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_64px,black_calc(100%-64px),transparent)] motion-reduce:[mask-image:none]"
      >
        <div
          className="flex w-max animate-marquee group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused] motion-reduce:w-auto motion-reduce:animate-none"
          style={{ animationDuration: `${Math.round(lap / PIXELS_PER_SECOND)}s`, animationDirection: reverse ? "reverse" : undefined }}
        >
          {Array.from({ length: repeats * 2 }, (_, i) => run(`run-${i}`, i > 0))}
        </div>
      </div>
    </section>
  );
};

export default BadgeMarquee;
