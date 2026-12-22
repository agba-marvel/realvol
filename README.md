# RealVol

**How much of Solana's trending volume is real?**

Volume bots are sold openly to Solana memecoin projects. A handful of wallets buy and sell the same token all day, the 24h volume looks huge, the token climbs the trending lists, and real buyers read that as demand. RealVol takes Solana's trending pools, reads every pool's last 24 hours of trades wallet by wallet, and shows how much of the volume is real.

- **Live app:** https://realvol.vercel.app
- **Track:** Analytics, Data & Media (Long Tail hackathon, CoinGecko API × Superteam)
- **Demo video (2:56):** https://x.com/Marvelblaq7/status/2129944954856214647
- **Built:** from scratch during the hackathon, starting 1 December 2026 (see the commit history).

## What it does

1. **Realness leaderboard** (home page). All 20 Solana trending pools, re-ranked by the share of their volume that is real. Each row shows its trending rank, its real rank and how far it moved, with the volume split into four colours. A headline sentence sums up the day, the "biggest faller" is called out, and a **Same wallets, many pools** section lists wallets that round-trip in three or more trending pools at once.
2. **Volume X-ray** (`/?address=…`). Paste any Solana token or pool address, or tap a pool on the leaderboard. You get its 24h volume split into **organic, concentrated, round-trip and flagged**, an estimate of real dollars, a plain-English verdict, the top 10 wallets with buy/sell bars and labels, and the exact rules used.
3. **Share cards.** One tap makes a 1200×675 PNG: today's report card (from the leaderboard) or a single token's X-ray card. On iPhone it opens the share sheet with the image attached. The daily card is also the site's link preview, so pasting the link on X shows it.

Plus: works on any screen from a 320px phone to a desktop (on a mouse-and-keyboard screen every trending pool is visible at once), light and dark mode (follows your device, remembered), and animations that switch off when the device asks for reduced motion.

## Screenshots

<p>
  <img src="docs/screenshots/leaderboard.png" width="260" alt="Bottom of the realness leaderboard: BB84 trending #1 but #16 for realness, TRUMP / USDC last">
  <img src="docs/screenshots/xray.png" width="260" alt="Volume X-ray of TRUMP / USDC">
  <img src="docs/screenshots/wallets.png" width="260" alt="Top wallets with round-trip and arbitrage-like labels">
</p>

