"use client";

import { useEffect, useState } from "react";
import { addDays, formatDistanceStrict } from "date-fns";
import { fetchLatestLedgerSnapshot, type LedgerSnapshot } from "@/lib/stellar";
import { dateToEstimatedLedger } from "@/lib/streaming";
import { ONE_DAY_MS } from "@/lib/constants";
import { ambiguousInstants, checkLocalTime } from "@/lib/localTime";
import { formatNumber, formatUtcOffset } from "@/lib/format";

const DURATION_PRESETS_DAYS = [7, 14, 30, 90, 180, 365];

export interface ScheduleInputProps {
  startDate: Date;
  onStartDateChange: (date: Date) => void;
  cliffDate: Date | null;
  onCliffDateChange: (date: Date | null) => void;
  endDate: Date;
  onEndDateChange: (date: Date) => void;
  /**
   * Optional ref forwarded to the start-date input so parent components can
   * programmatically focus this field (e.g. from an "Edit" button in the
   * confirm panel — see #367).
   */
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

function toLocalInputValue(date: Date): string {
  const tzOffsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - tzOffsetMs).toISOString().slice(0, 16);
}

/**
 * Start / optional cliff / end date pickers. Converts each date into an
 * estimated ledger number (shown for transparency) using a single fetched
 * chain reference point — the actual ledger numbers submitted on-chain are
 * recomputed at transaction build time, so drift here only affects the
 * preview, not correctness.
 */
