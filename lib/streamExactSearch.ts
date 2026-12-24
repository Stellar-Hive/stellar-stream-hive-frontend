import type { Stream } from "@/types";

export function searchStreamsWithExactId(streams: readonly Stream[], query: string): Stream[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return [...streams];
  }

  const exact: Stream[] = [];
  const partial: Stream[] = [];

  for (const s of streams) {
    if (s.id.toLowerCase() === needle) {
      exact.push(s);
    } else if ([s.id, s.sender, s.recipient].some((field) => field.toLowerCase().includes(needle))) {
      partial.push(s);
    }
  }

  return [...exact, ...partial];
}
