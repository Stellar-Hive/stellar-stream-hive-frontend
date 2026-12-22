"use client";

import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@/hooks/useWallet";
import { RecipientInput } from "@/components/create/RecipientInput";
import { AmountInput } from "@/components/create/AmountInput";
import { ScheduleInput } from "@/components/create/ScheduleInput";
import { StreamPreview } from "@/components/create/StreamPreview";
import { useLedgerSnapshot } from "@/hooks/useLedgerSnapshot";
import { Spinner } from "@/components/ui/Spinner";
import {
  fetchLatestLedgerSnapshot,
  isValidRecipientAddress,
  isValidStellarAddress,
  nativeTokenContractId,
  STELLAR_EXPERT_NETWORK,
} from "@/lib/stellar";
import { dateToEstimatedLedger } from "@/lib/streaming";
import { checkAmount, checkRecipientNotSender } from "@/lib/validation";
import {
  createStreamOnChain,
  isStreamContractConfigured,
  ContractNotConfiguredError,
  TransactionTimeoutError,
} from "@/lib/contracts";
import { TransactionTimeoutNotice } from "@/components/ui/TransactionTimeoutNotice";
import { describeFreighterError } from "@/lib/freighter";
import { formatRateFromBaseUnits, stellarExpertTxUrl } from "@/lib/format";
import { parseStreamPrefill, hasAnyPrefillValue } from "@/lib/createStreamPrefill";
import { clearStreamDraft, loadStreamDraft, saveStreamDraft } from "@/lib/createStreamDraft";
import { recordRecentRecipient } from "@/lib/recentRecipients";
import { fetchStreamById } from "@/lib/api";
import type { TokenInfo } from "@/types";
import { ONE_DAY_MS } from "@/lib/constants";

type Status = "idle" | "creating" | "success" | "error";

/**
 * The field IDs that map a confirm-step "Edit" button back to the form field
 * to focus when the user returns to the form panel.
 */
type EditableFieldId = "recipient-field" | "amount-field" | "schedule-field" | "cancellable-field";

export function CreateStreamForm() {
  // Remounting the fields is the simplest full reset: every input, the token lookup and the
  // success/error state all return to their defaults.
  const [formKey, setFormKey] = useState(0);
  return <CreateStreamFields key={formKey} onReset={() => setFormKey((key) => key + 1)} />;
}

