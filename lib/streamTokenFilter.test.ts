import { describe, expect, it } from "vitest";
import type { Stream } from "@/types";
import { filterStreamsByTokenContract } from "./streamTokenFilter";

function makeStream(id: string, contractId: string): Stream {
  return {
    id,
    sender: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    recipient: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
    token: { contractId, symbol: "TKN", decimals: 7 },
    totalAmount: "10000000",
    withdrawnAmount: "0",
    startLedger: 100,
    endLedger: 200,
    startTime: 0,
    endTime: 0,
    cancellable: true,
    status: "active",
  };
}

describe("filterStreamsByTokenContract", () => {
  it("filters streams matching the selected token contract ID", () => {
    const streams = [makeStream("1", "CTOKEN_A"), makeStream("2", "CTOKEN_B")];
    expect(filterStreamsByTokenContract(streams, "CTOKEN_B").map((s) => s.id)).toEqual(["2"]);
    expect(filterStreamsByTokenContract(streams, "")).toHaveLength(2);
  });
});
