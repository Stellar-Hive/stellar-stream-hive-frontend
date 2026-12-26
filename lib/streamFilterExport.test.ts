import { describe, expect, it } from "vitest";
import type { Stream } from "@/types";
import { exportVisibleFilteredStreams } from "./streamFilterExport";

function makeStream(id: string, status: Stream["status"]): Stream {
  return {
    id,
    sender: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    recipient: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
    token: { contractId: "CTOKEN", symbol: "XLM", decimals: 7 },
    totalAmount: "10000000",
    withdrawnAmount: "0",
    startLedger: 100,
    endLedger: 200,
    startTime: 0,
    endTime: 0,
    cancellable: true,
    status,
  };
}

describe("exportVisibleFilteredStreams", () => {
  it("exports only visible filtered streams and flags partial datasets", () => {
    const loaded = [makeStream("1", "active"), makeStream("2", "cancelled")];
    const res = exportVisibleFilteredStreams(loaded, {
      filter: "live",
      query: "1",
      totalAvailable: 10,
    });

    expect(res.exportedCount).toBe(1);
    expect(res.isPartialDataset).toBe(true);
    expect(res.notice).toContain("2 of 10");
    expect(res.csv).toContain("1,active");
    expect(res.csv).not.toContain("2,cancelled");
  });
});
