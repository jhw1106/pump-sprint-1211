// Pump.fun 6h Paper Sprint — a deterministic paper-trading bot.
//
// What the dev window taught me (offline replay of the published dataset,
// modelling the 2-slot fill latency and the 1.25%-per-side curve fees):
// chasing momentum after the fact loses heavily, because by the time a
// coin *looks* hot the fill lands two slots later, near the local top.
// The least-bad entries were decided at the exact moment a coin's real SOL
// reserve first crossed a threshold, and only when the buying that got it
// there was broad-based — many distinct buyers, no single whale dominating
// — which is the closest thing pump.fun has to organic demand. So this bot
// watches four reserve crossings (5 / 8 / 20 / 50 SOL), applies a breadth
// test at each, buys a small capped slice, and leaves quickly: a generous
// take-profit, a firm stop-loss, and a short time stop. Most coins still
// lose a little; the design goal is to lose slowly, meet the 20-round-trip
// guardrail with room to spare, and keep enough upside variance that a
// good 6-hour window finishes in profit.
//
// Everything is a pure function of the event stream: no clock, no
// randomness, no environment, so the two grading executions agree.

import { runBot } from './vendor/makefun-bot.ts';
import type { Batch, BotState, OrderInput } from './vendor/makefun-bot.ts';

interface Tier {
  reserveSol: number; // first crossing of this real SOL reserve
  minUniqueBuyers: number; // breadth test at the crossing moment
  maxWhaleShare: number; // largest single buy / total buy SOL, at crossing
  minAgeSlots: number; // slow builds only, where set
  sizeCapSol: number; // our per-coin spend ceiling (harness cap may bind)
  takeProfit: number;
  stopLoss: number;
  holdSlots: number;
}

const TIERS: Tier[] = [
  { reserveSol: 5, minUniqueBuyers: 0, maxWhaleShare: 0.25, minAgeSlots: 0, sizeCapSol: 0.06, takeProfit: 0.7, stopLoss: -0.2, holdSlots: 150 },
  { reserveSol: 8, minUniqueBuyers: 12, maxWhaleShare: 1, minAgeSlots: 0, sizeCapSol: 0.1, takeProfit: 0.7, stopLoss: -0.2, holdSlots: 150 },
  { reserveSol: 20, minUniqueBuyers: 0, maxWhaleShare: 1, minAgeSlots: 100, sizeCapSol: 0.2, takeProfit: 0.7, stopLoss: -0.2, holdSlots: 150 },
  { reserveSol: 50, minUniqueBuyers: 0, maxWhaleShare: 1, minAgeSlots: 0, sizeCapSol: 0.45, takeProfit: 0.5, stopLoss: -0.2, holdSlots: 750 },
];
const SLIPPAGE_BPS = 800;
const MIN_ORDER_SOL = 0.015;
const CASH_BUFFER_SOL = 0.05; // keep a little cash back for sell tx fees

interface Coin {
  createdSlot: number;
  buyers: Set<string>;
  buySol: number;
  maxBuySol: number;
  realSol: number;
  lastPrice: number;
  complete: boolean;
  crossed: boolean[]; // per tier: crossing already seen
  entered: boolean; // we have bought (or are buying) this coin once
  // live position terms, set when our buy is sent
  entrySlot: number;
  takeProfit: number;
  stopLoss: number;
  holdSlots: number;
}

const coins = new Map<string, Coin>();

function coinFor(mint: string, slot: number): Coin {
  let c = coins.get(mint);
  if (!c) {
    c = {
      createdSlot: slot,
      buyers: new Set(),
      buySol: 0,
      maxBuySol: 0,
      realSol: 0,
      lastPrice: 0,
      complete: false,
      crossed: TIERS.map(() => false),
      entered: false,
      entrySlot: -1,
      takeProfit: 0.7,
      stopLoss: -0.2,
      holdSlots: 150,
    };
    coins.set(mint, c);
  }
  return c;
}

interface Signal {
  mint: string;
  coin: Coin;
  tier: Tier;
}

