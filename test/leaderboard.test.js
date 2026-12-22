import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLeaderboard } from "../lib/leaderboard.js";
import { address, backAndForth, crowd, pool, useFakeCoinGecko } from "./fake-coingecko.js";

const names = (board) => board.pools.map((row) => row.name.replace(" / SOL", ""));

test("pools are ranked by how real their volume is, not by size or trending order", async (t) => {
  useFakeCoinGecko(t, {
    pools: [
      pool("faked", [...backAndForth("bot", 50, 1000), ...crowd("faked", 20, 100)]),
      pool("mixed", [...backAndForth("bot2", 10, 50), ...crowd("mixed", 100, 20)]),
      pool("honest", crowd("honest", 50, 10)),
    ],
  });
  const board = await buildLeaderboard();

  assert.deepEqual(names(board), ["honest", "mixed", "faked"]);
  assert.deepEqual(
    board.pools.map((row) => [row.trendingRank, row.realRank, row.rankChange]),
    [
      [3, 1, 2],
      [2, 2, 0],
      [1, 3, -2],
    ],
  );
  assert.equal(board.summary.biggestDrop.name, "faked / SOL");
  assert.equal(board.summary.heavyRoundTrip, 2);
  assert.equal(board.summary.mostlyRoundTrip, 1);
});

test("a wallet round-tripping in five pools is arbitrage; in four, it still counts", async (t) => {
  const pools = ["one", "two", "three", "four", "five"].map((name, index) =>
    pool(name, [
      ...crowd(name, 30, 10),
      ...backAndForth("arbitrage", 5, 100),
      ...(index < 4 ? backAndForth("bot", 5, 100) : []),
    ]),
  );
  useFakeCoinGecko(t, { pools });
  const board = await buildLeaderboard();

  assert.deepEqual(board.arbitrageWallets, [{ address: address("arbitrage"), pools: 5 }]);
  assert.deepEqual(
    board.multiPoolWallets.map((wallet) => [wallet.pools, wallet.arbitrageLike]),
    [
      [5, true],
      [4, false],
    ],
  );
  const row = (name) => board.pools.find((entry) => entry.name === `${name} / SOL`);
  assert.equal(row("one").roundTripWallets, 1); // the bot, not the arbitrage wallet
  assert.equal(row("five").buckets.roundTrip, 0);
});

test("the most suspicious busy pools are read as deeply as an X-ray", async (t) => {
  useFakeCoinGecko(t, {
    pools: [
      pool("botted", [...backAndForth("bot", 3000, 100), ...crowd("botted", 3000, 10)]),
      pool("popular", crowd("popular", 6000, 10)),
    ],
  });
  const { pools } = await buildLeaderboard();
  const [popular, botted] = pools;

  assert.equal(botted.deepRead, true);
  assert.equal(botted.tradesAnalysed, 9000);
  assert.equal(popular.deepRead, false);
  assert.equal(popular.pagesRead, 12);
});

test("a pool that can't be read, or has no trades, is listed last without a score", async (t) => {
  useFakeCoinGecko(t, {
    pools: [
      pool("broken", crowd("broken", 5, 10)),
      pool("dead", []),
      pool("fine", crowd("fine", 5, 10)),
    ],
    respond: (path) =>
      path.startsWith(`/pools/${address("broken")}`) ? new Response("{}", { status: 403 }) : null,
  });
  const board = await buildLeaderboard();

  assert.deepEqual(names(board), ["fine", "broken", "dead"]);
  assert.equal(board.summary.pools, 1);
  assert.match(board.pools[1].error, /CoinGecko 403/);
  assert.match(board.pools[2].error, /no trades/);
  assert.equal(board.pools[2].realPct, undefined);
});

test("the median of an even number of pools is halfway between the middle two", async (t) => {
  useFakeCoinGecko(t, {
    pools: [
      pool("real", crowd("real", 10, 10)),
      pool("half", [...backAndForth("bot", 5, 10), ...crowd("half", 10, 10)]),
    ],
  });
  assert.equal((await buildLeaderboard()).summary.medianRealPct, 75); // between 100 and 50
});
