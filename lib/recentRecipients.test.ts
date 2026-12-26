// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { getRecentRecipients, recordRecentRecipient } from "./recentRecipients";

const A = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const B = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const KEY = "stream-hive:recent-recipients";

describe("recentRecipients", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts empty", () => {
    expect(getRecentRecipients()).toEqual([]);
  });

  it("keeps the most recent recipient first without duplicates", () => {
    recordRecentRecipient(A);
    recordRecentRecipient(B);
    recordRecentRecipient(A);
    expect(getRecentRecipients()).toEqual([A, B]);
  });

  it("ignores values that are not valid account addresses", () => {
    recordRecentRecipient("GABC");
    expect(getRecentRecipients()).toEqual([]);
  });

  it("ignores corrupt stored data", () => {
    localStorage.setItem(KEY, "not json");
    expect(getRecentRecipients()).toEqual([]);
  });
});
