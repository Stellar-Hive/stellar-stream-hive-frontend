"use client";

import { useState } from "react";
import { useAsync } from "@/hooks/useAsync";
import { fetchStreamById } from "@/lib/api";
import { fetchStreamOnChain, isStreamContractConfigured } from "@/lib/contracts";
import type { Stream } from "@/types";
import { useWallet } from "@/hooks/useWallet";

export interface UseStreamResult {
  stream: Stream | null;
  isLoading: boolean;
  error: string | null;
  /** True when the stream couldn't be found but the ID looks well-formed — likely still pending in the indexer. */
  pendingIndex: boolean;
  notConfigured: boolean;
  /** True when a background refresh failed but `stream` is still the last successful snapshot. */
  isStaleData: boolean;
  refetch: () => Promise<void>;
}

/** A canonical stream ID is a non-negative integer with no leading zeros (other than "0" itself). */
function looksLikeCanonicalId(id: string): boolean {
  return /^(0|[1-9]\d*)$/.test(id);
}

/** Sentinel error message used to distinguish "not indexed yet" from other failures. */
const NOT_FOUND_MESSAGE = "Stream not found.";

/**
 * Loads a single stream by id, preferring the indexer API (fast, includes
 * derived status) and falling back to a direct on-chain read when the API is
 * unavailable or doesn't know about the stream yet.
 */
export function useStream(id: string): UseStreamResult {
  const [notConfigured, setNotConfigured] = useState(false);

  const result = useAsync(
    async (isStale: () => boolean) => {
      setNotConfigured(false);
      const fromApi = await fetchStreamById(id);
      if (isStale()) return null;
      if (fromApi) {
        return fromApi;
      }

      if (!isStreamContractConfigured()) {
        setNotConfigured(true);
        return null;
      }

      const fromChain = await fetchStreamOnChain(id);
      if (isStale()) return null;
      if (!fromChain) {
        throw new Error(NOT_FOUND_MESSAGE);
      }
      return fromChain;
    },
    [id, publicKey]
  );

  // A well-formed numeric ID that simply hasn't shown up yet is most likely a
  // recently-created stream the indexer/on-chain read hasn't caught up with,
  // rather than a genuinely bad ID — surface that distinction to the UI.
  const pendingIndex = result.error === NOT_FOUND_MESSAGE && looksLikeCanonicalId(id);

  return {
    stream: result.data,
    isLoading: result.isLoading,
    error: result.error,
    pendingIndex,
    notConfigured,
    refetch: result.refetch,
  };
}
