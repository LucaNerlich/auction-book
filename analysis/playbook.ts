import { DEPOSIT_SOURCE, depositCopper, fmtMoney, minListPrice, netAfterCut, receive } from "./economics.ts";
import { pythonRound } from "./stats.ts";

const ASSUMPTIONS = [
  "Prices are 6-hour medians of the cheapest 15% of listed units, not sale prices. Quantity is how many were listed, not how many sold.",
  "The auction cut is 5% of the sale. You keep 95%.",
  DEPOSIT_SOURCE,
  "You buy during the cheap window and hold the items in your bags, which does not cost a deposit. You pay the deposit only when you post, at the start of the expensive window.",
  "A daily cycle is posted as an 8-hour auction so it covers the 6-hour expensive bin. A weekly cycle is posted as a 24-hour auction on the expensive day. A 2-hour auction does not cover a bin this data can see.",
  "Suggested size is the smaller of four turnings of the cheap 15% and the 25th percentile of 6-hour quantity drops. Drops include cancels and expirations, so they are an upper bound on sales.",
  "High confidence is not available. The file is about two weeks, so even a clean daily cycle has been seen once.",
];

function durationOf(cycle: string): string {
  return cycle === "weekly" ? "24h" : "8h";
}

function confidence(row: Record<string, any>, profit: number, deposit: number | null): [string, string] {
  const reasons: string[] = [];
  let band = "low";
  const lag = row.lag_corr || 0;
  const rho = row.spearman || 0;
  const qty = row.median_qty || 0;
  if (row.cycle === "daily" && lag >= 0.35 && rho >= 0.6 && qty >= 80 && profit > 0) {
    band = "medium";
    reasons.push("the same hour-of-day shape showed up in both halves of the fortnight, on a book that stays listed");
  } else if (row.cycle === "weekly" && lag >= 0.35 && rho >= 0.6 && profit > 0) {
    band = "low";
    reasons.push("the weekday shape agreed across the two weeks, but two weeks is only two cycles");
  } else reasons.push("it cleared the gates, and the sample is still only a fortnight");
  if (row.cycle === "weekly") {
    reasons.push("weekly calls are capped at low confidence until a third week exists");
    band = "low";
  }
  if (deposit == null) {
    reasons.push("vendor value is missing, so the deposit is a guess");
    band = "low";
  } else if (profit <= 0) {
    reasons.push("the deposit used here eats the edge");
    band = "low";
  }
  const recent = row.recent_price;
  const medianPrice = row.median_price;
  if (recent && medianPrice && (recent > 1.4 * medianPrice || recent < 0.7 * medianPrice)) {
    reasons.push("the last 48 hours are far from the two-week median, so the level has already shifted");
    band = "low";
  }
  if (row.recent_qty && qty && row.recent_qty < 0.5 * qty) {
    reasons.push("listed quantity in the last 48 hours is under half the two-week median");
    band = "low";
  }
  const vol = row.volatility || 0;
  const buy = row.buy_now || 0;
  const sell = row.sell_now || 0;
  const gross = buy ? sell / buy - 1 : 0;
  if (vol && gross && vol > gross) {
    reasons.push("a typical 6-hour move is larger than the cycle gap, so one auction can miss the window");
    band = "low";
  }
  return [band, reasons.join("; ")];
}

function sizeOf(row: Record<string, any>): number {
  const cheapQty = row.cheap_qty || row.median_qty || 0;
  const depth = Math.max(1, Math.floor(0.15 * cheapQty));
  const removal = row.removal_p25 || 0;
  let size = removal >= 1
    ? Math.max(1, Math.floor(Math.min(depth, removal)))
    : Math.max(1, Math.floor(Math.min(depth, Math.max(1, 0.05 * (row.median_qty || 1)))));
  const stack = Math.max(1, Number(row.stack || 1));
  if (stack >= 5 && size >= stack) size -= size % stack;
  if (!size) return 1;
  return Math.max(size >= stack ? stack : size, 1);
}

