"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@/hooks/useWallet";
import { useStreamListPage } from "@/hooks/useStreamListPage";
import { StreamCard } from "@/components/stream/StreamCard";
import { StreamFilterBar } from "@/components/stream/StreamFilterBar";
import { RefreshButton } from "@/components/stream/RefreshButton";
import { TotalWithdrawable } from "@/components/stream/TotalWithdrawable";
import { CardSkeletonGrid } from "@/components/ui/CardSkeleton";
import { CopyButton } from "@/components/ui/CopyButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Spinner } from "@/components/ui/Spinner";
import {
  countByFilter,
  filterStreams,
  parseStreamListParams,
  searchStreams,
  sortStreams,
  streamListParamsToSearchParams,
  type StreamFilter,
  type StreamSort,
} from "@/lib/streamList";
import { ConnectButton } from "@/components/wallet/ConnectButton";
import { fetchWithdrawableOnChain, withdrawOnChain, ContractNotConfiguredError } from "@/lib/contracts";
import { describeFreighterError } from "@/lib/freighter";
import { formatTokenAmount, shortenAddress, stellarExpertTxUrl } from "@/lib/format";
import { STELLAR_EXPERT_NETWORK } from "@/lib/stellar";
import type { Stream, TokenInfo } from "@/types";

interface WithdrawAllResult {
  streamId: string;
  hash: string | null;
  error: string | null;
}

interface WithdrawQuote {
  stream: Stream;
  amount: bigint;
}

