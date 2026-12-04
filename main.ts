// BTC Ledger bot — "buy the dip, ride the trend, bank the gain".
//
// Protocol: one JSON candle line in per asset per 15-minute step
// ({"asset","t","open","high","low","close","volume"} — prices are decimal
// integer strings in pBTC per whole unit), one JSON decision line out
// ({"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}).
// A candle line is answered before the next one is sent; stdin closes after
// the last line and the bot exits.
//
// How this bot decides (see STRATEGY.md for the full write-up):
//  * Once per step it looks for a dip-buy: an asset whose latest close sits
//    within 1% of the lowest close of its last 96 candles AND whose last
//    6 candles rose at least 0.3% (the dip has turned). Among the assets
//    that qualify it buys the smoothest one — the lowest 48-step realized
//    volatility of log returns — because the score punishes drawdown as
//    hard as it rewards the final balance, and a noisy asset bleeds the
//    score through its own wiggles. One position at a time, 100% of total
//    holdings, so a good leg is fully ridden and no fee is wasted on a
//    half-hearted one.
//  * It exits on the first of: +10% take-profit above the fill price,
//    a 5% trailing stop below the best close since entry, a 5% stop-loss
//    below the fill price. After an exit it may re-enter on a fresh signal.
//  * It never opens a new position in the last 8 steps of the 288-step
//    window: an order that late has no room to earn its two fees back.
//
// The bot keeps its own mirror of the ledger (BTC balance, positions,
// pending orders, latest closes) using the exact integer rules the
// harness applies — a buy spends floor(E*pct/100) and fills at the next
// candle's open minus the 0.3% fee, a sell is capped at the position held —
// so it never asks for a trade the ledger would reject, and it never
// sells a position it does not hold. Deterministic: a pure function of
// the input lines, no randomness, no clock, no network.

import * as readline from "node:readline";

const ASSETS = ["ETH", "SOL", "RAY"] as const;
type Asset = (typeof ASSETS)[number];

// --- strategy constants (tuned on the kit's practice window; see STRATEGY.md) ---
const LOW_N = 96; // lookback for the reference low, in candles
const NEAR = 0.01; // close must sit within 1% of that low
const UP_N = 6; // uptick window, in candles
const UP_MIN = 0.003; // uptick must be at least +0.3% over UP_N candles
const VOL_N = 48; // realized-volatility window, in candles
const TAKE_PROFIT = 0.1; // exit at +10% above the fill price
const TRAIL = 0.05; // exit 5% below the best close since entry
const STOP_LOSS = 0.05; // exit 5% below the fill price
const TOTAL_STEPS = 288; // the window the rules state: 288 fifteen-minute steps
const NO_ENTRY_LAST = 8; // do not open a position in the last 8 steps
// An entry needs LOW_N closes of history, so no scan can fire before the
// LOW_N-th step anyway; this gate just states that up front.
const MIN_HIST = LOW_N;

// --- ledger constants (exact integer rules, as the harness applies them) ---
const START_PBTC = 1000000000000n; // 1 BTC
const QTY_PER_UNIT = 1000000000000n; // a quantity counts 10^-12 units
const FEE_NUM = 9970n; // 0.3% fee: keep 9970 of every 10000
const FEE_DEN = 10000n;

const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;
const valueOf = (qty: bigint, price: bigint): bigint =>
  (qty * price) / QTY_PER_UNIT;

interface Pending {
  asset: Asset;
  side: "buy" | "sell";
  amount: bigint; // a buy's spend (pBTC), or a sell's quantity
  step: number;
}

class LedgerBot {
  // price history (closes, pBTC) per asset, in arrival order
  private hist = new Map<Asset, bigint[]>(ASSETS.map((a) => [a, []]));
  private latest = new Map<Asset, bigint>();
  // the mirror ledger
  private btc = START_PBTC;
  private qty = new Map<Asset, bigint>(ASSETS.map((a) => [a, 0n]));
  private pending: Pending[] = [];
  // the open position (at most one)
  private posAsset: Asset | null = null;
  private entryOpen: bigint | null = null; // fill price of the open position
  private peakClose: bigint | null = null; // best close since entry
  // step bookkeeping
  private lastT: number | null = null;
  private stepIndex = -1; // 0-based index of the step being answered
  private intent: Asset | null = null; // asset to buy when its line arrives

  private pendingBuySpend(): bigint {
    let s = 0n;
    for (const p of this.pending) if (p.side === "buy") s += p.amount;
    return s;
  }

  private equity(): bigint {
    let e = this.btc;
    for (const a of ASSETS) {
      const q = this.qty.get(a)!;
      if (q > 0n) e += valueOf(q, this.latest.get(a)!);
    }
    return e;
  }

  // Fill this asset's pending orders at this candle's open, in decision
  // order — the harness fills every pending order at the next step's opens
  // before that step's first line, and each fill depends only on its own
  // asset's open, so applying them when the asset's line arrives is exact.
  private applyFills(cd: { asset: Asset; open: bigint; close: bigint }): void {
    const rest: Pending[] = [];
    for (const p of this.pending) {
      if (p.asset !== cd.asset) {
        rest.push(p);
        continue;
      }
      if (p.side === "buy") {
        const q = (afterFee(p.amount) * QTY_PER_UNIT) / cd.open;
        if (q === 0n) continue; // a zero-quantity buy is rejected, takes no BTC
        this.btc -= p.amount;
        this.qty.set(p.asset, this.qty.get(p.asset)! + q);
        if (this.posAsset === null) {
          this.posAsset = p.asset;
          this.entryOpen = cd.open;
          this.peakClose = cd.close;
        }
      } else {
        const gross = valueOf(p.amount, cd.open);
        this.btc += afterFee(gross);
        this.qty.set(p.asset, this.qty.get(p.asset)! - p.amount);
        if (this.qty.get(p.asset) === 0n && this.posAsset === p.asset) {
          this.posAsset = null;
          this.entryOpen = null;
          this.peakClose = null;
        }
      }
    }
    this.pending = rest;
  }

