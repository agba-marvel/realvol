import assert from "node:assert/strict";
import { test } from "node:test";
import { groupByWallet, measureVolume, percent } from "../lib/metrics.js";

const trade = (wallet, side, usd, flagged = false) => ({ wallet, side, usd, flagged });
const repeat = (count, ...args) => Array.from({ length: count }, () => trade(...args));
const measure = (trades, options) => measureVolume(groupByWallet(trades), options);

test("every dollar lands in exactly one bucket", () => {
  const { buckets, realVolume, totalUsd } = measure([
    ...repeat(6, "bot", "buy", 100),
    ...repeat(6, "bot", "sell", 90),
    ...repeat(2, "bot", "buy", 50, true),
    ...["a", "b", "c", "d", "e", "f"].map((wallet) => trade(wallet, "buy", 40)),
  ]);

  assert.equal(totalUsd, 1480);
  assert.equal(buckets.flagged.usd, 100);
  assert.equal(buckets.roundTrip.usd, 1080); // 2 × min(600 bought, 540 sold)
  assert.equal(buckets.concentrated.usd, 220); // the bot's other 60, and the next four wallets' 160
  assert.equal(buckets.organic.usd, 80);
  assert.equal(realVolume.usd, 300); // everything but round-trip and flagged
});

test("a wallet needs five buys and five sells to count as round-trip", () => {
  const wallet = (buys, sells) => [
    ...repeat(buys, "bot", "buy", 10),
    ...repeat(sells, "bot", "sell", 10),
  ];
  assert.equal(measure(wallet(5, 5)).buckets.roundTrip.usd, 100);
  assert.equal(measure(wallet(4, 50)).buckets.roundTrip.usd, 0);
  assert.equal(measure(wallet(50, 4)).buckets.roundTrip.usd, 0);
  assert.equal(measure(wallet(2, 2), { minSide: 2 }).buckets.roundTrip.usd, 40);
});

test("flagged trades don't help a wallet reach five", () => {
  const trades = [
    ...repeat(4, "bot", "buy", 10),
    ...repeat(1, "bot", "buy", 10, true),
    ...repeat(5, "bot", "sell", 10),
  ];
  assert.equal(measure(trades).buckets.roundTrip.usd, 0);
});

test("arbitrage-like wallets are never round-trip or among the busiest wallets", () => {
  const trades = [
    ...repeat(10, "arbitrage", "buy", 500),
    ...repeat(10, "arbitrage", "sell", 500),
    ...repeat(1, "holder", "buy", 1000),
  ];
  const metrics = measure(trades, { arbitragePools: new Map([["arbitrage", 7]]) });

  assert.equal(metrics.buckets.roundTrip.usd, 0);
  assert.equal(metrics.buckets.concentrated.usd, 1000);
  assert.equal(metrics.arbitrage.usd, 10_000);
  assert.equal(metrics.topWallets[0].label, "arbitrage-like");
  assert.equal(metrics.topWallets[0].arbitragePools, 7);
});

test("wallets are described by how they trade", () => {
  const { topWallets } = measure([
    ...repeat(5, "bot", "buy", 100),
    ...repeat(5, "bot", "sell", 100),
    ...repeat(10, "seller", "sell", 20),
    ...repeat(10, "buyer", "buy", 10),
    ...repeat(1, "visitor", "buy", 5),
  ]);
  assert.deepEqual(
    topWallets.map(({ address, label }) => [address, label]),
    [
      ["bot", "round-trip"],
      ["seller", "one-sided seller"],
      ["buyer", "one-sided buyer"],
      ["visitor", ""],
    ],
  );
});

test("percentages have one decimal and never divide by zero", () => {
  assert.equal(percent(1, 3), 33.3);
  assert.equal(percent(5, 0), 0);
  assert.equal(measure([]).realVolume.pct, 0);
});