export default function ReceivingPage() {
  const wallet = useWallet();
  const pathname = usePathname();
  const router = useRouter();
  const {
    streams,
    isLoading,
    error,
    apiConfigured,
    lastUpdatedAt,
    refetch,
    refreshError,
    isPaused,
    filter,
    setFilter,
    query,
    setQuery,
    sort,
    setSort,
    counts,
    visibleStreams,
  } = useStreamListPage(wallet.publicKey, "recipient");
  const [withdrawAllStatus, setWithdrawAllStatus] = useState<"idle" | "running" | "done">("idle");
  const [withdrawAllResults, setWithdrawAllResults] = useState<WithdrawAllResult[]>([]);
  const [selectedTokenIds, setSelectedTokenIds] = useState<Set<string>>(new Set());
  const [pendingQuotes, setPendingQuotes] = useState<WithdrawQuote[] | null>(null);
  const [isQuoting, setIsQuoting] = useState(false);
  const cancelRequestedRef = useRef(false);

  useEffect(() => {
    const search = streamListParamsToSearchParams({ filter, query, sort }).toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  }, [filter, query, sort, pathname, router]);

  function clearFilters() {
    setFilter("all");
    setQuery("");
  }

  if (!wallet.isConnected) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6">
        <h1 className="text-2xl font-bold">Streams you&apos;re receiving</h1>
        <p className="mx-auto mt-3 max-w-sm text-muted">
          Connect your wallet to see streams where you&apos;re the recipient.
        </p>
        <div className="mt-6 flex justify-center">
          <ConnectButton />
        </div>
      </div>
    );
  }

  // Completed streams may still hold an unclaimed remainder, and a cancelled
  // stream's frozen share can also be unclaimed; both are still withdrawable
  // on-chain even though streaming itself has stopped. The on-chain re-check
  // below (fetchWithdrawableOnChain) naturally skips any stream with nothing
  // left to withdraw.
  const withdrawableStreams = streams.filter(
    (s) => s.status === "active" || s.status === "cliff" || s.status === "completed" || s.status === "cancelled"
  );

  // Issue #468: when more than one token is present among withdrawable
  // streams, let the user narrow "Withdraw All" down to a subset of tokens
  // so the claimable summary reflects only what they're about to withdraw.
  const availableTokens = useMemo(() => {
    const byContract = new Map<string, TokenInfo>();
    for (const s of withdrawableStreams) byContract.set(s.token.contractId, s.token);
    return [...byContract.values()];
  }, [withdrawableStreams]);

  const tokenFilteredStreams =
    selectedTokenIds.size === 0
      ? withdrawableStreams
      : withdrawableStreams.filter((s) => selectedTokenIds.has(s.token.contractId));

  function toggleToken(contractId: string) {
    setSelectedTokenIds((prev) => {
      const next = new Set(prev);
      if (next.has(contractId)) next.delete(contractId);
      else next.add(contractId);
      return next;
    });
  }

  // Issue #469: before any wallet prompts go out, quote the current
  // on-chain withdrawable amount for every eligible stream so the user can
  // see per-stream and per-token totals and confirm before signing anything.
  async function startWithdrawAll(streamsToProcess: Stream[]) {
    setIsQuoting(true);
    const quotes: WithdrawQuote[] = [];
    for (const stream of streamsToProcess) {
      try {
        const amount = await fetchWithdrawableOnChain(stream.id);
        if (amount > 0n) quotes.push({ stream, amount });
      } catch {
        // Skip streams we can't quote; the real withdraw step will surface the error.
        quotes.push({ stream, amount: 0n });
      }
    }
    setIsQuoting(false);
    setPendingQuotes(quotes);
  }

  function cancelQuote() {
    setPendingQuotes(null);
  }

  // Issue #470: the sequential signature loop checks cancelRequestedRef
  // between each wallet prompt, so the user can stop midway. Results
  // gathered before stopping stay visible, and any stream not yet
  // processed remains available for a later withdrawal.
  async function confirmWithdrawAll() {
    if (!pendingQuotes) return;
    const quotes = pendingQuotes;
    setPendingQuotes(null);
    cancelRequestedRef.current = false;
    setWithdrawAllStatus("running");
    setWithdrawAllResults([]);
    const results: WithdrawAllResult[] = [];
    for (const { stream } of quotes) {
      if (cancelRequestedRef.current) break;
      try {
        const amount = await fetchWithdrawableOnChain(stream.id);
        if (amount > 0n && wallet.publicKey) {
          const { hash } = await withdrawOnChain({ streamId: stream.id, recipient: wallet.publicKey, amount });
          results.push({ streamId: stream.id, hash, error: null });
        }
      } catch (err) {
        const message = err instanceof ContractNotConfiguredError ? err.message : describeFreighterError(err);
        results.push({ streamId: stream.id, hash: null, error: message });
      }
    }
    // Results are committed to state before the refetch below, and nothing
    // in the refresh path (triggered here, by the manual Refresh button, or
    // by the background stale-tab refetch in useStreams) touches
    // withdrawAllResults/withdrawAllStatus, so the panel stays on screen
    // while the list updates. A failed refetch shouldn't erase a
    // already-reported withdraw outcome, so it's isolated in its own catch.
    setWithdrawAllResults(results);
    setWithdrawAllStatus("done");
    try {
      await refetch();
    } catch {
      // Swallow: the withdraw-all outcome above is still valid and shown;
      // the list will pick up the latest state on the next successful refresh.
    }
  }

  function stopWithdrawAll() {
    cancelRequestedRef.current = true;
  }

  // Issue #471: retry only the streams whose previous attempt failed (no
  // hash). A fresh on-chain withdrawable read is quoted for those streams
  // only; anything that already succeeded is left untouched.
  function retryFailed() {
    const failedIds = new Set(withdrawAllResults.filter((r) => r.error).map((r) => r.streamId));
    const streamsToRetry = withdrawableStreams.filter((s) => failedIds.has(s.id));
    if (streamsToRetry.length > 0) void startWithdrawAll(streamsToRetry);
  }

  const failedCount = withdrawAllResults.filter((r) => r.error).length;
  const quoteTotalsByToken = useMemo(() => {
    if (!pendingQuotes) return [];
    const totals = new Map<string, { token: TokenInfo; amount: bigint }>();
    for (const { stream, amount } of pendingQuotes) {
      const previous = totals.get(stream.token.contractId);
      totals.set(stream.token.contractId, {
        token: stream.token,
        amount: (previous?.amount ?? 0n) + amount,
      });
    }
    return [...totals.values()];
  }, [pendingQuotes]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Streams you&apos;re receiving</h1>
          <p className="mt-1 text-muted">Streams where your connected wallet is the recipient.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isPaused ? <p role="status">Offline. Refresh paused.</p> : refreshError ? (
            <p role="alert">Refresh failed. Showing the last successful results. <button onClick={refetch}>Retry</button></p>
          ) : null}
          <RefreshButton onRefresh={refetch} isLoading={isLoading} lastUpdatedAt={lastUpdatedAt} />
          {withdrawableStreams.length > 0 && (
            <>
              <TotalWithdrawable streams={tokenFilteredStreams} />
              {withdrawAllStatus === "running" ? (
                <button type="button" onClick={stopWithdrawAll} className="btn-secondary">
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startWithdrawAll(tokenFilteredStreams)}
                  disabled={isQuoting || tokenFilteredStreams.length === 0}
                  className="btn-primary"
                >
                  {isQuoting ? (
                    <>
                      <Spinner size="sm" /> Preparing…
                    </>
                  ) : (
                    `Withdraw All (${tokenFilteredStreams.length})`
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {availableTokens.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Tokens:</span>
          {availableTokens.map((token) => {
            const active = selectedTokenIds.size === 0 || selectedTokenIds.has(token.contractId);
            return (
              <button
                key={token.contractId}
                type="button"
                onClick={() => toggleToken(token.contractId)}
                aria-pressed={active}
                className={active ? "btn-secondary" : "btn-secondary opacity-50"}
              >
                {token.symbol}
              </button>
            );
          })}
        </div>
      )}

      {pendingQuotes && (
        <div className="mb-4 rounded-xl border border-border bg-background/50 px-4 py-3 text-sm">
          <p className="mb-2 font-medium text-primary">Confirm withdrawal of {pendingQuotes.length} stream(s)</p>
          <ul className="mb-3 max-h-48 space-y-1 overflow-auto">
            {pendingQuotes.map(({ stream, amount }) => (
              <li key={stream.id} className="flex items-center justify-between gap-3">
                <span className="text-muted">Stream #{stream.id}</span>
                <span className="mono-tabular">{formatTokenAmount(amount, stream.token.symbol, stream.token.decimals, 4)}</span>
              </li>
            ))}
          </ul>
          <div className="mb-3 space-y-1 border-t border-border pt-2">
            {quoteTotalsByToken.map(({ token, amount }) => (
              <p key={token.contractId} className="font-medium text-primary">
                Total {token.symbol}: {formatTokenAmount(amount, token.symbol, token.decimals, 4)}
              </p>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={confirmWithdrawAll} className="btn-primary">
              Confirm &amp; withdraw
            </button>
            <button type="button" onClick={cancelQuote} className="btn-secondary">
              Cancel
            </button>
          </div>
        </div>
      )}

      {withdrawAllStatus === "done" && (
        <div className="mb-4 rounded-xl border border-border bg-background/50 px-4 py-3 text-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-primary">
              Withdraw All results ({withdrawAllResults.filter((r) => r.hash).length} succeeded,{" "}
              {failedCount} failed)
            </p>
            {failedCount > 0 && (
              <button type="button" onClick={retryFailed} disabled={isQuoting} className="btn-secondary">
                Retry failed ({failedCount})
              </button>
            )}
          </div>
          {withdrawAllResults.length === 0 ? (
            <p className="text-muted">Nothing was withdrawable.</p>
          ) : (
            <ul className="space-y-1">
              {withdrawAllResults.map((r) => (
                <li key={r.streamId} className="flex items-center justify-between gap-3">
                  <span className="text-muted">Stream #{r.streamId}</span>
                  {r.hash ? (
                    <a
                      href={stellarExpertTxUrl(r.hash, STELLAR_EXPERT_NETWORK) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent underline"
                    >
                      View transaction
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    <span className="text-danger">{r.error}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!apiConfigured && (
        <div className="mb-6 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">
          The Stellar Stream Hive indexer API isn&apos;t configured yet, so this list may be incomplete. Set
          NEXT_PUBLIC_API_BASE_URL once the API is deployed.
        </div>
      )}

      {!isLoading && !error && streams.length > 0 && (
        <StreamFilterBar
          value={filter}
          onChange={setFilter}
          query={query}
          onQueryChange={setQuery}
          sort={sort}
          onSortChange={setSort}
          counts={counts}
          exportable={visibleStreams}
          exportName="stellar-stream-hive-receiving-streams"
        />
      )}

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {isLoading ? "Loading streams…" : ""}
      </div>
      {isLoading ? (
        <CardSkeletonGrid />
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : streams.length === 0 ? (
        <EmptyState
          title="No incoming streams yet"
          description="Streams sent to your address will appear here once the indexer picks them up."
          action={
            wallet.isConnected && wallet.publicKey ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="font-mono text-sm text-muted">{shortenAddress(wallet.publicKey)}</span>
                <CopyButton value={wallet.publicKey!} label="Copy address" />
              </div>
            ) : undefined
          }
        />
      ) : visibleStreams.length === 0 ? (
        <EmptyState
          title="No streams match your filters"
          description="Try a different status filter or search term."
          action={
            <button type="button" onClick={clearFilters} className="btn-secondary">
              Clear filters
            </button>
          }
        />
      ) : (
        <ul className="grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {visibleStreams.map((stream) => (
            <li key={stream.id}>
              <StreamCard stream={stream} role="recipient" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
