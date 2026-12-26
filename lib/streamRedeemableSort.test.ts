import { describe, expect, it } from "vitest";
import type { Stream } from "@/types";
import { computeRedeemableBaseUnits, sortByRedeemableBalance } from "./streamRedeemableSort";

function makeStream(id: string, overrides: Partial<Stream> = {}): Stream {
  return {
    id,
    sender: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    recipient: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
    token: { contractId: "CTOKEN", symbol: "XLM", decimals: 7 },
    totalAmount: "1000",
    withdrawnAmount: "0",
    startLedger: 100,
    endLedger: 200,
    startTime: 0,
    endTime: 0,
    cancellable: true,
    status: "active",
    ...overrides,
  };
}

describe("streamRedeemableSort", () => {
  it("computes redeemable balance and sorts descending", () => {
    const s1 = makeStream("1", { totalAmount: "1000", withdrawnAmount: "400" });
    const s2 = makeStream("2", { totalAmount: "2000", withdrawnAmount: "0" });
    const s3 = makeStream("3", { status: "cancelled" });

    expect(computeRedeemableBaseUnits(s1, 150)).toBe(100n);
    expect(computeRedeemableBaseUnits(s2, 150)).toBe(1000n);
    expect(computeRedeemableBaseUnits(s3, 150)).toBe(0n);

    const sorted = sortByRedeemableBalance([s1, s3, s2], 150);
    expect(sorted.map((s) => s.id)).toEqual(["2", "1", "3"]);
  });
});
