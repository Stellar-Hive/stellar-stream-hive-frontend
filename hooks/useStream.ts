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
  notConfigured: boolean;
  /** True when a background refresh failed but `stream` is still the last successful snapshot. */
  isStaleData: boolean;
  refetch: () => Promise<void>;
}

/** A background tab doesn't refetch; once visible again, data older than this triggers one refetch. */
const STALE_MS = 30_000;

/**
 * Loads a single stream by id, preferring the indexer API (fast, includes
 * derived status) and falling back to a direct on-chain read when the API is
 * unavailable or doesn't know about the stream yet.
 */
export function useStream(id: string): UseStreamResult {
  const [notConfigured, setNotConfigured] = useState(false);
  // The connected wallet's address determines which role-dependent controls
  // (withdraw/cancel) are eligible. When it changes — e.g. the user switches
  // Freighter accounts, going from sender to recipient on the same stream —
  // re-run the fetch so role-dependent UI isn't left stale.
  const { publicKey } = useWallet();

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
        throw new Error("Stream not found.");
      }
      return fromChain;
    },
    [id, publicKey]
  );

  return {
    stream: result.data,
    isLoading: result.isLoading,
    error: result.error,
    notConfigured,
    isStaleData: result.isStaleData,
    refetch: result.refetch,
  };
}