The bottom of the leaderboard (BB84 is trending #1 but ranks #16 for real volume; TRUMP / USDC is last at 85.9% round-trip), its Volume X-ray, and the wallets behind it (iPhone, 3 Dec 2026).

![Daily report card](docs/screenshots/card.png)

Today's report card, shared from the leaderboard. Each X-ray has its own card too ([example](docs/screenshots/xray-card.png)).

Today's live report card, rendered on request: https://realvol.vercel.app/api/card

## How the numbers are calculated

For each pool, RealVol reads the last 24 hours of trades and groups them by the wallet that sent each transaction. Every dollar of volume goes into exactly one of four buckets:

| Bucket | Rule |
|---|---|
| **Flagged** | Trades CoinGecko marks `is_anomalous`. |
| **Round-trip** | For each wallet with **5+ buys and 5+ sells** (non-flagged trades): `2 × min(buy USD, sell USD)`. This is volume that went in and came straight back out. |
| **Concentrated** | The rest of the top 5 wallets' volume. |
| **Organic** | Everything else. |

**Real volume = total − round-trip − flagged.** On the X-ray, real dollars ≈ the pool's reported 24h volume × the real share.

Decisions that came from the data, not guesses:

- **5+ buys and 5+ sells.** A looser 1+/1+ rule labelled 58% of one normal pool as round-trip, so it was dropped.
- **Arbitrage-like wallets are left out of round-trip.** One wallet round-tripped in 19–20 of the 20 trending pools on the same day, including tokenized stocks. That is an arbitrage bot keeping prices in line, not a project faking its own volume. Any wallet that round-trips in **5 or more** of the day's trending pools is labelled *arbitrage-like* and not counted as round-trip. The X-ray reads this list from the cached leaderboard.
- **The leaderboard ranks by realness (real %), not real dollars.** Ranking by real dollars mostly measured pool size.
- **CoinGecko's anomaly flag is almost always 0%** on these pools, so it stays as a small bucket rather than the main signal.

Every cut-off above, and how much is read and cached, is set in one place: `lib/config.js`.

**Honesty rules.** Round-trip volume is a *wash-trading signal, not proof*. Bots that spread their trades across many wallets will be missed, so the suspicious share is a **minimum** and the real share is an upper bound. The rules are printed on every X-ray.

**Coverage.** Busy pools can have more trades than RealVol reads, so the last 24 hours are split into 12 two-hour windows and read evenly. A shallow read undercounts round-trip (smaller bots don't reach 5 buys and 5 sells in the sample), which is why the most suspicious pools on the leaderboard get the same deep read as an X-ray. Quiet pools are read in full; busy ones get a sample from every part of the day. Each X-ray shows what percentage of the reported 24h volume was analysed.

## How CoinGecko API is used

CoinGecko's onchain (GeckoTerminal) data is the whole product: every number on the site comes from it. All calls go through `lib/coingecko.js` to `https://pro-api.coingecko.com/api/v3` with the key in the `x-cg-pro-api-key` header.

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/trending_pools` | The 20 pools on the leaderboard and their trending order. |
| `GET /onchain/networks/solana/pools/{pool}` | A pool's reported 24h volume, liquidity and DEX; also tells a pool address apart from a token address. |
| `GET /onchain/networks/solana/tokens/{token}/pools` | Maps a pasted token address to its busiest pool. |
| `GET /onchain/networks/solana/pools/{pool}/trades/range` | The core data: every trade in a time window with the sender wallet (`tx_from_address`), `kind` (buy/sell), `volume_in_usd`, `block_timestamp` and `is_anomalous`. Read with `per_page=300`, `include_anomalous=true` and `cursor` paging. |
| `GET /onchain/networks/solana/pools/{pool}/trades` (`trading_period=1d`) | Only used by the two diagnostics, `/api/compare` and `/api/datatest`. It confirmed that `/trades/range` returns the same trades, including sub-$1 ones. |

**Call budget and caching.** The leaderboard reads up to 12 pages per pool across 20 pools, 4 pools at a time (about 240 calls). The (up to) 4 pools that look most round-trip are then read on to 60 pages, the same depth as an X-ray, so the leaderboard, the share card and the X-ray agree on the pools people share (at most about 190 more calls). It is cached for 20 minutes. An X-ray reads up to 60 pages and is cached for 15 minutes. Both use Vercel's CDN cache (`s-maxage`) plus an in-memory cache, and visitors who arrive while something is being built share that one build. Rate limits, server errors and timeouts are retried with backoff. "Powered by CoinGecko API" (wording from CoinGecko's attribution guide, linked to coingecko.com/en/api) sits under the leaderboard, under every X-ray, in the page footer and on every share card.

## How Solana is used

RealVol is built entirely on **Solana onchain data**: trades on Solana DEX pools, read through CoinGecko's onchain API.

- **Wallet-level analysis.** Every trade carries the Solana wallet that signed it. Round-trip detection, top-wallet concentration and the cross-pool "same wallets, many pools" view all group trades by those Solana addresses.
- **Solana addresses as input.** The X-ray accepts any Solana token mint or pool address (base58, checked before calling the API).
- **Solana's trending lists** are the starting point: RealVol checks the exact list buyers look at.

RealVol doesn't need a wallet connection or any transactions: it reads Solana's public trade history and makes it understandable.

## Run it yourself

You need Node.js 18+ and a CoinGecko API key on a plan that includes `/trades/range` (Analyst or above).

**Locally**

```bash
git clone https://github.com/agba-marvel/realvol.git
cd realvol
npm install
cp .env.example .env          # then put your key in .env
npx vercel dev                # serves index.html and /api on http://localhost:3000
```

The first leaderboard load reads about 240 pages of trades, so it takes a while; after that it's cached for 20 minutes.

**Tests**

```bash
npm test                      # no API key or network needed
```

They run the real code against a stand-in for CoinGecko, and cover the four buckets and their cut-offs, trade sampling, ranking, caching, retries and the main error messages.

**On Vercel**

1. Import the repo into Vercel (Framework Preset: **Other**, no build command).
2. Add the environment variable `COINGECKO_API_KEY`.
3. Deploy and open the URL.

The key is only read from `process.env.COINGECKO_API_KEY` on the server. It never reaches the browser and is never committed (`.env` is git-ignored; `.env.example` shows the name only).

## API routes

| Route | Returns |
|---|---|
| `GET /api/leaderboard` | Trending pools ranked by real %, headline stats, multi-pool wallets. |
| `GET /api/xray?address=<token or pool>` | One pool's buckets, top wallets, coverage and rules. Options: `minSide` (default 5). |
| `GET /api/card` | Today's report card, PNG 1200×675. |
| `GET /api/card?address=<token or pool>` | One token's X-ray card, PNG. |
| `GET /api/trending` | Solana trending pools, unprocessed. |
| `GET /api/compare?pool=<address>` | Diagnostic: `/trades` vs `/trades/range` for the last few hours. |
| `GET /api/datatest` | The original Step 1 data test (HTML report; `?format=json`). |

## Project structure

```
index.html            the page's markup
assets/               its styles and scripts
  app.js              loads the data, switches between the leaderboard and an X-ray
  leaderboard.js      draws the leaderboard
  xray.js             draws an X-ray
  share.js            the share button
  ui.js               small building blocks the others use
  styles.css
api/                  Vercel serverless functions, one per route above
lib/
  config.js           every cut-off, reading limit and cache time
  coingecko.js        CoinGecko client: the endpoints, retries and timeouts
  trades.js           reads 24 hours of trades over 12 time windows
  metrics.js          the four buckets, wallet labels, concentration
  leaderboard.js      builds the leaderboard, finds arbitrage-like wallets
  xray.js             builds an X-ray
  card.js             share card layouts (@vercel/og)
  cache.js, http.js   caching, errors and other plumbing for the functions
shared/format.js      wording and formatting used by both the page and the share cards
test/                 automated tests (`npm test`)
fonts/                Archivo Black and Inter (SIL Open Font License)
```

## Limits

- Round-trip is a signal, not proof, and is a lower bound (see above).
- Very busy pools are sampled rather than read in full; coverage is shown.
- Results change through the day as trading moves.

Powered by [CoinGecko API](https://www.coingecko.com/en/api?utm_source=realvol&utm_medium=referral).
