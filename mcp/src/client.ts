/**
 * HTTP client for the DigMyName public API: pacing, retries, short cache.
 *
 * Two limits stand in front of the API. The one a caller really meets is the
 * edge rule: more than 10 requests in 10 seconds from one address are refused
 * with 429 and `Retry-After`. An agent that fans out ("check these 20 names")
 * crosses it in a second, so requests are spaced here: a burst waits its turn
 * instead of failing.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryable = status === undefined || status >= 500,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ClientOptions {
  baseUrl: string;
  userAgent: string;
  /** Who the API counts, as refusals name them: this process's address, or one user of a hosted server. */
  countedAs?: string;
  cacheTtlMs?: number;
  maxRetries?: number;
  /** Per-attempt hang-guard. */
  requestTimeoutMs?: number;
  /** Ceiling for one call's attempts, not counting time spent waiting for a slot. */
  deadlineMs?: number;
  /** Requests started per window; below the edge rule's 10 so another client on the same address has room. */
  burst?: number;
  windowMs?: number;
  /** A call that would wait longer than this for its turn is refused at once. */
  maxQueueMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** One attempt. The API answers in well under this; past it the attempt is given up. */
export const REQUEST_TIMEOUT_MS = 1700;
/**
 * No new attempt starts later than this. It leaves room for one more attempt
 * after a timeout: the API goes on working on the question we stopped waiting
 * for, so the second time the answer is usually ready. Equal to the timeout
 * above, as it was until 1.3.1, it meant that a timeout was never retried.
 */
export const DEADLINE_MS = 3500;

const PRICING_TTL_MS = 6 * 60 * 60 * 1000;
const AGE_TTL_MS = 24 * 60 * 60 * 1000;
/** The edge rule asks for 10 s; anything much longer is not worth holding a conversation for. */
const MAX_RETRY_AFTER_MS = 15_000;

type Row = { uncertain?: boolean; price_unverified?: boolean; created?: string | null };

/**
 * Answers the API may replace on the very next call are not cached: an
 * uncertain verdict, a price still being confirmed, a registration date that
 * could not be read. A `/search` answer is cached as one unit, so one such row
 * keeps the batch out.
 */
export function isUnsettled(data: unknown): boolean {
  const d = data as { result?: Row; results?: Row[] } | null;
  const rows = [...(d?.result ? [d.result] : []), ...(Array.isArray(d?.results) ? d.results : [])];
  return rows.some((r) => r.uncertain === true || r.price_unverified === true || r.created === null);
}

/** What the API or the edge said, in words an agent can act on. */
async function errorFrom(res: Response, countedAs: string): Promise<ApiError> {
  const text = await res.text().catch(() => "");
  let body: { error?: string; hint?: string; message?: string; detail?: string; scope?: string } = {};
  try {
    body = JSON.parse(text);
  } catch {
    // The edge rule answers in plain text.
  }
  const retryAfter = Number(res.headers.get("retry-after"));
  const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined;

  if (res.status === 429) {
    if (body.scope === "shared") {
      // An allowance many people draw on: its owner says what is spent and what to do.
      const daily = body.error === "daily_quota";
      return new ApiError(`${body.detail ?? "A shared limit is reached."} ${body.hint ?? ""}`.trim(), 429, false, daily ? undefined : retryAfterMs);
    }
    if (body.error === "daily_quota") {
      return new ApiError(
        `Daily limit reached: 5,000 domains per ${countedAs} per UTC day. It resets at midnight UTC. Need more? hello@digmyname.com`,
        429,
        false,
      );
    }
    const wait = Math.ceil((retryAfterMs ?? 10_000) / 1000);
    return new ApiError(
      `Too many requests from this ${countedAs} (limit: 10 per 10 seconds, 60 per minute). Try again in ${wait} s.`,
      429,
      false,
      retryAfterMs ?? 10_000,
    );
  }
  if (body.error === "invalid_domain") return new ApiError(`Not a domain that can be checked. ${body.hint ?? ""}`.trim(), res.status, false);
  const detail = body.hint ?? body.message ?? body.error ?? "";
  return new ApiError(`DigMyName API error ${res.status}${detail ? `: ${detail}` : ""}`, res.status);
}

