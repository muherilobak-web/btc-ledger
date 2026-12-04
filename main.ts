// BTC Ledger bot: scale-in trend rider for ETH / SOL / RAY quoted in BTC.
//
// Idea: catch a rising trend early but cheaply. The first tranche is only the
// protocol minimum (20% of total holdings) and goes in the moment the short
// average crosses above the long average. If the trend is still there two
// candles later, a second tranche of the same size follows, so a confirmed
// trend ends up holding about 40% of holdings in that asset. Exits are always
// all at once: a confirmed trend break, a trailing stop, or a portfolio-wide
// drawdown guard that dumps everything and then waits before re-entering.
//
// All money math is exact BigInt arithmetic over pBTC integer strings. No
// randomness, no wall clock, no network, no stderr output. One decision line
// is written for every candle line read, and the process exits when stdin
// closes.

import * as readline from "node:readline";

const SCALE = 1000000000000n; // 1 BTC in pBTC
const START_BALANCE = 1000000000000n; // 1 BTC
const WINDOW_STEPS = 288; // documented window length (rules: 288 steps)
const LAST_ENTRY_STEP = WINDOW_STEPS - 8; // no new entries in the last 8 steps

// Strategy parameters (chosen by an offline sweep over the practice window,
// then checked on the time-reversed window for downside behaviour).
const FAST_LEN = 12; // short average, in candles
const SLOW_LEN = 24; // long average, in candles
const ENTRY_BP = 50; // short must beat long by 0.50% to count as uptrend
const EXIT_BP = 50; // short must fall 0.50% under long to count as downtrend
const STOP_BP = 300; // trailing stop: 3.00% under the peak close since entry
const GUARD_BP = 220; // portfolio guard: sell all at 2.20% under the peak
const COOL_STEPS = 8; // candles to wait after a guard sell before re-entering
const TRANCHE_PCT = 20; // each scale-in tranche, % of total holdings
const MAX_TRANCHES = 2; // at most two tranches per asset (~40% of holdings)
const TRANCHE_GAP = 2; // candles between tranches
const DOWN_CONFIRM = 2; // consecutive downtrend candles to confirm an exit

type Asset = "ETH" | "SOL" | "RAY";
const ASSETS: Asset[] = ["ETH", "SOL", "RAY"];

interface AssetState {
  closes: bigint[]; // close history, oldest first
  lastClose: bigint; // latest close seen (0 before the first line)
  position: bigint; // units held, in 1e-12 units
  tranches: number; // scale-in tranches currently held (0..MAX_TRANCHES)
  peakClose: bigint; // highest close since the current position opened
  lastTrancheStep: number; // step of the latest tranche buy
  downStreak: number; // consecutive downtrend candles while holding
  prevUp: boolean; // uptrend flag on the previous candle
  reentryArmed: boolean; // may re-enter on a persisting uptrend after a guard sell
}

const state = new Map<Asset, AssetState>();
for (const a of ASSETS) {
  state.set(a, {
    closes: [],
    lastClose: 0n,
    position: 0n,
    tranches: 0,
    peakClose: 0n,
    lastTrancheStep: -1000000,
    downStreak: 0,
    prevUp: false,
    reentryArmed: false,
  });
}

let balance = START_BALANCE;
let peakHoldings = START_BALANCE;
let cooldownUntil = -1;
let lastT = -1; // close time of the previous line
let step = -1; // counts distinct candle times seen, starting at 0
let guardThisStep = false;

interface Pending {
  asset: Asset;
  kind: "buy" | "sell";
  amount: bigint; // buy: pBTC to spend; sell: units to sell (or more)
}
let pending: Pending[] = [];
let pendingBuySpend = 0n;

// Total holdings: BTC balance plus every position at its latest close.
function totalHoldings(): bigint {
  let e = balance;
  for (const a of ASSETS) {
    const s = state.get(a)!;
    e += (s.position * s.lastClose) / SCALE;
  }
  return e;
}

function anyPosition(): boolean {
  return ASSETS.some((a) => state.get(a)!.position > 0n);
}

// Sum of the last n closes (0n when not enough history yet).
function sumLast(closes: bigint[], n: number): bigint {
  if (closes.length < n) return 0n;
  let sum = 0n;
  for (let i = closes.length - n; i < closes.length; i++) sum += closes[i];
  return sum;
}

// Apply the pending fill for one asset at this step's open. Fills happen
// before the step's first line; the bot learns each open as its line arrives,
// so fills are applied lazily per asset, in decision order.
function applyFill(asset: Asset, open: bigint): void {
  const rest: Pending[] = [];
  for (const p of pending) {
    if (p.asset !== asset) {
      rest.push(p);
      continue;
    }
    const s = state.get(asset)!;
    if (p.kind === "buy") {
      pendingBuySpend -= p.amount;
      const net = (p.amount * 9970n) / 10000n; // 0.3% fee
      const qty = (net * SCALE) / open;
      if (qty > 0n) {
        balance -= p.amount;
        s.position += qty;
      }
    } else {
      if (s.position > 0n) {
        const q = p.amount < s.position ? p.amount : s.position;
        const value = (q * open) / SCALE;
        const proceeds = (value * 9970n) / 10000n; // 0.3% fee
        balance += proceeds;
        s.position -= q;
      }
    }
  }
  pending = rest;
}