export function ScheduleInput({
  startDate,
  onStartDateChange,
  cliffDate,
  onCliffDateChange,
  endDate,
  onEndDateChange,
  inputRef,
}: ScheduleInputProps) {
  const [reference, setReference] = useState<LedgerSnapshot | null>(null);
  const [hasCliff, setHasCliff] = useState(cliffDate !== null);
  // The server's timezone can differ from the browser's, so the offset is only shown after mount.
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchLatestLedgerSnapshot()
      .then((snap) => {
        if (!cancelled) setReference(snap);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const orderError =
    endDate.getTime() <= startDate.getTime()
      ? "End date must be after the start date."
      : cliffDate && (cliffDate.getTime() < startDate.getTime() || cliffDate.getTime() > endDate.getTime())
        ? "Cliff date must be between the start and end dates."
        : null;

  // Not a hard error — a stream can legitimately start "now-ish" and this
  // warning only fires once the start time has clearly slipped into the
  // past — but worth flagging since the recipient would immediately have a
  // partially-streamed balance the moment the stream is created.
  const startInPastWarning =
    !orderError && startDate.getTime() < Date.now() - 60_000
      ? "Start date is in the past — the recipient will immediately see some balance already streamed."
      : null;

  // A nonexistent local time (spring forward) is refused instead of silently shifted, and a
  // repeated one (fall back) lets the user choose which of the two instants they mean.
  const [timeErrors, setTimeErrors] = useState<Record<string, string>>({});
  function applyLocalValue(field: string, value: string, apply: (date: Date) => void) {
    if (!value) return;
    if (checkLocalTime(value).kind === "nonexistent") {
      setTimeErrors((prev) => ({ ...prev, [field]: "That local time does not exist: clocks skip forward then. Pick a different time." }));
      return;
    }
    setTimeErrors((prev) => ({ ...prev, [field]: "" }));
    apply(new Date(value));
  }

  function renderTimeNotice(field: string, date: Date, apply: (date: Date) => void) {
    const ambiguous = ambiguousInstants(date);
    return (
      <>
        {timeErrors[field] && (
          <p role="alert" className="mt-1 text-xs text-danger">
            {timeErrors[field]}
          </p>
        )}
        {ambiguous && (
          <div role="group" aria-label="Repeated local hour" className="mt-1 text-xs text-warning">
            This local time happens twice (clocks go back). Which one?
            {[ambiguous.first, ambiguous.second].map((option, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={date.getTime() === option.getTime()}
                onClick={() => apply(option)}
                className="ml-2 rounded border border-border px-2 py-0.5"
              >
                {i === 0 ? "First" : "Second"}
                {formatUtcOffset(option) ? ` (${formatUtcOffset(option)})` : ""}
              </button>
            ))}
          </div>
        )}
      </>
    );
  }

  const utcOffset = isMounted ? formatUtcOffset(startDate) : null;

  // "Start now": move the start to the current time, then keep the end after it and the
  // cliff inside the schedule, so the order checks below stay satisfied.
  function startNow() {
    const now = new Date();
    onStartDateChange(now);
    if (endDate.getTime() <= now.getTime()) {
      onEndDateChange(new Date(now.getTime() + Math.max(endDate.getTime() - startDate.getTime(), ONE_DAY_MS)));
    }
    if (cliffDate && cliffDate.getTime() < now.getTime()) onCliffDateChange(now);
  }

  function ledgerLabel(date: Date): string {
    if (!reference) return "";
    const ledger = dateToEstimatedLedger(date, { ledger: reference.ledger, timestampMs: reference.timestampMs });
    return `≈ ledger ${formatNumber(ledger)}`;
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="start-date">
            Start date
          </label>
          <input
            id="start-date"
            ref={inputRef}
            type="datetime-local"
            value={toLocalInputValue(startDate)}
            onChange={(e) => applyLocalValue("start", e.target.value, onStartDateChange)}
            className="input-field"
          />
          <button
            type="button"
            onClick={startNow}
            className="mt-2 rounded-lg border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-primary/50 hover:text-primary"
          >
            Start now
          </button>
          <p className="mt-1 text-xs text-muted">{ledgerLabel(startDate)}</p>
        </div>
        <div>
          <label className="label" htmlFor="end-date">
            End date
          </label>
          <input
            id="end-date"
            type="datetime-local"
            value={toLocalInputValue(endDate)}
            onChange={(e) => applyLocalValue("end", e.target.value, onEndDateChange)}
            className="input-field"
          />
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Duration presets">
            {DURATION_PRESETS_DAYS.map((days) => {
              const presetEnd = addDays(startDate, days);
              const isActive = endDate.getTime() === presetEnd.getTime();
              return (
                <button
                  key={days}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onEndDateChange(presetEnd)}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border text-muted hover:border-primary/50 hover:text-primary"
                  }`}
                >
                  {days}d
                </button>
              );
            })}
          </div>
          {renderTimeNotice("end", endDate, onEndDateChange)}
          <p className="mt-1 text-xs text-muted">{ledgerLabel(endDate)}</p>
        </div>
      </div>
      {utcOffset && <p className="text-xs text-muted">Times are in your local timezone ({utcOffset}).</p>}

      <div>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            checked={hasCliff}
            onChange={(e) => {
              setHasCliff(e.target.checked);
              onCliffDateChange(e.target.checked ? new Date(startDate.getTime() + ONE_DAY_MS) : null);
            }}
            className="h-4 w-4 rounded border-border bg-background accent-primary"
          />
          Add a cliff date (no funds withdrawable before this date)
        </label>
        {hasCliff && (
          <div className="mt-2">
            <label className="sr-only" htmlFor="cliff-date">
              Cliff date
            </label>
            <input
              id="cliff-date"
              type="datetime-local"
              value={toLocalInputValue(cliffDate ?? startDate)}
              onChange={(e) => applyLocalValue("cliff", e.target.value, onCliffDateChange)}
              className="input-field"
            />
            <button
              type="button"
              onClick={() => {
                // Only the cliff is cleared; start and end are left as they are.
                setHasCliff(false);
                onCliffDateChange(null);
              }}
              className="mt-2 rounded-lg border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-primary/50 hover:text-primary"
            >
              Clear cliff
            </button>
            {cliffDate && cliffDate.getTime() >= startDate.getTime() && (
              <p className="mt-1 text-xs text-muted" data-testid="cliff-delay">
                Cliff delay: {formatDistanceStrict(cliffDate, startDate)} after the start
              </p>
            )}
            {cliffDate && <p className="mt-1 text-xs text-muted">{ledgerLabel(cliffDate)}</p>}
          </div>
        )}
      </div>

      {orderError && <p className="text-xs text-danger">{orderError}</p>}
      {startInPastWarning && <p className="text-xs text-warning">{startInPastWarning}</p>}
    </div>
  );
}