export function createClient(options: ClientOptions) {
  const {
    baseUrl,
    userAgent,
    countedAs = "IP address",
    cacheTtlMs = 30_000,
    maxRetries = 2,
    requestTimeoutMs = REQUEST_TIMEOUT_MS,
    deadlineMs = DEADLINE_MS,
    burst = 8,
    windowMs = 10_000,
    maxQueueMs = 45_000,
    now = Date.now,
    sleep = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  } = options;
  const doFetch = options.fetch ?? fetch;

  const cache = new Map<string, { value: unknown; expires: number }>();
  const inFlight = new Map<string, Promise<unknown>>();
  /** Start times handed out, oldest first; may lie in the future for queued calls. */
  let starts: number[] = [];
  let blockedUntil = 0;

  function nextStart(): number {
    const t = now();
    starts = starts.filter((s) => t - s < windowMs);
    const slot = starts.length >= burst ? starts[starts.length - burst] + windowMs : t;
    return Math.max(t, slot, blockedUntil);
  }

  async function takeSlot(): Promise<void> {
    const at = nextStart();
    const wait = at - now();
    if (wait > maxQueueMs) {
      throw new ApiError(
        `Too many checks queued at once (about ${Math.ceil(wait / 1000)} s of waiting). Ask in smaller batches; to test one name across extensions, a single search_domains call covers them all.`,
        429,
        false,
      );
    }
    starts.push(at);
    if (wait > 0) await sleep(wait);
    // A refusal that arrived meanwhile pauses everyone who has not started yet.
    while (blockedUntil > now()) await sleep(blockedUntil - now());
  }

  async function once(path: string): Promise<unknown> {
    let res: Response;
    try {
      res = await doFetch(`${baseUrl}${path}`, {
        headers: { accept: "application/json", "user-agent": userAgent },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      throw new ApiError(
        timedOut
          ? "DigMyName did not answer in time. Nothing is known about the name yet: ask again."
          : `Could not reach DigMyName: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok) throw await errorFrom(res, countedAs);
    return res.json();
  }

  async function load(path: string): Promise<unknown> {
    let waitedForLimit = false;
    await takeSlot();
    let startedAt = now();
    for (let attempt = 0; ; attempt++) {
      try {
        const data = await once(path);
        if (!isUnsettled(data)) {
          const ttl = path.startsWith("/registrars") ? PRICING_TTL_MS : path.startsWith("/age") ? AGE_TTL_MS : cacheTtlMs;
          cache.set(path, { value: data, expires: now() + ttl });
        }
        return data;
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        if (err.retryAfterMs !== undefined) {
          blockedUntil = Math.max(blockedUntil, now() + err.retryAfterMs);
          if (waitedForLimit || err.retryAfterMs > MAX_RETRY_AFTER_MS) throw err;
          waitedForLimit = true;
          await takeSlot();
          startedAt = now();
          continue;
        }
        const backoff = 300 * 2 ** attempt;
        if (!err.retryable || attempt >= maxRetries || now() - startedAt + backoff >= deadlineMs) throw err;
        await sleep(backoff);
        await takeSlot();
      }
    }
  }

  return {
    /** GET a path. Identical calls in flight share one request. */
    async get<T>(path: string): Promise<T> {
      const hit = cache.get(path);
      if (hit && hit.expires > now()) return hit.value as T;
      cache.delete(path);
      const running = inFlight.get(path);
      if (running) return running as Promise<T>;
      const request = load(path).finally(() => inFlight.delete(path));
      inFlight.set(path, request);
      return request as Promise<T>;
    },
    /** True when a request could start right now: optional lookups give way to real checks. */
    hasRoom(): boolean {
      return nextStart() <= now();
    },
  };
}

export type Client = ReturnType<typeof createClient>;
