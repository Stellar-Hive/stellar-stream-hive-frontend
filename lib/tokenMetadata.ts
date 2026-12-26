/**
 * Token display metadata (symbol + decimals), kept free of the Stellar SDK so
 * it can be unit tested.
 *
 * Why this matters: a stream's `total_amount` is a raw integer in the token's
 * smallest unit. Rendering it with the wrong `decimals` shows a balance that is
 * off by a power of ten (a 6-decimal token such as USDC formatted as if it had
 * 7 decimals reads 10x too small), so decimals must come from the token
 * contract itself rather than being assumed.
 *
 * Symbols and decimals are supplied by an arbitrary token contract, so they are
 * treated as untrusted input: symbols are length-limited and stripped of
 * control/bidi characters, and decimals must be a small non-negative integer.
 */
import type { Stream, TokenInfo } from "@/types";

/** Largest decimals value the app supports (matches the create form's input). */
export const MAX_TOKEN_DECIMALS = 18;
export const MAX_SYMBOL_LENGTH = 12;

/** Raw metadata as read from a token contract; either field may be absent or garbage. */
export interface RawTokenMetadata {
  symbol: unknown;
  decimals: unknown;
}

/** Reads metadata from chain. Resolves null when the contract can't be read. */
export type TokenReader = (contractId: string) => Promise<RawTokenMetadata | null>;

/** Used when metadata can't be read. 7 is the Stellar-asset default, but it is only a guess. */
export function fallbackToken(contractId: string): TokenInfo {
  return { contractId, symbol: "TOKEN", decimals: 7 };
}

/**
 * Cleans a symbol from a token contract: drops control characters and Unicode
 * bidi/zero-width controls (which can be used to spoof what's displayed),
 * trims, and caps the length. Returns null when nothing usable remains.
 */
export function sanitizeSymbol(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Fixed-size on-chain storage (e.g. a byte32 symbol slot) is commonly
  // right-padded with NUL bytes or spaces up to its storage width; strip
  // control/bidi characters first, then trim that padding, before capping
  // the length, so a padded value like "USDC\u0000\u0000\u0000\u0000"
  // normalizes to "USDC" instead of being rejected or displayed with
  // trailing garbage.
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, "")
    .trim()
    .slice(0, MAX_SYMBOL_LENGTH)
    .trim();
  return cleaned === "" ? null : cleaned;
}

/** Accepts only integers in [0, MAX_TOKEN_DECIMALS]; bigint and numeric strings are tolerated. */
export function sanitizeDecimals(raw: unknown): number | null {
  let value: number;
  if (typeof raw === "number") value = raw;
  else if (typeof raw === "bigint") value = Number(raw);
  else if (typeof raw === "string" && /^\d+$/.test(raw)) value = Number(raw);
  else return null;
  return Number.isInteger(value) && value >= 0 && value <= MAX_TOKEN_DECIMALS ? value : null;
}

/**
 * Turns raw metadata into a `TokenInfo`. `detected` is true only when BOTH
 * fields were valid: a half-valid result falls back entirely, because pairing a
 * real symbol with guessed decimals would look trustworthy while being wrong.
 */
export function toTokenInfo(contractId: string, raw: RawTokenMetadata | null): { token: TokenInfo; detected: boolean } {
  const symbol = raw ? sanitizeSymbol(raw.symbol) : null;
  const decimals = raw ? sanitizeDecimals(raw.decimals) : null;
  if (symbol === null || decimals === null) return { token: fallbackToken(contractId), detected: false };
  return { token: { contractId, symbol, decimals }, detected: true };
}

/** Independently-tracked fields for a contract, used so a failed field doesn't discard a previously-known-good one. */
interface KnownFields {
  symbol?: string;
  decimals?: number;
}

/**
 * Like {@link toTokenInfo}, but merges in previously-known-good fields for
 * this contract: `symbol` and `decimals` are read independently, so if (say)
 * the symbol read fails on this attempt but decimals were read successfully
 * before (or on this same attempt), the known decimals are kept rather than
 * discarded in favor of the generic fallback. `detected` is true only when
 * both fields are known (freshly or from a prior successful read).
 */
function toTokenInfoWithKnownFields(
  contractId: string,
  raw: RawTokenMetadata | null,
  known: KnownFields
): { token: TokenInfo; detected: boolean; known: KnownFields } {
  const symbol = (raw ? sanitizeSymbol(raw.symbol) : null) ?? known.symbol ?? null;
  const decimals = (raw ? sanitizeDecimals(raw.decimals) : null) ?? known.decimals ?? null;
  const fallback = fallbackToken(contractId);
  return {
    token: { contractId, symbol: symbol ?? fallback.symbol, decimals: decimals ?? fallback.decimals },
    detected: symbol !== null && decimals !== null,
    known: { symbol: symbol ?? undefined, decimals: decimals ?? undefined },
  };
}

