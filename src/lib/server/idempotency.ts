/**
 * Lightweight 24-hour idempotency key store (in-memory per server instance).
 * Routes also rely on natural document IDs where available.
 */

const TTL_MS = 24 * 60 * 60 * 1_000;
const MAX_KEYS = 2_000;

const seenKeys = new Map<string, { expiresAt: number; payload: unknown }>();

function prune(now: number): void {
  for (const [k, v] of seenKeys) {
    if (v.expiresAt <= now) seenKeys.delete(k);
  }
  while (seenKeys.size > MAX_KEYS) {
    const oldest = seenKeys.keys().next().value;
    if (oldest === undefined) break;
    seenKeys.delete(oldest);
  }
}

export function extractIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get("Idempotency-Key") || request.headers.get("idempotency-key");
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return null;
  return trimmed;
}

export function getIdempotentResponse(scope: string, key: string | null): unknown | undefined {
  if (!key) return undefined;
  const now = Date.now();
  prune(now);
  const entry = seenKeys.get(`${scope}:${key}`);
  if (!entry || entry.expiresAt <= now) return undefined;
  return entry.payload;
}

export function storeIdempotentResponse(scope: string, key: string | null, payload: unknown): void {
  if (!key) return;
  const now = Date.now();
  seenKeys.set(`${scope}:${key}`, { expiresAt: now + TTL_MS, payload });
  prune(now);
}
