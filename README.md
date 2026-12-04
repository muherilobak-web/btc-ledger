# BTC Ledger bot — scale-in trend rider

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/muherilobak-web/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/muherilobak-web/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A bot for the make.fun competition "BTC Ledger: Trade 14 Assets, Keep the
Most BTC". It trades ETH, SOL and RAY against BTC on 15-minute candles,
starting from 1 BTC of paper money.

## How it decides

- Two moving averages of each asset's close (12 and 24 candles). An uptrend
  is the short average pulling clearly ahead of the long one.
- Scale-in: the first tranche is only 20% of total holdings, entered the
  moment an uptrend appears. If the trend is still there two candles later,
  a second tranche of the same size follows (about 40% per asset at most).
- Exits are always all at once: a confirmed trend break (short average
  clearly under the long one for two candles), a 3% trailing stop under the
  peak close since entry, or a portfolio-wide guard that sells everything
  when total holdings fall 2.2% under their peak, then waits 8 candles
  before re-entering.
- No trading during the first 24 candles, no new entries in the last
  8 steps. One decision per candle line, exact integer math, fully
  deterministic.

See `STRATEGY.md` for the full description.

## Files

- `main.ts` — the bot (TypeScript, Node 22, no dependencies)
- `STRATEGY.md` — strategy description
- `LICENSE` — MIT

## Grade locally

From the unpacked kit directory:

```
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process
```
