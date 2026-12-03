# RealVol

**How much of Solana's trending volume is real?**

RealVol re-ranks Solana trending pools by real volume, splitting each pool's 24h volume into organic, round-trip, concentrated and flagged trades. Built for the Long Tail hackathon (CoinGecko API × Superteam), Analytics, Data & Media track.

> Work in progress: realness leaderboard, Volume X-ray and share cards are live. The full README (setup, how CoinGecko API is used, how Solana is used, screenshots) comes with the working product.

## Volume X-ray

Open the site, tap a trending pool or paste any Solana token or pool address. `GET /api/xray?address=...` returns the 24h volume split into four non-overlapping buckets:

- **Flagged:** trades CoinGecko marks `is_anomalous`.
- **Round-trip:** for each wallet with 5+ buys and 5+ sells (non-flagged trades), `2 × min(buy_usd, sell_usd)`.
- **Concentrated:** the rest of the top 5 wallets' volume.
- **Organic:** everything else.

Real volume = total − round-trip − flagged.

**Sampling:** the last 24h is split into 12 two-hour windows, fetched in parallel from `/onchain/networks/solana/pools/{pool}/trades/range` (300 trades per page, one page per window per round; windows that finish early hand their page budget to busier ones, up to 60 pages per X-ray). Quiet pools are covered completely; busy pools get an even sample across the whole day. The page shows how much of the reported 24h volume was analysed.

`GET /api/trending` lists Solana trending pools from `/onchain/networks/solana/trending_pools`.

## Realness leaderboard

`GET /api/leaderboard` X-rays all 20 Solana trending pools (up to 12 pages of trades each), then ranks them by the share of volume that's real. Wallets that round-trip in 5+ trending pools on the same day are labelled arbitrage-like and are not counted as round-trip: arbitrage keeps prices in line rather than faking demand.

## Share cards

`GET /api/card` renders today's report card as a 1200×675 PNG (also the site's link preview on X). `GET /api/card?address=…` renders one token's X-ray card. Built with `@vercel/og`; fonts in `fonts/` are Archivo Black and Inter (SIL Open Font License).

## Data test (Step 1)

`api/datatest.js` is a Vercel serverless function. It picks a Solana trending pool (or any pool address), pulls its last 24h of trades and computes:

- **Wallet concentration:** share of 24h USD volume from the top 1 / 5 / 10 wallets.
- **Round-trip volume:** for each wallet with N+ buys and N+ sells, `2 × min(buy_usd, sell_usd)`, using only non-flagged trades.
- **Flagged volume:** USD volume CoinGecko marks `is_anomalous = true`.
- **Real volume (lower bound):** analysed − round-trip − flagged.

Round-trip volume is a wash signal, not proof of fraud.

Query options: `?rank=1..20`, `?pool=<address>`, `?maxPages=1..30`, `?minSide=5`, `?format=json`.

## Setup

1. Deploy the repo to Vercel (Framework Preset: Other).
2. Add the environment variable `COINGECKO_API_KEY` (see `.env.example`). Never commit a real key.
3. Open the deployment URL.

Data by [CoinGecko API](https://www.coingecko.com/en/api).
