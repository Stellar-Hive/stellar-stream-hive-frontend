import { describe, expect, it } from "vitest";
import { formatConfirmationTimestamp } from "./operationTimestamp";

describe("formatConfirmationTimestamp", () => {
  it("formats a valid confirmation timestamp in UTC", () => {
    const ts = Date.UTC(2026, 5, 10, 14, 22, 5);
    expect(formatConfirmationTimestamp(ts)).toBe("Entered confirmation at 2026-06-10 14:22:05 UTC");
  });

  it("falls back for invalid timestamps", () => {
    expect(formatConfirmationTimestamp(0)).toBe("Entered confirmation just now");
  });
});
