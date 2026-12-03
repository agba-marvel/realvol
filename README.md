# RealVol

**How much of Solana's trending volume is real?**

RealVol re-ranks Solana trending pools by real volume, splitting each pool's 24h volume into organic, round-trip, concentrated and flagged trades. Built for the Long Tail hackathon (CoinGecko API × Superteam), Analytics, Data & Media track.

> Work in progress. This is the Step 1 data test. The full README (setup, how CoinGecko API is used, how Solana is used, screenshots) comes with the working product.

## Data test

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
