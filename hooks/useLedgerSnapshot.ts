"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLatestLedgerSnapshot, type LedgerSnapshot } from "@/lib/stellar";

/** How often the shared ledger snapshot re-syncs from Soroban RPC. */
export const RESYNC_MS = 30_000;

export interface LedgerSnapshotState {
  /** Latest ledger snapshot, or null until the first fetch resolves. */
  snapshot: LedgerSnapshot | null;
  /** True until the first fetch resolves (or while a simulated reference is absent). */
  isLoading: boolean;
  /** Error from the most recent fetch, if any. */
  error: Error | null;
  /** Timestamp (ms) of the last successful sync, or null if never synced. */
  lastSyncedAt: number | null;
}

export interface UseLedgerSnapshotOptions {
  /**
   * When provided, short-circuits network access entirely and uses this
   * snapshot as the reference (landing page demo).
   */
  simulatedReference?: LedgerSnapshot | null;
  /**
   * When false, performs exactly one initial fetch (no interval) so that
   * completed/cancelled streams still get a real reference.
   * Defaults to true.
   */
  enabled?: boolean;
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

// ---------------------------------------------------------------------------
// Module-level singleton: one in-flight fetch shared across all hook instances
// ---------------------------------------------------------------------------

type Subscriber = (snapshot: LedgerSnapshot | null, error: Error | null) => void;

/**
 * Module-level singleton state. All `useLedgerSnapshot` instances that need
 * real network data share one in-flight promise and one polling interval,
 * coalescing simultaneous reads so a page with N StreamCards costs exactly
 * one Soroban RPC call every RESYNC_MS rather than N.
 */
export function useLedgerSnapshot(options: UseLedgerSnapshotOptions = {}): LedgerSnapshotState {
  const { simulatedReference, enabled = true } = options;

  const hasSimulated = simulatedReference !== undefined && simulatedReference !== null;

  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(hasSimulated ? simulatedReference : null);
  const [isLoading, setIsLoading] = useState<boolean>(!hasSimulated);
  const [error, setError] = useState<Error | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(hasSimulated ? Date.now() : null);

  const mountedRef = useRef(true);

  const fetchSnapshot = useCallback(async () => {
    try {
      const snapshot = await fetchLatestLedgerSnapshot();
      if (!mountedRef.current) return;
      setSnapshot(snapshot);
      setError(null);
      setLastSyncedAt(Date.now());
    } catch (err) {
      if (!mountedRef.current) return;
      if (newSnapshot) {
        setSnapshot(newSnapshot);
        setLastSyncedAt(newSnapshot.timestampMs);
        setError(null);
      } else if (fetchError) {
        setError(fetchError);
      }
      setIsLoading(false);
    },
    []
  );

  useEffect(() => {
    mountedRef.current = true;

    // Simulated reference: no network access at all.
    if (hasSimulated) {
      setSnapshot(simulatedReference ?? null);
      setIsLoading(false);
      setError(null);
      setLastSyncedAt(simulatedReference?.timestampMs ?? Date.now());
      return () => {
        mountedRef.current = false;
      };
    }

    // Subscribe to broadcast updates.
    shared.subscribers.add(handleUpdate);

    // Deliver the already-resolved snapshot immediately so late-mounting
    // components (e.g. a stream that renders after the first fetch completes)
    // don't flash a spurious loading state.
    if (shared.lastSnapshot) {
      setSnapshot(shared.lastSnapshot);
      setLastSyncedAt(shared.lastSnapshot.timestampMs);
      setError(null);
      setIsLoading(false);
    } else if (!shared.initialLoading) {
      // Initial fetch completed but produced an error; surface it.
      setError(shared.lastError);
      setIsLoading(false);
    }

    // Always perform at least one fetch (even when disabled) so completed or
    // cancelled streams get a real reference rather than a fabricated zero.
    // The polling loop also emits to this subscriber, so a one-shot fetch for
    // the disabled case is handled by joining the shared singleton fetch.
    if (enabled) {
      startPolling();
    } else {
      // Disabled: trigger a one-shot fetch only when no data is available yet.
      if (!shared.lastSnapshot && !shared.inFlight) {
        void runFetch();
      }
    }

    return () => {
      mountedRef.current = false;
      shared.subscribers.delete(handleUpdate);
      if (enabled) stopPolling();
    };
  }, [hasSimulated, simulatedReference, enabled, handleUpdate]);

  return { snapshot, isLoading, error, lastSyncedAt };
}

export default useLedgerSnapshot;
