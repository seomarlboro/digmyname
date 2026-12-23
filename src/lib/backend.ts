/**
 * Plain HTTP to the backend for everything an anonymous visitor needs: edge
 * functions and public tables. supabase-js (46 KB gzipped) used to sit in front
 * of the first paint for two `fetch` calls; it now loads only for accounts
 * (see hooks/useAuth.tsx), which is the one thing it is needed for.
 */

function config() {
  return {
    base: String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, ""),
    key: String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""),
  };
}

function authHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key };
  // A legacy anon key is itself the JWT; a publishable key must not be sent as a bearer.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return headers;
}

export interface FunctionResponse<T> {
  data: T | null;
  /** Set when the request failed, was aborted, or answered with an error status. */
  error: Error | null;
}

/** POST to an edge function. Never throws: a failure comes back as `error`. */
export async function invokeFunction<T>(name: string, options: { body: unknown; signal?: AbortSignal }): Promise<FunctionResponse<T>> {
  const { base, key } = config();
  try {
    const res = await fetch(`${base}/functions/v1/${name}`, {
      method: "POST",
      headers: { ...authHeaders(key), "Content-Type": "application/json" },
      body: JSON.stringify(options.body),
      signal: options.signal,
    });
    if (!res.ok) return { data: null, error: new Error(`${name} answered ${res.status}`) };
    return { data: (await res.json()) as T, error: null };
  } catch (err) {
    return { data: null, error: err instanceof Error ? err : new Error(String(err)) };
  }
}

/** Rows of a public table. `params` are PostgREST query parameters. Throws, as react-query expects. */
export async function selectRows<T>(table: string, params: Record<string, string>): Promise<T[]> {
  const { base, key } = config();
  const res = await fetch(`${base}/rest/v1/${table}?${new URLSearchParams(params)}`, {
    headers: { ...authHeaders(key), accept: "application/json" },
  });
  if (!res.ok) throw new Error(`${table} answered ${res.status}`);
  return (await res.json()) as T[];
}
