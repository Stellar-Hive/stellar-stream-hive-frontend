import { describe, expect, it } from "vitest";
import { MAX_RETRY_AFTER_MS, parseRetryAfterMs } from "./retryAfterHint";

describe("parseRetryAfterMs", () => {
  it("parses integer seconds and clamps to MAX_RETRY_AFTER_MS", () => {
    expect(parseRetryAfterMs("5")).toBe(5_000);
    expect(parseRetryAfterMs("120")).toBe(MAX_RETRY_AFTER_MS);
  });

  it("parses HTTP-date values relative to nowMs", () => {
    const now = Date.UTC(2026, 5, 1, 12, 0, 0);
    const target = new Date(now + 12_000).toUTCString();
    expect(parseRetryAfterMs(target, now)).toBe(12_000);
  });

  it("returns null for missing or invalid headers", () => {
    expect(parseRetryAfterMs(null)).toBeNull();
    expect(parseRetryAfterMs("invalid-value")).toBeNull();
  });
});
