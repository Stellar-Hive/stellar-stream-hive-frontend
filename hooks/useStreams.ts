"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { fetchStreamsByRecipient, fetchStreamsBySender, isApiConfigured } from "@/lib/api";
import type { Stream } from "@/types";

export type StreamRole = "sender" | "recipient";

export interface UseStreamsResult {
  streams: Stream[];
  isLoading: boolean;
  isPaused: boolean;
  refreshError: string | null;
  /** True while a refetch runs after the first load; existing rows stay visible. */
  isRefreshing: boolean;
  error: string | null;
  apiConfigured: boolean;
  /** Time (ms) of the last successful fetch for the current address and role, or null if none yet. */
  lastUpdatedAt: number | null;
  refetch: () => Promise<void>;
}

/** A background tab doesn't refetch; once visible again, data older than this triggers one refetch. */
const STALE_MS = 30_000;


export function useStreams(address: string | null, role: StreamRole): UseStreamsResult {
  const [streams, setStreams] = useState<Stream[]>([]);
  const [isLoading, setLoading] = useState(Boolean(address));
  const [isRefreshing, setRefreshing] = useState(false);
  const [isPaused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setUpdated] = useState<number | null>(null);
  const refresh = useRef<() => Promise<void>>(async () => {});
  const refetch = useCallback(() => refresh.current(), []);

  useEffect(() => {
    let active = true;
    let last: number | null = null;
    let pending: Promise<void> | null = null;
    setStreams([]);
    setError(null);
    setUpdated(null);
    setLoading(false);
    setRefreshing(false);
    setPaused(!navigator.onLine);

    function load(): Promise<void> {
      if (!address || !active || !navigator.onLine) return Promise.resolve();
      if (pending) return pending;
      const fetchList = role === "sender" ? fetchStreamsBySender : fetchStreamsByRecipient;
      const wallet = address;
      setLoading(last === null);
      setRefreshing(last !== null);
      setError(null);
      pending = Promise.resolve().then(() => fetchList(wallet)).then(rows => {
        if (!active) return;
        last = Date.now();
        setUpdated(last);
        setStreams(rows);
      }).catch(err => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load streams.");
      }).finally(() => {
        pending = null;
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
      return pending;
    }

    function visible() {
      if (document.visibilityState === "visible" && (last === null || Date.now() - last >= STALE_MS)) {
        void load();
      }
    }
    function offline() { setPaused(true); }
    function online() {
      setPaused(false);
      void load();
    }
    refresh.current = load;
    void load();
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [address, role]);

  return {
    streams, isLoading, isRefreshing, isPaused, lastUpdatedAt, refetch,
    error: lastUpdatedAt === null ? error : null,
    refreshError: lastUpdatedAt === null ? null : error,
    apiConfigured: isApiConfigured(),
  };
}
