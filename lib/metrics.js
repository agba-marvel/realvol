// Turns a list of trades into RealVol's numbers. Every dollar lands in exactly one bucket:
//
//   flagged       trades CoinGecko marks as anomalous
//   round-trip    for each wallet with 5+ buys and 5+ sells: 2 × min(bought, sold), without
//                 flagged trades. This is money that went in and came straight back out.
//   concentrated  everything else the five busiest wallets traded
//   organic       the rest
//
// Real volume = total − round-trip − flagged. Bots that spread their trades over many wallets are
// missed, so round-trip is a minimum and real volume is an upper bound.
import { RULES } from "./config.js";

const THRESHOLDS = [1, 3, 5, 10, 20]; // other minSide values an X-ray reports, for comparison
const ONE_SIDED_MIN_TRADES = 10;

/** percent(1, 3) → 33.3 */
export const percent = (part, whole) => (whole > 0 ? Number(((100 * part) / whole).toFixed(1)) : 0);

export const sum = (items, getValue) => items.reduce((total, item) => total + getValue(item), 0);

const newWallet = (address) => ({
  address,
  trades: 0,
  buys: 0,
  sells: 0,
  usd: 0,
  // The same again without flagged trades, which is what round-trip is measured on.
  clean: { usd: 0, buys: 0, sells: 0, boughtUsd: 0, soldUsd: 0 },
});

/** Adds the trades up per wallet, busiest wallet first. */
export function groupByWallet(trades) {
  const wallets = new Map();
  const ledger = { tradeCount: trades.length, totalUsd: 0, flaggedUsd: 0, flaggedTrades: 0 };

  for (const { wallet: address, side, usd, flagged } of trades) {
    if (!wallets.has(address)) wallets.set(address, newWallet(address));
    const wallet = wallets.get(address);
    const isBuy = side === "buy";
    const isSell = side === "sell";

    ledger.totalUsd += usd;
    wallet.usd += usd;
    wallet.trades++;
    if (isBuy) wallet.buys++;
    if (isSell) wallet.sells++;

    if (flagged) {
      ledger.flaggedUsd += usd;
      ledger.flaggedTrades++;
      continue;
    }
    wallet.clean.usd += usd;
    if (isBuy) {
      wallet.clean.buys++;
      wallet.clean.boughtUsd += usd;
    }
    if (isSell) {
      wallet.clean.sells++;
      wallet.clean.soldUsd += usd;
    }
  }
  return { ...ledger, wallets: [...wallets.values()].sort((a, b) => b.usd - a.usd) };
}

/** The dollars that went in and came straight back out through one wallet. */
export function roundTripUsd({ clean }, minSide = RULES.minSide) {
  if (clean.buys < minSide || clean.sells < minSide) return 0;
  return 2 * Math.min(clean.boughtUsd, clean.soldUsd);
}

function describeWallet(wallet, countedRoundTripUsd) {
  if (countedRoundTripUsd > 0 && countedRoundTripUsd >= wallet.clean.usd / 2) return "round-trip";
  if (wallet.sells >= ONE_SIDED_MIN_TRADES && !wallet.buys) return "one-sided seller";
  if (wallet.buys >= ONE_SIDED_MIN_TRADES && !wallet.sells) return "one-sided buyer";
  return "";
}

/**
 * Splits a pool's volume into the four buckets.
 *
 * `arbitragePools` maps a wallet to the number of trending pools it round-trips in, if that's known.
 * Those wallets keep prices in line rather than fake demand, so they never count as round-trip or
 * as one of the busiest wallets.
 */
export function measureVolume(ledger, { minSide = RULES.minSide, arbitragePools = null } = {}) {
  const { wallets, totalUsd, flaggedUsd } = ledger;
  const isArbitrage = (wallet) => arbitragePools?.has(wallet.address) ?? false;
  const countedRoundTripUsd = (wallet, threshold = minSide) =>
    isArbitrage(wallet) ? 0 : roundTripUsd(wallet, threshold);
  const share = (usd) => ({ usd: Math.round(usd), pct: percent(usd, totalUsd) });

  const busiest = wallets.filter((wallet) => !isArbitrage(wallet)).slice(0, RULES.topWallets);
  const arbitrage = wallets.filter(isArbitrage);

  const roundTrip = sum(wallets, (wallet) => countedRoundTripUsd(wallet));
  const concentrated = sum(busiest, (wallet) =>
    Math.max(0, wallet.clean.usd - countedRoundTripUsd(wallet)),
  );
  const organic = Math.max(0, totalUsd - flaggedUsd - roundTrip - concentrated);
  const real = Math.max(0, totalUsd - flaggedUsd - roundTrip);

  return {
    tradesAnalysed: ledger.tradeCount,
    uniqueWallets: wallets.length,
    totalUsd: Math.round(totalUsd),
    buckets: {
      organic: share(organic),
      concentrated: share(concentrated),
      roundTrip: {
        ...share(roundTrip),
        wallets: wallets.filter((wallet) => countedRoundTripUsd(wallet) > 0).length,
      },
      flagged: { ...share(flaggedUsd), trades: ledger.flaggedTrades },
    },
    realVolume: share(real),
    concentration: {
      topN: RULES.topWallets,
      topSharePct: percent(
        sum(busiest, (wallet) => wallet.usd),
        totalUsd,
      ),
      top1Pct: percent(busiest[0]?.usd ?? 0, totalUsd),
    },
    arbitrage: { ...share(sum(arbitrage, (wallet) => wallet.usd)), wallets: arbitrage.length },
    rules: { minSide, topN: RULES.topWallets },
    byThreshold: THRESHOLDS.map((threshold) => ({
      minSide: threshold,
      ...share(sum(wallets, (wallet) => countedRoundTripUsd(wallet, threshold))),
    })),
    topWallets: wallets.slice(0, 10).map((wallet) => ({
      address: wallet.address,
      trades: wallet.trades,
      buys: wallet.buys,
      sells: wallet.sells,
      volumeUsd: Math.round(wallet.usd),
      sharePct: percent(wallet.usd, totalUsd),
      roundTripUsd: Math.round(countedRoundTripUsd(wallet)),
      label: isArbitrage(wallet)
        ? "arbitrage-like"
        : describeWallet(wallet, countedRoundTripUsd(wallet)),
      arbitragePools: arbitragePools?.get(wallet.address) ?? 0,
    })),
  };
}