function risks(row: Record<string, any>, size: number, deposit: number | null, duration: string, profit: number, edge: number): string[] {
  const out: string[] = [];
  const qty = row.median_qty || 0;
  if (qty < 40) out.push(`Thin book: the median listing is only ${qty.toFixed(0)} units, and a lot of ${size} is a large share of it. You may be the market.`);
  else if (qty >= 5000) out.push(`Crowded book: about ${qty.toFixed(0)} units sit listed. Undercuts on a shared ruleset auction house land within minutes. Post at the start of the sell window, not the night before.`);
  else out.push(`Competition: median ${qty.toFixed(0)} listed. Post at the open of the sell window and expect to be undercut if you list early.`);
  if (!row.vendor) {
    out.push("Vendor sell price is 0, so the deposit used here is the 1-copper minimum per stack. If this auction house charges more than that, the profit figure is too high.");
  } else if (deposit == null) out.push("Deposit could not be priced because the vendor sell is missing.");
  else if (edge > 0 && deposit > 0.25 * size * edge) {
    out.push(`Deposit risk: posting ${size} as ${duration} auctions costs ${fmtMoney(deposit)}. If they expire you lose that and still hold the items. A 2-hour auction is cheaper and does not cover the 6-hour window this file can see.`);
  } else out.push(`If the ${duration} auction expires, the deposit (${fmtMoney(deposit)}) is gone and the stock is still in your bags for the next window.`);
  if (profit <= 0) out.push("At the deposit rate used here, this cycle does not pay. Treat the 5% cut figure as the optimistic case and skip the trade.");
  out.push("Patch and phase risk: this is a two-week launch economy (Forever went live 4 Nov 2026), and Onyxia, Barrow Deeps and Hyjal Summit released on 9 Dec. A tuning note or a new raid week can erase the hour-of-day shape. Run one lot before you scale.");
  if (row.bonding === 2) out.push("Bind on equip. You can relist it, and you cannot use it and then sell it.");
  return out;
}

function clockInWindow(row: Record<string, any>, label: string | null): boolean {
  if (!label) return false;
  if (row.cycle === "weekly") return label === row.snapshot_weekday;
  if (!label.includes(":") || row.snapshot_hour == null) return false;
  const start = Number(label.split(":")[0]);
  return ((Number(row.snapshot_hour) - start) % 24 + 24) % 24 < 6;
}

function advice(row: Record<string, any>, buy: number, sell: number): string {
  const snap = row.snapshot_price || 0;
  const snapQty = row.snapshot_qty || 0;
  const when = row.snapshot_ts_label || "the latest snapshot";
  const cheap = clockInWindow(row, row.cheap_label);
  const expensive = clockInWindow(row, row.expensive_label);
  const clock = cheap
    ? "The snapshot clock is inside the cheap window."
    : expensive
      ? "The snapshot clock is inside the sell window."
      : "The snapshot clock is between the two windows.";
  if (snap <= 0 || snapQty <= 0) return `The latest snapshot (${when}) does not have this item listed. ${clock} Wait for the buy window rather than chasing a missing price.`;
  if (snap <= buy * 1.02 && cheap) return `The latest snapshot (${when}) is ${fmtMoney(snap)}, at or under ${fmtMoney(buy)}, and ${clock[0].toLowerCase()}${clock.slice(1)} That is a buy candidate.`;
  if (snap <= buy * 1.02) return `The latest snapshot (${when}) is ${fmtMoney(snap)}, at or under the buy, but ${clock[0].toLowerCase()}${clock.slice(1)} Wait for ${row.cheap_label}.`;
  if (snap >= sell * 0.98) return `The latest snapshot (${when}) is ${fmtMoney(snap)}, already at the sell. Do not buy it here. ${clock}`;
  return `The latest snapshot (${when}) is ${fmtMoney(snap)}, between the buy and the sell. ${clock} No trade at that print.`;
}

