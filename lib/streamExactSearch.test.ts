import { describe, expect, it } from "vitest";
import type { Stream } from "@/types";
import { searchStreamsWithExactId } from "./streamExactSearch";

function makeStream(id: string): Stream {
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
    status: "active",
  };
}

describe("searchStreamsWithExactId", () => {
  it("places exact stream ID matches before partial substring matches", () => {
    const streams = [makeStream("104"), makeStream("42"), makeStream("420")];
    const results = searchStreamsWithExactId(streams, "42");
    expect(results.map((s) => s.id)).toEqual(["42", "420"]);
  });

  it("returns all streams when query is blank", () => {
    const streams = [makeStream("1"), makeStream("2")];
    expect(searchStreamsWithExactId(streams, "   ")).toHaveLength(2);
  });
});