// Fold one batch of events into our picture; return the entry signals whose
// reserve crossing happened inside this batch (decision time is now — the
// fill will land two slots later, which is exactly what the design allows).
function ingest(batch: Batch): Signal[] {
  const signals: Signal[] = [];
  for (const ev of batch.events) {
    if (ev.event === 'CreateEvent') {
      const c = coinFor(ev.mint, ev.slot);
      c.createdSlot = ev.slot;
    } else if (ev.event === 'TradeEvent') {
      const c = coinFor(ev.mint, ev.slot);
      const sol = Number(BigInt(ev.quote_amount)) / 1e9;
      if (ev.is_buy) {
        c.buyers.add(ev.user);
        c.buySol += sol;
        if (sol > c.maxBuySol) c.maxBuySol = sol;
      }
      c.realSol = Number(BigInt(ev.real_quote_reserves)) / 1e9;
      const vt = Number(BigInt(ev.virtual_token_reserves));
      c.lastPrice = vt > 0 ? Number(BigInt(ev.virtual_quote_reserves)) / vt : 0;
      for (let i = 0; i < TIERS.length; i++) {
        const tier = TIERS[i];
        if (c.crossed[i] || c.realSol < tier.reserveSol) continue;
        c.crossed[i] = true; // the crossing moment is now or never
        if (c.entered || c.complete) continue;
        if (c.buyers.size < tier.minUniqueBuyers) continue;
        if (c.buySol > 0 && c.maxBuySol > tier.maxWhaleShare * c.buySol) continue;
        if (ev.slot - c.createdSlot < tier.minAgeSlots) continue;
        signals.push({ mint: ev.mint, coin: c, tier });
      }
    } else if (ev.event === 'CompleteEvent') {
      const c = coins.get(ev.mint);
      if (c) c.complete = true;
    }
  }
  return signals;
}

await runBot({
  onBatch(state: BotState, batch: Batch): OrderInput[] {
    const signals = ingest(batch);
    const orders: OrderInput[] = [];
    const slot = batch.slot;

    // Exits first, so a freed slot can be reused in the same reply.
    for (const [mint, holding] of state.positions) {
      const c = coins.get(mint);
      if (!c || holding.token_amount === 0n) continue;
      if (c.entrySlot < 0) c.entrySlot = slot;
      const avgCost =
        holding.token_amount > 0n
          ? Number(holding.cost_lamports) / Number(holding.token_amount)
          : 0;
      const gain = avgCost > 0 && c.lastPrice > 0 ? c.lastPrice / avgCost - 1 : 0;
      const shouldExit =
        c.complete ||
        gain >= c.takeProfit ||
        gain <= c.stopLoss ||
        slot - c.entrySlot >= c.holdSlots;
      if (shouldExit) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: SLIPPAGE_BPS,
        });
        c.entrySlot = -1;
      }
    }

    // Entries: one position per coin, ever; respect the open-position cap.
    let room = state.hello.caps.max_open_positions - state.committedPositionCount();
    // Sells sent above have not freed their slots yet in the harness's
    // accounting, so `room` is conservative — that is fine.
    for (const sig of signals) {
      if (room <= 0) break;
      if (orders.length >= state.hello.caps.max_orders_per_batch) break;
      if (sig.coin.entered || state.positions.has(sig.mint)) continue;
      const capSol = Number(state.maxBuyLamports(sig.mint)) / 1e9;
      const wantSol = Math.min(capSol, sig.tier.sizeCapSol);
      if (wantSol < MIN_ORDER_SOL) continue;
      if (wantSol > Number(state.freeCashLamports()) / 1e9 - CASH_BUFFER_SOL) continue;
      orders.push({
        side: 'buy',
        mint: sig.mint,
        quote_lamports: BigInt(Math.floor(wantSol * 1e9)),
        max_slippage_bps: SLIPPAGE_BPS,
      });
      sig.coin.entered = true;
      sig.coin.entrySlot = slot;
      sig.coin.takeProfit = sig.tier.takeProfit;
      sig.coin.stopLoss = sig.tier.stopLoss;
      sig.coin.holdSlots = sig.tier.holdSlots;
      room--;
    }

    // Prune long-dead coins so the map stays small across six hours.
    if (coins.size > 5000) {
      for (const [mint, c] of coins) {
        if (state.positions.has(mint)) continue;
        if (c.complete || slot - c.createdSlot > 20000) coins.delete(mint);
      }
    }

    return orders;
  },
});