export function buildPlay(row: Record<string, any>, rank: number): Record<string, any> {
  const buy = Number(row.buy_now);
  const sell = Number(row.sell_now);
  const duration = durationOf(row.cycle || "daily");
  const size = sizeOf(row);
  const stack = Math.max(1, Number(row.stack || 1));
  const vendor = Number(row.vendor || 0);
  const deposit = depositCopper(vendor, stack, size, duration);
  const depositEach = deposit ? deposit / size : 0;
  const edge = netAfterCut(sell, buy);
  const grossProfit = edge * size;
  const profit = grossProfit - (deposit || 0);
  const capital = buy * size;
  const floor = minListPrice(buy, depositEach);
  const [band, why] = confidence(row, profit, deposit);
  const slots = Math.ceil(size / stack);
  const cycleName = row.cycle === "daily" ? "every day" : "once a week";
  const text = `Buy ${row.name} on ${row.market_label} at or below ${fmtMoney(buy)} during ${row.cheap_label} (${cycleName}). List it at ${fmtMoney(sell)} during ${row.expensive_label} as a ${duration} auction. You receive ${fmtMoney(receive(sell))} after the 5% cut, ${fmtMoney(edge)} per item before deposit. Post ${size} (${slots} ${slots === 1 ? "stack" : "stacks"} of ${stack}). If they sell, expected profit is ${fmtMoney(profit)} after the cut and the ${duration} deposit (${fmtMoney(deposit)}), on ${fmtMoney(capital)} of capital.`;
  return {
    rank,
    item_id: row.item_id,
    name: row.name,
    quality: row.quality,
    market_key: row.market_key,
    market_label: row.market_label,
    cycle: row.cycle,
    confidence: band,
    confidence_why: why,
    actionable: profit > 0,
    buy_price: pythonRound(buy),
    sell_price: pythonRound(sell),
    receive_price: pythonRound(receive(sell)),
    buy_window: row.cheap_label,
    sell_window: row.expensive_label,
    cycle_hours: row.cycle_hours,
    size,
    stack,
    bag_slots: slots,
    capital: pythonRound(capital),
    edge_copper: pythonRound(edge),
    profit_cut_only: pythonRound(grossProfit),
    deposit,
    deposit_duration: duration,
    profit_after_deposit: pythonRound(profit),
    do_not_list_below: floor,
    median_qty: pythonRound(row.median_qty || 0),
    listing_freq: row.listing_freq,
    net_margin_pct: row.net_margin_pct,
    reliability: row.reliability,
    lag_corr: row.lag_corr,
    spearman: row.spearman,
    half_life_hours: row.half_life_hours,
    volatility: row.volatility,
    score: row.score,
    gold_per_week: row.gold_per_week,
    snapshot_advice: advice(row, buy, sell),
    risks: risks(row, size, deposit, duration, profit, edge),
    text,
    storage: `${size} units use ${slots} ${slots === 1 ? "bag slot" : "bag slots"} at ${stack} per stack. Holding them between the windows is free. The deposit is paid only when you post.`,
    series: row.series,
  };
}

export function structuralTips(coverage: Record<string, any>): string[] {
  const tips = [
    "Trade only the auction house you can stand in. US and EU, Normal, PvP, Roleplay and Roleplay PvP, and Alliance, Horde and the neutral goblin houses (Booty Bay, Gadgetzan, Everlook) are separate economies. A price from another line in this file is not your price.",
    "Do not buy a bind-on-pickup item to flip. The ranking already drops those, and quest items.",
    "The score is expected gold per week after the 5% cut, times how well the cycle repeated, assuming you can buy 15% of the median listings. The lot in each tip is smaller when the book does not look like it clears that many.",
  ];
  if (coverage.busiest) tips.push(`The deepest book in this snapshot is ${coverage.busiest}, with about ${coverage.busiest_gold} gold sitting in listings. Depth is not the same as a cycle. Listings priced above 50,000 gold each are left out of that total.`);
  if (coverage.index_note) tips.push(coverage.index_note);
  tips.push("Quantity falling between scans is not a sale count. Cancels and expired auctions look the same. Size off it only as a ceiling.");
  return tips;
}

export function buildPlaybook(ranked: Record<string, any>[], coverage: Record<string, any>): Record<string, any> {
  const plays = ranked.map((row, index) => buildPlay(row, index + 1));
  const actionable = plays.filter((play) => play.actionable);
  return {
    assumptions: ASSUMPTIONS,
    structural: structuralTips(coverage),
    intro: `${plays.length} cycles cleared the listing, liquidity and repeatability gates. ${actionable.length} of them still show a profit after the 5% cut and the deposit for the auction length that covers the sell window. The others are real gaps that do not survive that deposit. Skip those.`,
    plays,
    actionable_count: actionable.length,
  };
}
