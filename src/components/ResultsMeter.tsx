interface ResultsMeterProps {
  available: number;
  unverified: number;
  taken: number;
  /** Every name on screen, answered or not: the empty rest of the bar is what is still being checked. */
  total: number;
}

/** The counters above it as one line: how the answered names split, and how much is left. */
const ResultsMeter = ({ available, unverified, taken, total }: ResultsMeterProps) => {
  const width = (n: number) => `${total > 0 ? (n / total) * 100 : 0}%`;
  return (
    <div className="mx-auto mb-6 mt-4 flex h-1.5 w-full max-w-md gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <span className="results-meter-part bg-[linear-gradient(90deg,hsl(var(--aurora-mint)),hsl(var(--available)))]" style={{ width: width(available) }} />
      <span className="results-meter-part bg-amber-500/80" style={{ width: width(unverified) }} />
      <span className="results-meter-part bg-muted-foreground/40" style={{ width: width(taken) }} />
    </div>
  );
};

export default ResultsMeter;
