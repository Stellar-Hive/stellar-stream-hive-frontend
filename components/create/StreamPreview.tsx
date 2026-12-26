"use client";

import { formatDistanceStrict } from "date-fns";
import { formatBaseUnits, formatNumber, formatRateFromBaseUnits } from "@/lib/format";
import { checkAmount } from "@/lib/validation";
import { dateToEstimatedLedger } from "@/lib/streaming";
import type { LedgerSnapshot } from "@/lib/stellar";
import type { TokenInfo } from "@/types";

export interface StreamPreviewProps {
  amount: string;
  token: TokenInfo;
  startDate: Date;
  endDate: Date;
  recipient: string;
  /** Latest ledger reference. When given, the estimated start and end ledgers are shown. */
  ledgerReference?: LedgerSnapshot | null;
}

/** Live-updating summary of what the configured stream will do, before submission. */
export function StreamPreview({ amount, token, startDate, endDate, recipient, ledgerReference = null }: StreamPreviewProps) {
  const durationSeconds = (endDate.getTime() - startDate.getTime()) / 1000;
  const amountCheck = checkAmount(amount, token.decimals);
  const hasValidInputs = amountCheck.ok && durationSeconds > 0 && Boolean(token.symbol);

  if (!hasValidInputs || !amountCheck.ok) {
    // Name what is missing instead of showing a rate of zero.
    const missing: string[] = [];
    if (amount.trim() === "") missing.push("an amount");
    else if (!amountCheck.ok) missing.push(`a valid amount (${amountCheck.reason})`);
    if (!token.symbol) missing.push("a token");
    if (!(durationSeconds > 0)) missing.push("an end date after the start date");
    return (
      <div className="card border-dashed text-sm text-muted" role="status">
        <p>The rate preview appears once the stream is complete.</p>
        {missing.length > 0 && <p className="mt-1">Still needed: {missing.join(", ")}.</p>}
      </div>
    );
  }

  const totalAmount = amountCheck.baseUnits;
  const rate = formatRateFromBaseUnits(totalAmount, durationSeconds, token.symbol, token.decimals);
  const durationLabel = formatDistanceStrict(endDate, startDate);
  // Duration and rate per ledger come from the same dates, so they always change together.
  const durationLedgers = Math.max(1, Math.round(durationSeconds / AVERAGE_LEDGER_SECONDS));
  const perLedger = formatTokenAmount(totalAmount / BigInt(durationLedgers), token.symbol, token.decimals, token.decimals);

  // Rates are floored to the token's smallest unit, so a positive rate can round to zero.
  // Say so explicitly instead of showing "0", which reads as "nothing is paid".
  const seconds = BigInt(Math.floor(durationSeconds));
  const exact = {
    perSecond: totalAmount / seconds,
    perHour: (totalAmount * 3600n) / seconds,
    perDay: (totalAmount * 86400n) / seconds,
  };
  const smallest = `${formatBaseUnits(1n, token.decimals)} ${token.symbol}`;
  const shown = (key: keyof typeof exact): string =>
    totalAmount > 0n && exact[key] === 0n ? `< ${smallest}` : rate[key];
  const anyBelow = totalAmount > 0n && (exact.perSecond === 0n || exact.perHour === 0n || exact.perDay === 0n);

  return (
    <div className="card border-primary/20 bg-primary/5">
      <p className="text-sm text-muted">This stream will pay</p>
      <p className="mono-tabular mt-1 text-2xl font-bold text-primary">{shown("perDay")} / day</p>
      <div className="mt-4 grid grid-cols-3 gap-3 text-xs">
        <RateStat label="Per second" value={shown("perSecond")} />
        <RateStat label="Per hour" value={shown("perHour")} />
        <RateStat label="Per day" value={shown("perDay")} />
      </div>
      {anyBelow && (
        <p className="mt-3 text-xs text-muted">
          &quot;&lt; {smallest}&quot; means the rate is below the smallest unit this token can show per period. The
          full amount is still paid out over the duration.
        </p>
      )}
      <div className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
        <SummaryRow label="Recipient" value={recipient || "—"} mono />
        <SummaryRow
          label="Total amount"
          value={formatBaseUnits(totalAmount, token.decimals, { grouped: true }) + ` ${token.symbol}`}
        />
        <SummaryRow label="Duration" value={durationLabel} />
        {ledgerReference && (
          <>
            <SummaryRow
              label="Start ledger (estimated)"
              value={`≈ ${formatNumber(dateToEstimatedLedger(startDate, { ledger: ledgerReference.ledger, timestampMs: ledgerReference.timestampMs }))}`}
            />
            <SummaryRow
              label="End ledger (estimated)"
              value={`≈ ${formatNumber(dateToEstimatedLedger(endDate, { ledger: ledgerReference.ledger, timestampMs: ledgerReference.timestampMs }))}`}
            />
          </>
        )}
      </div>
      <p className="mt-3 text-xs text-muted">
        Funds stop accruing at the end date. That is the last accrual, not the last withdrawal: the recipient can
        claim whatever has accrued at any time after the end.
      </p>
    </div>
  );
}

function RateStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-background px-3 py-2">
      <p className="text-muted">{label}</p>
      <p className="mono-tabular mt-0.5 font-medium text-white">{value}</p>
    </div>
  );
}

function SummaryRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span className={mono ? "truncate pl-4 font-mono text-xs" : "font-medium"}>{value}</span>
    </div>
  );
}
