import assert from "node:assert/strict";
import { test } from "node:test";
import { displayName, plural, realnessLevel, usd, usdShort } from "../shared/format.js";

test("dollars are shortened without odd steps", () => {
  assert.equal(usd(1234.5), "$1,235");
  assert.equal(usd(undefined), "$0");
  assert.equal(usdShort(9_500), "$9,500");
  assert.equal(usdShort(682_300), "$682K");
  assert.equal(usdShort(999_700), "$1.00M"); // not "$1000K"
  assert.equal(usdShort(4_912_345), "$4.91M");
  assert.equal(usdShort(12_340_000), "$12.3M");
});

test("a pool is named by its token, unless the other side matters", () => {
  assert.equal(displayName("CATE / SOL"), "CATE");
  assert.equal(displayName("TRUMP / USDC"), "TRUMP / USDC");
  assert.equal(displayName(undefined), "");
});

test("counts read naturally", () => {
  assert.equal(plural(1, "wallet"), "1 wallet");
  assert.equal(plural(0, "wallet"), "0 wallets");
  assert.equal(plural(40, "wallet"), "40 wallets");
});

test("colours change at 80% and 60%", () => {
  assert.deepEqual([100, 80, 79.9, 60, 59.9, 0].map(realnessLevel), [
    "good",
    "good",
    "mixed",
    "mixed",
    "poor",
    "poor",
  ]);
});