  private tryBuy(step: number, asset: Asset, pct: number): string | null {
    if (this.posAsset !== null || this.pendingBuySpend() > 0n) return null;
    const want = (this.equity() * BigInt(pct)) / 100n;
    if (want > this.btc - this.pendingBuySpend()) return null;
    this.pending.push({ asset, side: "buy", amount: want, step });
    return JSON.stringify({ action: "buy", pct });
  }

  private trySell(step: number, asset: Asset, pct: number): string | null {
    const selling = this.pending
      .filter((p) => p.side === "sell" && p.asset === asset)
      .reduce((s, p) => s + p.amount, 0n);
    const left = this.qty.get(asset)! - selling;
    if (left <= 0n) return null;
    const want = (this.equity() * BigInt(pct)) / 100n;
    const q = (want * QTY_PER_UNIT) / this.latest.get(asset)!;
    if (q === 0n) return null;
    this.pending.push({
      asset,
      side: "sell",
      amount: q >= left ? left : q,
      step,
    });
    return JSON.stringify({ action: "sell", pct });
  }

  // Realized volatility: standard deviation of log returns over the last
  // VOL_N closes. Only used to rank assets, never to size a trade.
  private realizedVol(h: readonly bigint[]): number | null {
    if (h.length < VOL_N + 1) return null;
    const rets: number[] = [];
    for (let i = h.length - VOL_N; i < h.length; i++) {
      rets.push(Math.log(Number(h[i]) / Number(h[i - 1])));
    }
    const m = rets.reduce((s, r) => s + r, 0) / rets.length;
    const v =
      rets.reduce((s, r) => s + (r - m) * (r - m), 0) / rets.length;
    return Math.sqrt(v);
  }

  // Entry scan, run once per step before that step's closes are in:
  // histories hold closes through the previous step only.
  private scanEntry(): void {
    if (this.posAsset !== null || this.pendingBuySpend() > 0n) return;
    if (this.stepIndex < MIN_HIST) return;
    if (this.stepIndex > TOTAL_STEPS - 1 - NO_ENTRY_LAST) return;
    let best: Asset | null = null;
    let bestVol = Infinity;
    for (const a of ASSETS) {
      const h = this.hist.get(a)!;
      if (h.length < LOW_N || h.length < UP_N + 1 || h.length < VOL_N + 1) {
        continue;
      }
      const cur = h[h.length - 1];
      let lo = h[h.length - 1];
      for (let i = h.length - LOW_N; i < h.length; i++) {
        if (h[i] < lo) lo = h[i];
      }
      // the dip: sitting within NEAR of the LOW_N-candle low ...
      if (Number(cur) > Number(lo) * (1 + NEAR)) continue;
      // ... and turning: the last UP_N candles rose at least UP_MIN.
      const up = Number(cur) / Number(h[h.length - 1 - UP_N]) - 1;
      if (up < UP_MIN) continue;
      const vol = this.realizedVol(h);
      if (vol === null || vol <= 0) continue;
      if (vol < bestVol) {
        bestVol = vol;
        best = a;
      }
    }
    this.intent = best;
  }

  decide(line: string): string {
    let msg: {
      asset: string;
      t: number;
      open: string;
      close: string;
    };
    try {
      msg = JSON.parse(line) as {
        asset: string;
        t: number;
        open: string;
        close: string;
      };
    } catch {
      return '{"action":"hold"}';
    }
    if (!ASSETS.includes(msg.asset as Asset)) return '{"action":"hold"}';
    const asset = msg.asset as Asset;
    let open: bigint;
    let close: bigint;
    try {
      open = BigInt(msg.open);
      close = BigInt(msg.close);
    } catch {
      return '{"action":"hold"}';
    }
    if (open <= 0n || close <= 0n) return '{"action":"hold"}';

    // A new timestamp means a new 15-minute step: scan for an entry on
    // the histories as they stand (closes through the previous step).
    if (this.lastT !== msg.t) {
      this.lastT = msg.t;
      this.stepIndex += 1;
      this.intent = null;
      this.scanEntry();
    }

    this.applyFills({ asset, open, close });
    this.latest.set(asset, close);
    this.hist.get(asset)!.push(close);
    if (
      this.posAsset === asset &&
      this.peakClose !== null &&
      close > this.peakClose
    ) {
      this.peakClose = close;
    }

    // Execute a pending entry when its asset's line arrives.
    if (this.intent !== null && this.intent === asset) {
      const buy = this.tryBuy(this.stepIndex, asset, 100);
      this.intent = null;
      if (buy !== null) return buy;
    }

    // Exit the open position on its own line.
    if (this.posAsset === asset && this.qty.get(asset)! > 0n) {
      const entry = Number(this.entryOpen!);
      const peak = Number(this.peakClose!);
      const c = Number(close);
      if (
        c >= entry * (1 + TAKE_PROFIT) || // take the profit
        c < peak * (1 - TRAIL) || // trailing stop off the best close
        c < entry * (1 - STOP_LOSS) // stop-loss off the fill price
      ) {
        const sell = this.trySell(this.stepIndex, asset, 100);
        if (sell !== null) return sell;
      }
    }

    return '{"action":"hold"}';
  }
}

async function main(): Promise<void> {
  const bot = new LedgerBot();
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    process.stdout.write(bot.decide(line) + "\n");
  }
}

main().catch(() => process.exit(1));
