"use client";

import { useState } from "react";
import { LiveBalance } from "@/components/stream/LiveBalance";
import { StreamProgress } from "@/components/stream/StreamProgress";
import { useLiveBalance } from "@/hooks/useLiveBalance";
import { AVERAGE_LEDGER_SECONDS, estimateCurrentLedger } from "@/lib/streaming";
import type { LedgerSnapshot } from "@/lib/stellar";
import { formatBaseUnits, formatNumber } from "@/lib/format";

const DEMO_TOTAL_XLM = 10_000;
const DEMO_TOTAL_BASE_UNITS = (BigInt(DEMO_TOTAL_XLM) * 10_000_000n).toString(); // 7-decimal fixed point
const DEMO_DURATION_DAYS = 30;
const DEMO_ELAPSED_DAYS = 4.5; // how far "into" the demo stream we start, purely for a compelling initial view
const DEMO_REFERENCE_LEDGER = 1_000_000;

// A second, smaller scenario that demonstrates a cliff: nothing is
// withdrawable until the cliff passes, even though accrual has been running
// since day zero. Once the cliff passes, everything accrued unlocks at once.
const CLIFF_DEMO_TOTAL_XLM = 2_000;
const CLIFF_DEMO_TOTAL_BASE_UNITS = (BigInt(CLIFF_DEMO_TOTAL_XLM) * 10_000_000n).toString();
const CLIFF_DEMO_DURATION_DAYS = 14;
const CLIFF_DEMO_CLIFF_DAYS = 3;
const CLIFF_DEMO_ELAPSED_DAYS = 1.5; // started, but still before the cliff

function daysToLedgers(days: number): number {
  return Math.floor((days * 86400) / AVERAGE_LEDGER_SECONDS);
}

/**
 * A purely client-side, no-wallet-required simulation of a stream accruing,
 * used on the landing page to demonstrate the product's signature feel. This
 * is clearly labeled as a demo and never touches the network or real data.
 *
 * Supports manual pause/resume: pausing freezes the simulated ledger at its
 * current estimated position; resuming re-anchors the reference to "now" at
 * that same position so time picks back up without jumping.
 */
