"use client";

import { use, useEffect } from "react";
import { format } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStream } from "@/hooks/useStream";
import { useWallet } from "@/hooks/useWallet";
import { StreamStatusBadge } from "@/components/stream/StreamStatusBadge";
import { StartsInCountdown } from "@/components/stream/StartsInCountdown";
import { CopyButton } from "@/components/ui/CopyButton";
import { Spinner } from "@/components/ui/Spinner";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { csvFilename, streamToCsv, streamToJson } from "@/lib/streamList";
import type { Stream } from "@/types";

/**
 * Canonicalizes a stream id route param: the contract and indexer key
 * streams by a plain non-negative integer, so "007" and "7" refer to the
 * same stream but aren't equal as strings/lookup keys. Returns the id
 * unchanged when it isn't a decimal integer with leading zeros.
 */
function canonicalStreamId(rawId: string): string {
  if (!/^\d+$/.test(rawId)) return rawId;
  try {
    return BigInt(rawId).toString();
  } catch {
    return rawId;
  }
}

export default function StreamDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = use(params);
  const router = useRouter();
  const id = canonicalStreamId(rawId);
  const hasLeadingZeros = id !== rawId;

  useEffect(() => {
    if (hasLeadingZeros) {
      router.replace(`/streams/${id}`);
    }
  }, [hasLeadingZeros, id, router]);

  const { stream, isLoading, error, pendingIndex, notConfigured, refetch } = useStream(id);
  const wallet = useWallet();

  if (hasLeadingZeros) {
    // Redirecting to the canonical URL; avoid flashing a "not found" state
    // for the non-canonical id in the meantime.
    return (
      <div className="mx-auto flex max-w-4xl justify-center px-4 py-24">
        <Spinner size="lg" />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto flex max-w-4xl justify-center px-4 py-24">
        <Spinner size="lg" />
      </div>
    );
  }

  if (notConfigured) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <EmptyState
          title="Contracts not yet configured"
          description="The Stream contract ID hasn't been set for this environment yet. Once the stellar-stream-hive-contract repo deploys to testnet, set NEXT_PUBLIC_STREAM_CONTRACT_ID to view live stream data here."
        />
      </div>
    );
  }

  if (pendingIndex) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <EmptyState
          title="Still indexing this stream"
          description="This stream was just created and may take a moment for the indexer to pick it up. Try refreshing in a few seconds — if this ID came from somewhere else, double-check it's correct."
          action={
            <button type="button" onClick={refetch} className="btn-primary">
              Refresh
            </button>
          }
        />
      </div>
    );
  }

  if (error || !stream) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <ErrorState message={error} onRetry={refetch} />
      </div>
    );
  }

  if (!stream) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <ErrorState message="Stream not found." onRetry={refetch} />
      </div>
    );
  }

  const isActive = stream.status === "active" || stream.status === "cliff";
  // The connected wallet determines where "Back" should return the user to:
  // the Sending list if they're the sender, Receiving if they're the
  // recipient, otherwise fall back to the home page.
  const isSender = wallet.publicKey != null && wallet.publicKey === stream.sender;
  const isRecipient = wallet.publicKey != null && wallet.publicKey === stream.recipient;
  const backHref = isSender ? "/sending" : isRecipient ? "/receiving" : "/";
  const backLabel = isSender ? "Back to sending" : isRecipient ? "Back to receiving" : "Back home";

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-6 flex items-center justify-between">
        <Link href={backHref} className="text-sm text-muted hover:text-white">
          ← {backLabel}
        </Link>
        <div className="flex items-center gap-3">
          <Link
            href={`/streams/new?${buildDuplicateQueryString({
              recipient: stream.recipient,
              tokenContractId: stream.token.contractId,
              amount: formatBaseUnits(BigInt(stream.totalAmount), stream.token.decimals, {
                maxDecimals: stream.token.decimals,
                minDecimals: 0,
                grouped: false,
              }),
              cancellable: stream.cancellable,
            })}`}
            className="rounded-lg bg-surface px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-surface-hover print:hidden"
          >
            Duplicate
          </Link>
          <CopyButton
            value={() => (typeof window !== "undefined" ? window.location.href : "")}
            label="Copy link"
          />
          <ExportButtons stream={stream} />
          <StreamStatusBadge status={stream.status} />
        </div>
      </div>

      {isStaleData && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-2 text-sm text-muted">
          <span>Showing the last successful snapshot — the most recent refresh failed.</span>
          <button onClick={refetch} className="font-semibold text-accent underline">
            Retry
          </button>
        </div>
      )}

      {stream.status === "scheduled" && (
        <StartsInCountdown startTime={stream.startTime} className="mb-2 block text-sm text-muted" />
      )}
      {/* Public stream metadata (balance, timeline, parties) stays fully visible to a
          disconnected observer; only the role-gated withdraw/cancel controls below
          are hidden until a wallet identifies the sender or recipient. */}
      <StreamDetails stream={stream} isActive={isActive} />
      <StreamActions
        stream={stream}
        connectedAddress={wallet.publicKey}
        onWithdrawn={refetch}
        onCancelled={refetch}
      />
      {!wallet.isConnected && (
        <p className="mt-4 text-sm text-muted">
          Viewing as a disconnected observer. Connect the sender&apos;s or recipient&apos;s wallet to withdraw or
          manage this stream.
        </p>
      )}
      {wallet.isConnected && !isSender && !isRecipient && (
        <p className="mt-4 text-sm text-muted">
          Connected wallet is neither the sender nor the recipient of this stream, so withdraw/cancel controls are
          hidden.
        </p>
      )}
    </div>
  );
}

function ExportButtons({ stream }: { stream: Stream }) {
  const downloadFile = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex gap-2">
      <button
        onClick={() => downloadFile(streamToCsv(stream), csvFilename(`stream-${stream.id}`), "text/csv")}
        className="rounded-lg bg-surface px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-surface-hover print:hidden"
        title="Download as CSV"
      >
        CSV
      </button>
      <button
        onClick={() => downloadFile(streamToJson(stream), `stream-${stream.id}.json`, "application/json")}
        className="rounded-lg bg-surface px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-surface-hover print:hidden"
        title="Download as JSON"
      >
        JSON
      </button>
    </div>
  );
}