export interface TokenMetadataCache {
  /** Resolves display info for a token, never rejecting. */
  get(contractId: string): Promise<TokenInfo>;
  /** Like `get`, but also says whether the values were read from the contract. */
  lookup(contractId: string): Promise<{ token: TokenInfo; detected: boolean; failed?: boolean }>;
}

/**
 * How long a fallback/partial result is trusted before the cache will retry
 * the RPC read again. Without this, a token whose metadata briefly fails to
 * read (or only half-reads) would be re-fetched on literally every call,
 * which is wasteful; with no retry at all, it would get stuck showing the
 * fallback/partial result forever even after the contract becomes readable.
 */
export const FALLBACK_RETRY_INTERVAL_MS = 60_000;

/**
 * Caches successful lookups and shares in-flight ones, so a list of 50 streams
 * in the same token costs one pair of RPC reads rather than 50. A result that
 * isn't fully detected (fallback or partial) is cached too, but only for
 * `FALLBACK_RETRY_INTERVAL_MS` at a time, so it is retried periodically rather
 * than pinning the fallback for the whole session or hammering the RPC on
 * every call. `known` entries (e.g. native XLM) are answered without touching
 * the network. Independently-read fields (symbol, decimals) are tracked
 * separately, so a failed symbol read doesn't discard previously-known decimals.
 */
export function createTokenMetadataCache(read: TokenReader, known: Record<string, TokenInfo> = {}): TokenMetadataCache {
  const resolved = new Map<string, TokenInfo>();
  const knownFields = new Map<string, KnownFields>();
  const lastAttemptAt = new Map<string, number>();
  const inFlight = new Map<string, Promise<{ token: TokenInfo; detected: boolean; failed?: boolean }>>();

  async function lookup(contractId: string): Promise<{ token: TokenInfo; detected: boolean; failed?: boolean }> {
    const preset = known[contractId];
    if (preset) return { token: preset, detected: true };

    const cached = resolved.get(contractId);
    if (cached) return { token: cached, detected: true };

    const pending = inFlight.get(contractId);
    if (pending) return pending;

    const lastAttempt = lastAttemptAt.get(contractId);
    const fields = knownFields.get(contractId);
    if (lastAttempt !== undefined && Date.now() - lastAttempt < FALLBACK_RETRY_INTERVAL_MS && fields) {
      // Too soon to retry: return the best result we can build from
      // whatever fields were already known, without hitting the RPC again.
      const fallback = fallbackToken(contractId);
      return {
        token: {
          contractId,
          symbol: fields.symbol ?? fallback.symbol,
          decimals: fields.decimals ?? fallback.decimals,
        },
        detected: false,
      };
    }

    const request = (async () => {
      let raw: RawTokenMetadata | null = null;
      // `failed` means the read itself did not work (RPC error or nothing returned), as opposed
      // to the contract answering with missing or unusable fields.
      let failed = false;
      try {
        raw = await read(contractId);
        failed = raw === null;
      } catch {
        raw = null;
        failed = true;
      }
      const result = toTokenInfoWithKnownFields(contractId, raw, fields ?? {});
      lastAttemptAt.set(contractId, Date.now());
      if (result.detected) {
        resolved.set(contractId, result.token);
        knownFields.delete(contractId);
      } else {
        knownFields.set(contractId, result.known);
      }
      return { token: result.token, detected: result.detected, failed: !result.detected && failed };
    })().finally(() => inFlight.delete(contractId));

    inFlight.set(contractId, request);
    return request;
  }

  return {
    lookup,
    get: async (contractId) => (await lookup(contractId)).token,
  };
}

/**
 * Replaces each stream's placeholder token with real metadata. Streams that
 * share a token trigger a single lookup. Returns new objects; inputs are untouched.
 */
export async function enrichStreamTokens(
  streams: Stream[],
  getToken: (contractId: string) => Promise<TokenInfo>
): Promise<Stream[]> {
  const ids = Array.from(new Set(streams.map((s) => s.token.contractId)));
  const entries = await Promise.all(ids.map(async (id) => [id, await getToken(id)] as const));
  const byId = new Map(entries);
  return streams.map((s) => ({ ...s, token: byId.get(s.token.contractId) ?? s.token }));
}