export function LiveDemo() {
  const [reference, setReference] = useState<LedgerSnapshot>(() => ({
    ledger: DEMO_REFERENCE_LEDGER,
    timestampMs: Date.now(),
  }));
  const [isPaused, setIsPaused] = useState(false);

  const elapsedLedgers = daysToLedgers(DEMO_ELAPSED_DAYS);
  const totalDurationLedgers = daysToLedgers(DEMO_DURATION_DAYS);
  const baseStartLedger = DEMO_REFERENCE_LEDGER - elapsedLedgers;
  const startLedger = baseStartLedger + (reference.ledger - DEMO_REFERENCE_LEDGER);
  const endLedger = startLedger + totalDurationLedgers;

  const cliffElapsedLedgers = daysToLedgers(CLIFF_DEMO_ELAPSED_DAYS);
  const cliffDurationLedgers = daysToLedgers(CLIFF_DEMO_DURATION_DAYS);
  const cliffDemoBaseStart = DEMO_REFERENCE_LEDGER - cliffElapsedLedgers;
  const cliffStartLedger = cliffDemoBaseStart + (reference.ledger - DEMO_REFERENCE_LEDGER);
  const cliffEndLedger = cliffStartLedger + cliffDurationLedgers;
  const cliffLedger = cliffStartLedger + daysToLedgers(CLIFF_DEMO_CLIFF_DAYS);

  function togglePause() {
    if (isPaused) {
      // Resume: re-anchor "now" to the frozen position so the clock picks up
      // from where it left off instead of jumping ahead.
      setReference((prev) => ({ ledger: prev.ledger, timestampMs: Date.now() }));
      setIsPaused(false);
    } else {
      // Pause: snapshot the current estimated ledger as the new fixed point.
      const frozenLedger = estimateCurrentLedger({
        lastKnownLedger: reference.ledger,
        lastKnownLedgerTimestampMs: reference.timestampMs,
      });
      setReference({ ledger: frozenLedger, timestampMs: Date.now() });
      setIsPaused(true);
    }
  }

  return (
    <div className="card border-accent/20 bg-gradient-to-br from-surface to-accent/5">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-white">Demo salary stream</p>
          <p className="text-xs text-muted">
            {formatNumber(DEMO_TOTAL_XLM)} XLM over {DEMO_DURATION_DAYS} days · simulated, no wallet needed
          </p>
        </div>
        <button
          type="button"
          onClick={togglePause}
          aria-pressed={isPaused}
          className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
        >
          {isPaused ? "Resume demo" : "Pause demo"}
        </button>
      </div>

      <LiveBalance
        totalAmount={DEMO_TOTAL_BASE_UNITS}
        withdrawnAmount="0"
        startLedger={startLedger}
        endLedger={endLedger}
        tokenSymbol="XLM"
        simulatedReference={reference}
        enabled={!isPaused}
        label="Accrued so far"
      />

      <div className="mt-6">
        <StreamProgress
          totalAmount={DEMO_TOTAL_BASE_UNITS}
          withdrawnAmount="0"
          startLedger={startLedger}
          endLedger={endLedger}
          tokenSymbol="XLM"
          simulatedReference={reference}
          enabled={!isPaused}
        />
      </div>

      <div className="mt-6 border-t border-border pt-5">
        <CliffDemo
          reference={reference}
          enabled={!isPaused}
          startLedger={cliffStartLedger}
          endLedger={cliffEndLedger}
          cliffLedger={cliffLedger}
        />
      </div>
    </div>
  );
}

/**
 * Illustrates a cliff: accrual runs from day zero, but the withdrawable
 * amount stays at zero until the cliff passes, then unlocks everything
 * accrued so far at once. Shown side-by-side so the gap between "accrued"
 * and "eligible to withdraw" is visible while the cliff is pending.
 */
function CliffDemo({
  reference,
  enabled,
  startLedger,
  endLedger,
  cliffLedger,
}: {
  reference: LedgerSnapshot;
  enabled: boolean;
  startLedger: number;
  endLedger: number;
  cliffLedger: number;
}) {
  const state = useLiveBalance({
    totalAmount: BigInt(CLIFF_DEMO_TOTAL_BASE_UNITS),
    withdrawnAmount: 0n,
    startLedger,
    endLedger,
    cliffLedger,
    simulatedReference: reference,
    enabled,
  });

  const cliffPending = !state.isLoading && state.withdrawable === 0n && state.streamed > 0n;

  return (
    <div>
      <p className="text-xs font-medium text-white">Cliff example</p>
      <p className="mt-1 text-xs text-muted">
        {formatNumber(CLIFF_DEMO_TOTAL_XLM)} XLM over {CLIFF_DEMO_DURATION_DAYS} days, with a {CLIFF_DEMO_CLIFF_DAYS}
        -day cliff
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted">Accrued</p>
          <p className="mono-tabular text-lg font-bold">
            {state.isLoading ? "—" : formatBaseUnits(state.streamed, 7, { maxDecimals: 2, minDecimals: 2 })}{" "}
            <span className="text-xs text-muted">XLM</span>
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted">Withdrawable</p>
          <p className="mono-tabular text-lg font-bold">
            {state.isLoading ? "—" : formatBaseUnits(state.withdrawable, 7, { maxDecimals: 2, minDecimals: 2 })}{" "}
            <span className="text-xs text-muted">XLM</span>
          </p>
        </div>
      </div>
      {cliffPending && (
        <p className="mt-2 text-xs text-accent">
          Cliff pending — accrual is running, but nothing unlocks until the cliff passes.
        </p>
      )}
    </div>
  );
}
