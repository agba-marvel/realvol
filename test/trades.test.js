import assert from "node:assert/strict";
import { test } from "node:test";
import { TradeReader } from "../lib/trades.js";
import { address, crowd, pool, trades, useFakeCoinGecko } from "./fake-coingecko.js";

const countIds = (sample) => new Set(sample.trades.map((trade) => trade.id)).size;

test("a quiet pool is read in full with one page per window", async (t) => {
  const asked = useFakeCoinGecko(t, { pools: [pool("quiet", crowd("fan", 100, 10))] });
  const sample = await new TradeReader(address("quiet")).readUpTo(60);

  assert.equal(sample.trades.length, 100);
  assert.equal(sample.complete, true);
  assert.equal(sample.pagesRead, 12);
  assert.equal(asked.length, 12);
});

test("windows that finish early leave their pages to the busy one", async (t) => {
  const rush = trades("whale", "buy", 2000, 1, { hoursAgo: 5 });
  useFakeCoinGecko(t, { pools: [pool("rush", rush)] });
  const sample = await new TradeReader(address("rush")).readUpTo(60);

  assert.equal(sample.trades.length, 2000); // 7 pages, all from the same two hours
  assert.equal(sample.pagesRead, 18);
  assert.equal(sample.complete, true);
});

test("a second read carries on where the first one stopped", async (t) => {
  const asked = useFakeCoinGecko(t, { pools: [pool("busy", crowd("fan", 9000, 1))] });
  const reader = new TradeReader(address("busy"));
  const first = await reader.readUpTo(12);
  const second = await reader.readUpTo(60);

  assert.equal(first.pagesRead, 12);
  assert.equal(first.complete, false);
  assert.equal(second.trades.length, 9000);
  assert.equal(second.complete, true);
  assert.equal(asked.length, second.pagesRead); // no page was fetched twice
});

test("a trade returned by two neighbouring windows is counted once", async (t) => {
  const everyMinute = Array.from({ length: 24 * 60 }, (_, minute) =>
    trades("steady", "buy", 1, 1, { hoursAgo: minute / 60 }),
  ).flat();
  useFakeCoinGecko(t, { pools: [pool("steady", everyMinute)] });
  const sample = await new TradeReader(address("steady")).readUpTo(60);
  assert.equal(sample.trades.length, countIds(sample));
});
