import { describe, expect, it } from "vitest";
import { buildApiUrl } from "./apiBaseUrl";

describe("buildApiUrl", () => {
  it("preserves base path prefixes when joining endpoint paths", () => {
    expect(buildApiUrl("https://api.example.com/v1/indexer/", "/streams/42")).toBe(
      "https://api.example.com/v1/indexer/streams/42"
    );
    expect(buildApiUrl("https://api.example.com", "stats")).toBe("https://api.example.com/stats");
  });
});
