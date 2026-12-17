import { describe, expect, it, vi } from "vitest";
import {
  createTokenMetadataCache,
  FALLBACK_RETRY_INTERVAL_MS,
  MAX_TOKEN_DECIMALS,
  sanitizeDecimals,
  sanitizeSymbol,
} from "./tokenMetadata";

describe("sanitizeSymbol", () => {
  it("trims NUL-byte padding from a fixed-size on-chain slot", () => {
    expect(sanitizeSymbol("USDC\u0000\u0000\u0000\u0000")).toBe("USDC");
  });

  it("trims surrounding whitespace padding", () => {
    expect(sanitizeSymbol("  USDC  ")).toBe("USDC");
  });

  it("falls back to null when the padded value is empty after trimming", () => {
    expect(sanitizeSymbol("   \u0000\u0000   ")).toBeNull();
  });

  it("trims whitespace left exposed right at the length cap", () => {
    // 12 real chars of padding/whitespace followed by more content beyond
    // the cap: slicing to MAX_SYMBOL_LENGTH must not leave a trailing space.
    expect(sanitizeSymbol("ABCDEFGHIJK TOKEN")).toBe("ABCDEFGHIJK");
  });
});

describe("createTokenMetadataCache", () => {
  it("keeps previously-known decimals when a later symbol read fails", async () => {
    let call = 0;
    const read = vi.fn(async () => {
      call++;
      // First read: both fields good. Second read: symbol becomes unreadable.
      return call === 1 ? { symbol: "USDC", decimals: 6 } : { symbol: undefined, decimals: 6 };
    });
    const cache = createTokenMetadataCache(read);

    const first = await cache.lookup("C_TOKEN");
    expect(first).toEqual({ token: { contractId: "C_TOKEN", symbol: "USDC", decimals: 6 }, detected: true });

    // Force past the retry window so the second lookup re-reads instead of
    // reusing the cached fallback-retry result.
    vi.useFakeTimers();
    vi.advanceTimersByTime(FALLBACK_RETRY_INTERVAL_MS + 1);
    const second = await cache.lookup("C_TOKEN");
    vi.useRealTimers();

    // Symbol read failed, but decimals (6) must be preserved, not reset to
    // the generic fallback's 7.
    expect(second.token.decimals).toBe(6);
    expect(second.detected).toBe(false);
  });

  it("retries a failed read only after the fallback retry interval elapses", async () => {
    const read = vi.fn(async () => null);
    const cache = createTokenMetadataCache(read);

    vi.useFakeTimers();
    await cache.lookup("C_TOKEN");
    expect(read).toHaveBeenCalledTimes(1);

    // Still within the retry window: no second RPC call.
    vi.advanceTimersByTime(FALLBACK_RETRY_INTERVAL_MS / 2);
    await cache.lookup("C_TOKEN");
    expect(read).toHaveBeenCalledTimes(1);

    // Past the retry window: the cache retries.
    vi.advanceTimersByTime(FALLBACK_RETRY_INTERVAL_MS);
    await cache.lookup("C_TOKEN");
    expect(read).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe("sanitizeDecimals", () => {
  it("accepts a plain number", () => {
    expect(sanitizeDecimals(7)).toBe(7);
  });

  it("tolerates a bigint", () => {
    expect(sanitizeDecimals(7n)).toBe(7);
  });

  it("tolerates a numeric string", () => {
    expect(sanitizeDecimals("7")).toBe(7);
  });

  it("tolerates a zero-padded numeric string", () => {
    expect(sanitizeDecimals("07")).toBe(7);
  });

  it("rejects a negative numeric string", () => {
    expect(sanitizeDecimals("-1")).toBeNull();
  });

  it("rejects a negative number", () => {
    expect(sanitizeDecimals(-1)).toBeNull();
  });

  it("rejects a negative bigint", () => {
    expect(sanitizeDecimals(-1n)).toBeNull();
  });

  it("rejects values above the supported maximum", () => {
    expect(sanitizeDecimals(MAX_TOKEN_DECIMALS + 1)).toBeNull();
  });

  it("accepts the supported maximum", () => {
    expect(sanitizeDecimals(MAX_TOKEN_DECIMALS)).toBe(MAX_TOKEN_DECIMALS);
  });

  it("rejects non-integer numbers", () => {
    expect(sanitizeDecimals(7.5)).toBeNull();
  });

  it("rejects non-numeric strings", () => {
    expect(sanitizeDecimals("abc")).toBeNull();
    expect(sanitizeDecimals("7.5")).toBeNull();
    expect(sanitizeDecimals("")).toBeNull();
  });

  it("rejects other types", () => {
    expect(sanitizeDecimals(null)).toBeNull();
    expect(sanitizeDecimals(undefined)).toBeNull();
    expect(sanitizeDecimals(true)).toBeNull();
    expect(sanitizeDecimals({})).toBeNull();
  });
});
