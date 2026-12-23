import { useState } from "react";
import { Check, HelpCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { baseVerdict, type DnsSignal, type RegistrySignal, type Verdict } from "@/lib/verdict";

const REGISTRY: { value: RegistrySignal; label: string }[] = [
  { value: "registered", label: "Registered" },
  { value: "free", label: "Not found" },
  { value: "silent", label: "No answer" },
];
const DNS: { value: DnsSignal; label: string }[] = [
  { value: "records", label: "Has records" },
  { value: "none", label: "No such name" },
  { value: "silent", label: "No answer" },
];

const OUTCOME: Record<Verdict, { label: string; icon: typeof Check; tone: string; line: string }> = {
  available: { label: "Available", icon: Check, tone: "text-available", line: "stroke-available" },
  taken: { label: "Taken", icon: X, tone: "text-taken", line: "stroke-taken" },
  unverified: { label: "Unverified", icon: HelpCircle, tone: "text-warning", line: "stroke-warning" },
};

function reason(registry: RegistrySignal, dns: DnsSignal): string {
  if (registry === "registered") return "The registry holds a registration. Nothing else can overrule it.";
  if (dns === "records") return "The name works in DNS, so somebody has it, whatever the registry lookup says.";
  if (registry === "free" && dns === "none") return "Both sources agree that nobody has it. Only then do we say so.";
  return "Half an answer is not an answer. We ask one more source, and if that does not settle it either, the card says Unverified.";
}

const Choice = <T extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) => (
  <fieldset className="min-w-0">
    <legend className="table-head mb-3">{title}</legend>
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
            o.value === value
              ? "border-aurora/60 bg-aurora/15 text-foreground"
              : "border-border text-muted-foreground hover:border-aurora/40 hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  </fieldset>
);

/** "What would you say?": the visitor sets what the two sources answer and sees our verdict. */
const VerdictLab = () => {
  const [registry, setRegistry] = useState<RegistrySignal>("free");
  const [dns, setDns] = useState<DnsSignal>("silent");
  const verdict = baseVerdict(registry, dns);
  const { label, icon: Icon, tone, line } = OUTCOME[verdict];

  return (
    <div className="surface-card top-hairline grid items-center gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_9rem_1fr] lg:gap-6">
      <div className="space-y-8">
        <Choice<RegistrySignal> title="The registry says" options={REGISTRY} value={registry} onChange={setRegistry} />
        <Choice<DnsSignal> title="DNS says" options={DNS} value={dns} onChange={setDns} />
      </div>
      <svg viewBox="0 0 144 160" className="hidden h-40 w-full lg:block" fill="none" aria-hidden="true">
        {["M0 36 C72 36 72 80 144 80", "M0 124 C72 124 72 80 144 80"].map((d) => (
          <g key={d}>
            <path d={d} className={cn("opacity-30 transition-[stroke] duration-300", line)} strokeWidth="1.5" />
            <path d={d} className={cn("verdict-flow transition-[stroke] duration-300", line)} strokeWidth="2" strokeLinecap="round" />
          </g>
        ))}
      </svg>
      <div role="status" className="min-h-[8.5rem]">
        <p className={cn("flex items-center gap-3 font-display text-3xl font-bold tracking-tight", tone)}>
          <Icon className="h-7 w-7 shrink-0" />
          {label}
        </p>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">{reason(registry, dns)}</p>
      </div>
    </div>
  );
};

export default VerdictLab;
