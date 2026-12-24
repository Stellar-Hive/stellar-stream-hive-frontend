import type { Stream } from "@/types";

export function filterStreamsByTokenContract(streams: readonly Stream[], contractId: string | null | undefined): Stream[] {
  const target = contractId?.trim();
  if (!target) {
    return [...streams];
  }
  return streams.filter((s) => s.token.contractId === target);
}
