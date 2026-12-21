import type { Stream } from "@/types";

export function computeRedeemableBaseUnits(stream: Stream, currentLedger: number): bigint {
  if (stream.status === "cancelled" || stream.status === "scheduled") {
    return 0n;
  }
  const total = BigInt(stream.totalAmount);
  const withdrawn = BigInt(stream.withdrawnAmount);
  if (currentLedger <= stream.startLedger) {
    return 0n;
  }
  if (stream.cliffLedger !== undefined && currentLedger < stream.cliffLedger) {
    return 0n;
  }
  if (currentLedger >= stream.endLedger) {
    const remaining = total - withdrawn;
    return remaining > 0n ? remaining : 0n;
  }
  const span = BigInt(Math.max(1, stream.endLedger - stream.startLedger));
  const elapsed = BigInt(currentLedger - stream.startLedger);
  const accrued = (total * elapsed) / span;
  const available = accrued - withdrawn;
  return available > 0n ? available : 0n;
}

export function sortByRedeemableBalance(streams: readonly Stream[], currentLedger: number): Stream[] {
  return [...streams].sort((a, b) => {
    const diff = computeRedeemableBaseUnits(b, currentLedger) - computeRedeemableBaseUnits(a, currentLedger);
    if (diff > 0n) return 1;
    if (diff < 0n) return -1;
    return a.id.localeCompare(b.id);
  });
}
