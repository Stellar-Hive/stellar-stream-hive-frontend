export const MAX_RETRY_AFTER_MS = 60_000;

export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now(),
  maxMs: number = MAX_RETRY_AFTER_MS
): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (!trimmed) {
    return null;
  }

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) {
      return null;
    }
    return Math.min(seconds * 1000, maxMs);
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isFinite(parsedDate)) {
    return null;
  }
  const delta = Math.max(0, parsedDate - nowMs);
  return Math.min(delta, maxMs);
}
