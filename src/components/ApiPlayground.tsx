import { FormEvent, useState } from "react";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeBlock } from "@/components/CodeBlock";
import { API_BASE } from "@/lib/publicApi";

interface Answer {
  url: string;
  status: number | null;
  ms: number;
  body: string;
}

/** Runs one real request from the visitor's browser and shows the raw answer with its own timing. */
const ApiPlayground = () => {
  const [domain, setDomain] = useState("acmeforge.io");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);

  const run = async (e: FormEvent) => {
    e.preventDefault();
    const name = domain.trim().toLowerCase();
    if (!name || busy) return;
    const url = `${API_BASE}/check?domain=${encodeURIComponent(name)}`;
    setBusy(true);
    const started = performance.now();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const text = await res.text();
      let body = text;
      try {
        body = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // The rate rule in front of the API answers in plain text; show it as it came.
      }
      setAnswer({ url, status: res.status, ms: Math.round(performance.now() - started), body });
    } catch {
      // The edge refuses a burst without CORS headers, so the browser reports it as a network error.
      setAnswer({ url, status: null, ms: Math.round(performance.now() - started), body: "No answer. Either the network failed or more than 10 requests went out in 10 seconds. Wait a moment and run it again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="surface-card top-hairline p-5 sm:p-6">
      <form onSubmit={run} className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label htmlFor="api-domain" className="shrink-0 font-mono text-sm text-muted-foreground">
          GET /check?domain=
        </label>
        <Input
          id="api-domain"
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          placeholder="yourname.com"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="h-10 font-mono sm:max-w-xs"
        />
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          Run
        </Button>
        <p className="font-mono text-sm tabular-nums text-muted-foreground sm:ml-auto" role="status">
          {answer && (
            <>
              <span className={answer.status === 200 ? "text-available" : "text-warning"}>{answer.status ?? "failed"}</span>
              {" · "}
              {answer.ms} ms from your browser
            </>
          )}
        </p>
      </form>
      {answer && (
        <div className="mt-5 max-h-[26rem] overflow-y-auto rounded-2xl [scrollbar-width:thin]">
          <CodeBlock label={answer.url} language="json" code={answer.body} copyText={answer.body} />
        </div>
      )}
    </div>
  );
};

export default ApiPlayground;