function decide(line: string): string {
  const msg = JSON.parse(line) as {
    asset: string;
    t: number;
    open: string;
    close: string;
  };
  const asset = msg.asset as Asset;
  const s = state.get(asset)!;
  const open = BigInt(msg.open);
  const close = BigInt(msg.close);
  const t = msg.t;

  if (t !== lastT) {
    // New step: close out the previous step's equity bookkeeping first.
    if (lastT >= 0) {
      const eEnd = totalHoldings();
      if (eEnd > peakHoldings) peakHoldings = eEnd;
      if (!anyPosition() && pending.length === 0) peakHoldings = eEnd;
    }
    lastT = t;
    step += 1;
    // Fill for this asset, then the step-level drawdown guard on the
    // step-start equity (positions still valued at the previous closes).
    applyFill(asset, open);
    const e0 = totalHoldings();
    if (e0 > peakHoldings) peakHoldings = e0;
    guardThisStep =
      anyPosition() &&
      e0 * 10000n < peakHoldings * BigInt(10000 - GUARD_BP) &&
      step > cooldownUntil;
    if (guardThisStep) cooldownUntil = step + COOL_STEPS;
  } else {
    applyFill(asset, open);
  }

  // Record this candle.
  s.closes.push(close);
  s.lastClose = close;

  const e = totalHoldings();
  if (e > peakHoldings) peakHoldings = e;

  const fastSum = sumLast(s.closes, FAST_LEN);
  const slowSum = sumLast(s.closes, SLOW_LEN);
  const ready = s.closes.length >= SLOW_LEN;
  // Compare averages by cross-multiplication, no division:
  // up means fastAvg * (1 + ENTRY_BP/10000) > slowAvg, i.e. the short
  // average has pulled clearly ahead of the long one;
  // down means fastAvg < slowAvg * (1 - EXIT_BP/10000).
  const up =
    ready &&
    fastSum * BigInt(SLOW_LEN) * BigInt(10000 + ENTRY_BP) >
      slowSum * BigInt(FAST_LEN) * 10000n;
  const down =
    ready &&
    fastSum * BigInt(SLOW_LEN) * 10000n <
      slowSum * BigInt(FAST_LEN) * BigInt(10000 - EXIT_BP);
  const aboveFast = ready && close * BigInt(FAST_LEN) > fastSum;

  let action: "hold" | "buy" | "sell" = "hold";
  let pct = 0;

  if (guardThisStep) {
    if (s.position > 0n) {
      action = "sell";
      pct = 100;
      s.tranches = 0;
      s.reentryArmed = true;
    }
  } else if (s.position > 0n) {
    if (close > s.peakClose) s.peakClose = close;
    if (close * 10000n < s.peakClose * BigInt(10000 - STOP_BP)) {
      action = "sell";
      pct = 100;
      s.tranches = 0;
    } else if (down) {
      s.downStreak += 1;
      if (s.downStreak >= DOWN_CONFIRM) {
        action = "sell";
        pct = 100;
        s.tranches = 0;
      }
    } else {
      s.downStreak = 0;
    }
    if (action === "hold" && s.tranches < MAX_TRANCHES && step <= LAST_ENTRY_STEP) {
      if (up && step - s.lastTrancheStep >= TRANCHE_GAP && aboveFast) {
        action = "buy";
        pct = TRANCHE_PCT;
        s.tranches += 1;
        s.lastTrancheStep = step;
      }
    }
  } else {
    s.downStreak = 0;
    const fresh = up && !s.prevUp;
    const persist = s.reentryArmed && step > cooldownUntil && up;
    if (
      ready &&
      step <= LAST_ENTRY_STEP &&
      step > cooldownUntil &&
      (fresh || persist) &&
      aboveFast
    ) {
      action = "buy";
      pct = TRANCHE_PCT;
      s.tranches = 1;
      s.lastTrancheStep = step;
      s.peakClose = close;
      s.reentryArmed = false;
    }
  }

  if (!up) s.reentryArmed = false;
  s.prevUp = up;

  if (action === "buy") {
    const spend = (e * BigInt(pct)) / 100n;
    if (spend > 0n && spend <= balance - pendingBuySpend) {
      pending.push({ asset, kind: "buy", amount: spend });
      pendingBuySpend += spend;
      return JSON.stringify({ action: "buy", pct });
    }
    return JSON.stringify({ action: "hold" });
  }
  if (action === "sell") {
    const amount = (e * SCALE) / close; // 100% of holdings, in units; caps at the position
    if (amount > 0n) {
      pending.push({ asset, kind: "sell", amount });
      return JSON.stringify({ action: "sell", pct: 100 });
    }
    return JSON.stringify({ action: "hold" });
  }
  return JSON.stringify({ action: "hold" });
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", (line: string) => {
  if (line.length === 0) return;
  process.stdout.write(decide(line) + "\n");
});
rl.on("close", () => process.exit(0));