function CreateStreamFields({ onReset }: { onReset: () => void }) {
  const wallet = useWallet();
  // The same estimate the schedule fields use, so the preview and the dates agree.
  const { snapshot: ledgerSnapshot } = useLedgerSnapshot();
  const router = useRouter();
  const searchParams = useSearchParams();

  // URL query params (e.g. a payroll link, an invoice, or the "Duplicate" action) represent an
  // explicit, fresh intent and take priority over a leftover draft from a previous visit -- the
  // draft is only consulted when there is nothing relevant in the URL.
  const prefill = useMemo(() => parseStreamPrefill(searchParams), [searchParams]);
  const hasPrefill = hasAnyPrefillValue(prefill);
  const draft = useMemo(() => (hasPrefill ? null : loadStreamDraft()), [hasPrefill]);

  const [recipient, setRecipient] = useState(() => prefill.recipient ?? draft?.recipient ?? "");
  const [amount, setAmount] = useState(() => prefill.amount ?? draft?.amount ?? "");
  const [isLookingUpToken, setIsLookingUpToken] = useState(false);
  const [token, setToken] = useState<TokenInfo>(() => {
    if (prefill.tokenContractId) {
      const isNative = prefill.tokenContractId === nativeTokenContractId();
      return { contractId: prefill.tokenContractId, symbol: isNative ? "XLM" : "", decimals: 7 };
    }
    if (draft) {
      return { contractId: draft.tokenContractId, symbol: draft.tokenSymbol, decimals: draft.tokenDecimals };
    }
    return { contractId: nativeTokenContractId(), symbol: "XLM", decimals: 7 };
  });
  const [startDate, setStartDate] = useState(() =>
    draft ? new Date(draft.startDate) : new Date(Date.now() + 5 * 60_000)
  );
  const [cliffDate, setCliffDate] = useState<Date | null>(() => (draft?.cliffDate ? new Date(draft.cliffDate) : null));
  const [endDate, setEndDate] = useState(() =>
    draft ? new Date(draft.endDate) : new Date(Date.now() + 30 * ONE_DAY_MS)
  );
  const [cancellable, setCancellable] = useState(() => prefill.cancellable ?? draft?.cancellable ?? true);

  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [timedOutHash, setTimedOutHash] = useState<string | null>(null);
  const [result, setResult] = useState<{ streamId: string; hash: string } | null>(null);
  const [showValidationErrors, setShowValidationErrors] = useState(false);
  const validationErrorsRef = useRef<HTMLDivElement>(null);
  const [confirmStep, setConfirmStep] = useState(false);
  const confirmSummaryRef = useRef<HTMLDivElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const preConfirmFocusRef = useRef<HTMLElement | null>(null);
  // AbortController used to cancel polling when the component unmounts or the user navigates away.
  const pollAbortRef = useRef<AbortController | null>(null);

  // #366 – wallet key snapshotted at the moment the user opens the confirm panel.
  // If the connected account changes before they sign, we detect it and require a fresh review.
  const confirmedWithKeyRef = useRef<string | null>(null);

  // #367 – when the user clicks "Edit" on a confirm-step row, record which field to focus
  // so we can programmatically scroll and focus it once the form panel is visible again.
  const pendingFocusFieldRef = useRef<EditableFieldId | null>(null);

  // Refs for the first focusable element inside each field wrapper, so "Edit" in the confirm
  // panel can jump straight to the right input.
  const recipientFocusRef = useRef<HTMLInputElement | null>(null);
  const amountFocusRef = useRef<HTMLInputElement | null>(null);
  const scheduleFocusRef = useRef<HTMLInputElement | null>(null);
  const cancellableFocusRef = useRef<HTMLInputElement | null>(null);

  // #365 – once a stream is confirmed on-chain, poll the indexer until it appears,
  // then surface a direct link. `streamIndexId` holds the id once found.
  const [streamIndexId, setStreamIndexId] = useState<string | null>(null);
  const [isIndexPending, setIsIndexPending] = useState(false);
  const indexPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isRecipientValid =
    isValidRecipientAddress(recipient) && checkRecipientNotSender(recipient, wallet.publicKey).ok;
  const amountCheck = checkAmount(amount, token.decimals);
  const isAmountValid = amountCheck.ok;
  const isTokenValid = token.symbol.length > 0 && isValidStellarAddress(token.contractId, "contract");
  const isScheduleValid =
    endDate.getTime() > startDate.getTime() &&
    (!cliffDate || (cliffDate.getTime() >= startDate.getTime() && cliffDate.getTime() <= endDate.getTime()));

  const canSubmit =
    isRecipientValid &&
    isAmountValid &&
    isTokenValid &&
    isScheduleValid &&
    !isLookingUpToken &&
    wallet.isConnected &&
    isStreamContractConfigured();

  // Build the list of validation errors for the summary
  const summaryErrors: { message: string; fieldId: string }[] = [];
  if (!wallet.isConnected) {
    summaryErrors.push({ message: "Connect your wallet to continue.", fieldId: "wallet-section" });
  }
  if (wallet.isConnected && !isRecipientValid) {
    const reason =
      recipient.length === 0
        ? "Recipient address is required."
        : !isValidRecipientAddress(recipient)
        ? "Recipient address is not a valid Stellar account address."
        : "Recipient cannot be the same as the sender.";
    summaryErrors.push({ message: reason, fieldId: "recipient-field" });
  }
  if (!isAmountValid) {
    summaryErrors.push({
      message: amountCheck.reason ?? "Enter a valid amount.",
      fieldId: "amount-field",
    });
  }
  if (!isTokenValid) {
    summaryErrors.push({ message: "Select a valid token.", fieldId: "amount-field" });
  }
  if (!isScheduleValid) {
    summaryErrors.push({
      message: "Check the stream schedule: end must be after start, and cliff must be between start and end.",
      fieldId: "schedule-field",
    });
  }

  // Persist whatever has been typed so far, so an accidental reload doesn't lose it. Never
  // runs with a wallet secret or signed XDR in scope -- this form only ever holds plain
  // stream parameters.
  useEffect(() => {
    saveStreamDraft({
      recipient,
      amount,
      tokenContractId: token.contractId,
      tokenSymbol: token.symbol,
      tokenDecimals: token.decimals,
      cancellable,
      startDate: startDate.toISOString(),
      cliffDate: cliffDate ? cliffDate.toISOString() : null,
      endDate: endDate.toISOString(),
    });
  }, [recipient, amount, token, cancellable, startDate, cliffDate, endDate]);

  // Focus the validation-error summary when it appears
  useEffect(() => {
    if (showValidationErrors && validationErrorsRef.current) {
      validationErrorsRef.current.focus();
    }
  }, [showValidationErrors]);

  // Hide the validation-error summary once all errors are resolved
  useEffect(() => {
    if (canSubmit) setShowValidationErrors(false);
  }, [canSubmit]);

  // Focus the confirm-and-sign summary when it appears
  useEffect(() => {
    if (confirmStep && confirmSummaryRef.current) {
      confirmSummaryRef.current.focus();
    }
  }, [confirmStep]);

  // #367 – when the form panel re-appears after an edit action, focus the target field
  useEffect(() => {
    if (confirmStep) return; // only act once we're back on the form panel
    const fieldId = pendingFocusFieldRef.current;
    if (!fieldId) return;
    pendingFocusFieldRef.current = null;

    const refMap: Record<EditableFieldId, React.RefObject<HTMLInputElement | null>> = {
      "recipient-field": recipientFocusRef,
      "amount-field": amountFocusRef,
      "schedule-field": scheduleFocusRef,
      "cancellable-field": cancellableFocusRef,
    };
    const target = refMap[fieldId]?.current;
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.focus();
    }
  }, [confirmStep]);

  // Clean up any in-flight index poll on unmount
  useEffect(() => {
    return () => {
      if (indexPollRef.current !== null) clearTimeout(indexPollRef.current);
      pollAbortRef.current?.abort();
    };
  }, []);

  // #365 – poll the indexer until the confirmed stream can be matched to an id
  const startIndexPoll = useCallback((streamId: string) => {
    setIsIndexPending(true);
    setStreamIndexId(null);

    const MAX_ATTEMPTS = 20;
    const POLL_INTERVAL_MS = 3_000;
    let attempts = 0;

    async function poll() {
      attempts++;
      try {
        const stream = await fetchStreamById(streamId);
        if (stream) {
          setStreamIndexId(stream.id);
          setIsIndexPending(false);
          return;
        }
      } catch {
        // Indexer unavailable — keep polling
      }
      if (attempts < MAX_ATTEMPTS) {
        indexPollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
      } else {
        // Give up gracefully; the user can still navigate via the "View stream" button
        setIsIndexPending(false);
      }
    }

    indexPollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
  }, []);

  function handleSubmitClick() {
    if (!canSubmit) {
      setShowValidationErrors(true);
      return;
    }
    preConfirmFocusRef.current = document.activeElement as HTMLElement | null;
    // #366 – snapshot the account key at review time
    confirmedWithKeyRef.current = wallet.publicKey;
    setShowValidationErrors(false);
    setConfirmStep(true);
  }

  function handleBackFromConfirm() {
    setConfirmStep(false);
    setError(null);
    (preConfirmFocusRef.current ?? submitButtonRef.current)?.focus();
  }

  // #367 – called from an "Edit" button in the confirm panel
  function handleEditField(fieldId: EditableFieldId) {
    pendingFocusFieldRef.current = fieldId;
    setConfirmStep(false);
    setError(null);
  }

  async function handleConfirm() {
    // #366 – if the wallet account changed since the user clicked "Review", reject the
    // submission and send them back to review under the new account.
    if (wallet.publicKey !== confirmedWithKeyRef.current) {
      setError(
        "The connected account changed since you last reviewed the stream details. " +
          "Please review and confirm again under the new account."
      );
      setConfirmStep(false);
      setShowValidationErrors(false);
      return;
    }

    if (!canSubmit) {
      // Defensive: something (e.g. wallet disconnecting) could have invalidated the form
      // while the confirm step was open.
      setConfirmStep(false);
      setShowValidationErrors(true);
      return;
    }

    const sender = wallet.publicKey;
    if (!sender) return;

    setError(null);
    setTimedOutHash(null);
    setStatus("creating");
    const controller = new AbortController();
    pollAbortRef.current = controller;
    try {
      const reference = await fetchLatestLedgerSnapshot();
      const startLedger = dateToEstimatedLedger(startDate, reference);
      const endLedger = dateToEstimatedLedger(endDate, reference);
      const cliffLedger = cliffDate ? dateToEstimatedLedger(cliffDate, reference) : undefined;
      // Re-check at submit time: the token's decimals may have changed since the field was last edited.
      const finalAmount = checkAmount(amount, token.decimals);
      if (!finalAmount.ok) throw new Error(finalAmount.reason);
      const totalAmountBaseUnits = finalAmount.baseUnits;

      // No token `approve` is needed: the vault pulls the deposit with the sender's
      // signed `transfer`, authorised by this transaction (verified on testnet).
      const created = await createStreamOnChain({
        sender,
        recipient,
        tokenContractId: token.contractId,
        totalAmount: totalAmountBaseUnits,
        startLedger,
        endLedger,
        cliffLedger,
        cancellable,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      setResult(created);
      setStatus("success");
      clearStreamDraft();
      // Only a confirmed creation counts as a recent recipient.
      recordRecentRecipient(recipient);
      // #365 – start polling the indexer for this stream's id
      startIndexPoll(created.streamId);
    } catch (err) {
      if (err instanceof TransactionTimeoutError) {
        setTimedOutHash(err.hash);
        setStatus("error");
        return;
      }
      setError(err instanceof ContractNotConfiguredError ? err.message : describeFreighterError(err));
      setStatus("error");
    }
  }

  // -------------------------------------------------------------------------
  // Success screen – #365: show a stream-detail link once indexing catches up
  // -------------------------------------------------------------------------
  if (status === "success" && result) {
    const explorerUrl = stellarExpertTxUrl(result.hash, STELLAR_EXPERT_NETWORK);
    return (
      <div role="status" className="card mx-auto max-w-lg border-primary/30 bg-primary/5 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/15 text-primary">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>
        <h2 className="text-xl font-bold">Stream created</h2>
        <p className="mt-2 text-sm text-muted">
          Your stream is live and will begin accruing for the recipient as scheduled.
        </p>
        {explorerUrl && (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block text-sm text-accent underline"
          >
            View transaction on Stellar Expert
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}

        {/* #365 – stream-detail link: waiting state while indexing is pending */}
        <div className="mt-4">
          {isIndexPending && (
            <p role="status" aria-live="polite" className="flex items-center justify-center gap-2 text-sm text-muted">
              <Spinner decorative />
              Waiting for the indexer to record your stream…
            </p>
          )}
          {!isIndexPending && streamIndexId && (
            <a
              href={`/streams/${streamIndexId}`}
              className="inline-block rounded-lg border border-primary/40 px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
            >
              View stream #{streamIndexId}
            </a>
          )}
        </div>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => router.push(`/streams/${result.streamId}`)}
            className="btn-primary w-full"
          >
            View stream
          </button>
          <button type="button" onClick={onReset} className="btn-secondary w-full">
            Create another stream
          </button>
        </div>
      </div>
    );
  }

  const isBusy = status === "creating";
  const contractsConfigured = isStreamContractConfigured();

  const confirmDurationSeconds = (endDate.getTime() - startDate.getTime()) / 1000;
  const confirmRate =
    amountCheck.ok && confirmDurationSeconds > 0
      ? formatRateFromBaseUnits(amountCheck.baseUnits, confirmDurationSeconds, token.symbol, token.decimals)
      : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
      {confirmStep ? (
        // -----------------------------------------------------------------------
        // Confirm panel – #367: each row has an "Edit" button to return to the
        // relevant field without losing previously entered values.
        // -----------------------------------------------------------------------
        <div
          ref={confirmSummaryRef}
          role="group"
          aria-label="Confirm stream details"
          tabIndex={-1}
          className="card space-y-5 focus:outline-none"
        >
          <h2 className="text-lg font-bold">Confirm stream details</h2>
          <dl className="space-y-2.5 text-sm">
            <ConfirmRow
              label="Recipient"
              value={recipient}
              mono
              onEdit={() => handleEditField("recipient-field")}
              editLabel="Edit recipient"
              disabled={isBusy}
            />
            <ConfirmRow
              label="Token"
              value={`${token.symbol} (${token.contractId})`}
              mono
              onEdit={() => handleEditField("amount-field")}
              editLabel="Edit token"
              disabled={isBusy}
            />
            <ConfirmRow
              label="Amount"
              value={`${amount} ${token.symbol}`}
              onEdit={() => handleEditField("amount-field")}
              editLabel="Edit amount"
              disabled={isBusy}
            />
            <ConfirmRow
              label="Start"
              value={startDate.toLocaleString()}
              onEdit={() => handleEditField("schedule-field")}
              editLabel="Edit start date"
              disabled={isBusy}
            />
            <ConfirmRow
              label="Cliff"
              value={cliffDate ? cliffDate.toLocaleString() : "None"}
              onEdit={() => handleEditField("schedule-field")}
              editLabel="Edit cliff date"
              disabled={isBusy}
            />
            <ConfirmRow
              label="End"
              value={endDate.toLocaleString()}
              onEdit={() => handleEditField("schedule-field")}
              editLabel="Edit end date"
              disabled={isBusy}
            />
            <ConfirmRow
              label="Cancellable"
              value={cancellable ? "Yes" : "No"}
              onEdit={() => handleEditField("cancellable-field")}
              editLabel="Edit cancellable setting"
              disabled={isBusy}
            />
            {confirmRate && (
              <ConfirmRow
                label="Rate"
                value={`${confirmRate.perDay} / day`}
              />
            )}
          </dl>

          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          <div className="flex gap-3">
            <button type="button" onClick={handleBackFromConfirm} disabled={isBusy} className="btn-secondary flex-1">
              Back
            </button>
            <button type="button" onClick={handleConfirm} disabled={isBusy} className="btn-primary flex-1">
              {isBusy ? (
                <>
                  <Spinner decorative />
                  <span>Creating stream</span>
                </>
              ) : (
                "Confirm and sign"
              )}
            </button>
          </div>
          {isBusy && (
            <p role="status" className="text-sm text-muted">
              Transaction pending — the details above stay unchanged until the network confirms it.
            </p>
          )}
        </div>
      ) : (
        // -----------------------------------------------------------------------
        // Form panel
        // -----------------------------------------------------------------------
        <div className="card space-y-6">
          {showValidationErrors && summaryErrors.length > 0 && (
            <div
              ref={validationErrorsRef}
              role="alert"
              aria-label="Form errors"
              tabIndex={-1}
              className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger focus:outline-none"
            >
              <p className="mb-2 font-semibold">Please fix the following errors before submitting:</p>
              <ul className="list-disc space-y-1 pl-5">
                {summaryErrors.map((e) => (
                  <li key={e.fieldId}>
                    <a
                      href={`#${e.fieldId}`}
                      className="underline hover:text-danger/80 focus:outline-none focus:ring-1 focus:ring-danger"
                    >
                      {e.message}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* #366 – notify the user that the account changed and they need to re-review */}
          {error && !confirmStep && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          {!contractsConfigured && (
            <div className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">
              The Stream contract isn&apos;t configured for this environment yet (
              <code className="font-mono text-xs">NEXT_PUBLIC_STREAM_CONTRACT_ID</code>). You can fill out the form to
              preview a stream, but submitting will be disabled until a contract is deployed and configured.
            </div>
          )}

          <div id="recipient-field">
            <RecipientInput
              value={recipient}
              onChange={setRecipient}
              senderAddress={wallet.publicKey}
              inputRef={recipientFocusRef}
            />
          </div>
          <div id="amount-field">
            <AmountInput
              amount={amount}
              onAmountChange={setAmount}
              token={token}
              onTokenChange={setToken}
              onLookupChange={setIsLookingUpToken}
              inputRef={amountFocusRef}
            />
          </div>
          <div id="schedule-field">
            <ScheduleInput
              startDate={startDate}
              onStartDateChange={setStartDate}
              cliffDate={cliffDate}
              onCliffDateChange={setCliffDate}
              endDate={endDate}
              onEndDateChange={setEndDate}
              inputRef={scheduleFocusRef}
            />
          </div>

          <div id="cancellable-field" className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                ref={cancellableFocusRef}
                type="checkbox"
                checked={cancellable}
                onChange={(e) => setCancellable(e.target.checked)}
                className="h-4 w-4 rounded border-border bg-background accent-primary"
              />
              Sender can cancel this stream before it ends
            </label>
            {!cancellable && (
              <p className="text-xs text-warning">
                Funds cannot be recovered by cancelling; they stream to the recipient until the end.
              </p>
            )}
          </div>

          {timedOutHash && <TransactionTimeoutNotice hash={timedOutHash} />}

          {!wallet.isConnected ? (
            <div id="wallet-section">
              <button
                type="button"
                onClick={wallet.connect}
                disabled={wallet.isConnecting}
                className="btn-primary w-full"
              >
                {wallet.isConnecting ? (
                  <>
                    <Spinner decorative />
                    <span>Connecting…</span>
                  </>
                ) : (
                  "Connect wallet"
                )}
              </button>
            </div>
          ) : (
            <button
              ref={submitButtonRef}
              type="button"
              onClick={handleSubmitClick}
              disabled={isBusy}
              className="btn-primary w-full"
            >
              {isBusy ? (
                <>
                  <Spinner decorative />
                  <span>Creating stream</span>
                </>
              ) : (
                "Create stream"
              )}
            </button>
          )}
        </div>
      )}

      <StreamPreview
        ledgerReference={ledgerSnapshot}
        recipient={recipient}
        amount={amount}
        token={token}
        startDate={startDate}
        endDate={endDate}
      />
    </div>
  );
}

function ConfirmRow({
  label,
  value,
  mono,
  onEdit,
  editLabel,
  disabled,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onEdit?: () => void;
  editLabel?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="flex items-start gap-2 text-right">
        <span className={mono ? "break-all font-mono text-xs" : "font-medium"}>{value}</span>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            disabled={disabled}
            aria-label={editLabel ?? `Edit ${label}`}
            className="shrink-0 rounded border border-border px-2 py-0.5 text-xs text-muted transition-colors hover:border-primary/50 hover:text-primary disabled:pointer-events-none disabled:opacity-40"
          >
            Edit
          </button>
        )}
      </dd>
    </div>
  );
}
