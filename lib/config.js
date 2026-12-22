// Every number that decides what RealVol counts, reads and caches, in one place.

export const ATTRIBUTION = "Powered by CoinGecko API";

/** What counts as round-trip, concentrated and arbitrage-like. */
export const RULES = {
  minSide: 5, // buys AND sells a wallet needs before its trading can count as round-trip
  topWallets: 5, // the busiest wallets, whose other trades are "concentrated"
  heavyRoundTripPct: 25, // a pool at or over this is counted in the day's headline
  mostlyRoundTripPct: 50,
  multiPoolMinPools: 3, // round-trips in this many trending pools: listed as a multi-pool wallet
  multiPoolMinUsd: 1000, // ...if it moved at least this much
  multiPoolMaxListed: 10,
  arbitrageMinPools: 5, // round-trips in this many: arbitrage-like, so not counted as round-trip
};

/** How much of a pool's trading is read. One page is up to 300 trades and costs one API call. */
export const SAMPLING = {
  hours: 24,
  windows: 12, // the day is read as 12 two-hour windows
  maxRounds: 12, // rounds run one after another, so this caps how long a read can take
  xrayPages: 60,
  leaderboardPages: 12,
  deepReadPools: 4, // the leaderboard reads this many suspicious pools as deeply as an X-ray
  deepReadMinRoundTripPct: 15, // ...if their first sample is at least this much round-trip
  poolsAtOnce: 4,
};

const MINUTE = 60;

/** Seconds a response stays fresh, then seconds it may still be served while a new one is made. */
export const CACHE = {
  leaderboard: { fresh: 20 * MINUTE, stale: 30 * MINUTE },
  xray: { fresh: 15 * MINUTE, stale: 10 * MINUTE },
  uncheckedXray: { fresh: 1 * MINUTE, stale: 0 }, // made before the arbitrage list was ready
  card: { fresh: 20 * MINUTE, stale: 30 * MINUTE },
  trending: { fresh: 10 * MINUTE, stale: 5 * MINUTE },
  datatest: { fresh: 10 * MINUTE, stale: 5 * MINUTE },
};
