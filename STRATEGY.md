# STRATEGY.md — how this bot decides

## The game

The bot starts with 1 BTC of paper money and answers one decision per
15-minute candle line (`hold`, `buy pct`, `sell pct`) for ETH, SOL and RAY
quoted in BTC. A buy or sell is a whole percent (20–100) of total holdings
E (BTC balance + positions at latest close) and fills at the asset's *next*
candle open with a 0.3% fee. At the end every position is sold at its latest
close minus the fee. Score = final BTC × (1 − worst drawdown of the equity
curve). Two facts drive everything in this bot:

1. **Fees and drawdown punish trading.** Every round trip costs 0.6% and
   every dip while invested is scored. The practice window's winning shape
   is 1–5 trades, not dozens.
2. **Drawdown is as expensive as return.** A leg that gains 12% but dips
   5% on the way scores worse than a leg that gains 9% and dips 1.5%.
   So the bot prefers the *smoothest* asset, not the fastest one.

## Entry — buy the dip, only when it has turned

Once per step (on the first line of the step, using closes through the
previous step), the bot scans all three assets for:

- **Near the low:** the latest close sits within 1% of the lowest close of
  the last 96 candles (24 hours). The asset is cheap relative to its own
  recent range — it is buying a dip, not chasing a top.
- **Turned:** the last 6 candles rose at least 0.3%. The dip has a pulse;
  a falling knife with no bounce does not qualify.
- **Smoothest wins:** among the assets that qualify, it buys the one with
  the lowest 48-candle realized volatility (standard deviation of log
  returns). In the practice window RAY's step-to-step noise runs about
  twice ETH's and SOL's, and holding it through its mid-window dip costs
  ~4.7% of drawdown — more than its extra return is worth. ETH, the
  deepest and smoothest of the three, is what this rule picks when it
  matters.

It buys **100% of total holdings** and holds **one position at a time**.
No new entry is opened while a buy is still pending or a position is held,
and no entry is opened in the last 8 steps of the 288-step window (an
order that late cannot earn its two fees back).

## Exit — bank the gain, cap the loss

On the held asset's own line, the bot sells 100% on the first of:

- **Take-profit:** close ≥ 10% above the fill price (the open the buy
  filled at). Locks in a strong leg before the window's end-of-surge
  pullback can give it back.
- **Trailing stop:** close < 5% below the best close since entry.
- **Stop-loss:** close < 5% below the fill price.

The two 5% exits never fired on the practice window — they are a safety
net for the unseen final window, where a leg can reverse hard. After an
exit the bot may re-enter on a fresh signal; nothing forces it to.

## Bookkeeping — a mirror of the ledger

The bot tracks its own BTC balance, positions, pending orders and latest
closes with the harness's exact integer rules (spend = floor(E·pct/100),
fill quantity = floor(floor(spend·9970/10000)·10¹²/open), sell capped at
the position held). That mirror exists so the bot never asks for a trade
the ledger would reject: it never buys while a buy is pending, never sells
what it does not hold, and never issues two buys in one step. A sell of
100% can leave a one-unit dust remainder (double flooring in the ledger's
own arithmetic); the bot simply sells that remainder on the next line
while the exit condition still holds.

## What it did on the practice window (2026-12-01 → 2026-12-04)

- Step 98: bought ETH at 0.027847 BTC (ETH sitting at its 96-candle low,
  uptick confirmed).
- Step 274: sold ETH at 0.030831 BTC on the +10% take-profit, just before
  the end-of-window pullback; step 275 cleared the dust remainder.
- 3 trades, final BTC 1.1006, worst drawdown 1.53%,
  **score 1,083,676,671,912 pBTC** — above the #1 practice line
  (1,074,135,212,673) and the #3 line (1,066,608,025,594).

## What it deliberately does not do

- No momentum chasing: a 24- or 48-candle return filter fires on RAY's
  early noise and buys the noisiest asset at the worst time.
- No tight trailing stops (1–3%): on 15-minute candles the assets wiggle
  more than that on noise, and a tight stop whipsaws out of good legs.
- No re-entry after every wiggle, no second position, no partial sizes:
  each costs fees and drawdown for no expected gain.
- No randomness, no wall clock, no network: the bot is a pure function of
  its input lines, so its two grading runs agree byte for byte.
