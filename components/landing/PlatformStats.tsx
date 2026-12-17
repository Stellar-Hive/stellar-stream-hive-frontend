"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { fetchPlatformStats, isApiConfigured } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { Card } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import type { PlatformStats } from "@/types";

/**
 * Platform-wide stats sourced from the indexer API. If the API is not
 * configured or unreachable, this shows an honest "not available yet" state
 * rather than fabricating numbers. This widget owns its own fetch/error/retry
 * state entirely — a failure here never touches the landing page's demo
 * simulator, which has no data dependency on this component.
 */
export function PlatformStats() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setIsLoading(true);
    setFailed(false);
    fetchPlatformStats()
      .then((result) => {
        if (cancelled) return;
        setStats(result);
        setFailed(result === null);
        if (result !== null) {
          setLastFetchedAt(Date.now());
        }
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(), [load]);

  if (isLoading && !stats) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted">
        <p>
          {isApiConfigured()
            ? "Platform stats are temporarily unavailable."
            : "Platform stats will appear here once the Stellar Stream Hive API is deployed."}
        </p>
        {isApiConfigured() && failed && (
          <button type="button" onClick={load} className="btn-secondary mt-4 px-3 py-1.5 text-xs">
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Streams created" value={formatNumber(stats.totalStreams)} />
        <StatCard label="Active streams" value={formatNumber(stats.totalActiveStreams)} />
        {/*
         * `total_streamed` from the API (/stats) sums raw base units across ALL
         * tokens, regardless of their decimal precision or symbol. Formatting it
         * as 7-decimal XLM would be wrong whenever non-XLM tokens are present.
         * We display it as plain base units with an honest label so no misleading
         * token symbol or decimal conversion is applied.
         * See: stellar-stream-hive-api /stats endpoint docs for the wire format.
         */}
        <StatCard
          label="Total streamed (base units, all tokens)"
          value={formatNumber(BigInt(stats.totalStreamedBaseUnits))}
        />
      </div>
      <div className="mt-3 flex items-center justify-center gap-3 text-xs text-muted">
        {lastFetchedAt && <span>Snapshot updated {formatDistanceToNow(lastFetchedAt, { addSuffix: true })}</span>}
        {failed && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-danger">Refresh failed, showing last known snapshot.</span>
            <button type="button" onClick={load} className="font-medium text-accent hover:underline">
              Retry
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card className="text-center">
      <p className="mono-tabular text-3xl font-bold text-primary">{value}</p>
      <p className="mt-1 text-sm text-muted">{label}</p>
    </Card>
  );
}
