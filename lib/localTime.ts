/**
 * Daylight-saving checks for a `datetime-local` value (YYYY-MM-DDTHH:mm, no zone).
 *
 * - `nonexistent`: the clocks skipped that wall time (spring forward). `new Date()` would
 *   silently move it an hour later.
 * - `ambiguous`: the wall time happened twice (fall back). `new Date()` silently picks one.
 *
 * Only one-hour shifts are handled; zones with a 30-minute shift are not detected.
 */

const HOUR_MS = 3_600_000;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** The local wall-clock time of `date` as a datetime-local value. */
export function toWallTime(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export type LocalTimeCheck =
  | { kind: "ok" }
  | { kind: "nonexistent" }
  | { kind: "ambiguous"; first: Date; second: Date };

export function checkLocalTime(value: string): LocalTimeCheck {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return { kind: "ok" };
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
  const t = new Date(year, month - 1, day, hour, minute);
  if (toWallTime(t) !== value) return { kind: "nonexistent" };
  for (const other of [new Date(t.getTime() + HOUR_MS), new Date(t.getTime() - HOUR_MS)]) {
    if (toWallTime(other) === value) {
      return other.getTime() < t.getTime() ? { kind: "ambiguous", first: other, second: t } : { kind: "ambiguous", first: t, second: other };
    }
  }
  return { kind: "ok" };
}

/** The two instants a date's wall time can mean, or null when it is unambiguous. */
export function ambiguousInstants(date: Date): { first: Date; second: Date } | null {
  const check = checkLocalTime(toWallTime(date));
  return check.kind === "ambiguous" ? { first: check.first, second: check.second } : null;
}
