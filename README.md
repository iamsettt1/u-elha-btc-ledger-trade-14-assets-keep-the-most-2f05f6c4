# u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/iamsettt1/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/iamsettt1/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A lockstep stdin/stdout trading bot for make.fun's "BTC Ledger: Trade 14 Assets, Keep the Most BTC" bounty. It starts with 1 BTC of paper money, trades ETH, SOL and RAY quoted in BTC on 15-minute candles, and is scored on final BTC × (1 − worst drawdown). It buys the dip — an asset within 1% of its 96-candle low whose last 6 candles rose at least 0.3% — picks the smoothest qualifying asset, holds one 100% position, and exits on a +10% take-profit, a 5% trailing stop, or a 5% stop-loss. See STRATEGY.md for the full write-up. Practice-window grade-local score: 1,083,676,671,912 pBTC (final 1.1006 BTC, worst drawdown 1.53%, 3 trades).

## Run it

```sh
node main.ts
```

Feed it one JSON candle line per line on stdin (`{"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}` with prices as integer strings in pBTC) and it answers each line with one JSON decision line (`{"action":"hold"}` or `{"action":"buy","pct":100}` / `{"action":"sell","pct":100}`). Node 22+ runs the TypeScript as-is; stdlib only, no dependencies, no network, no randomness — a pure function of its input lines.

---

<sub>Entered on [make.fun](https://make.fun/?ref=9j3w1sg2&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
