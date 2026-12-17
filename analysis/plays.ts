/**
 * Creative AH money plays beyond plain buy/sell/hold cycles.
 * Driven by raid recipes, listing depth, and recent series vs the two-week book.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fmtMoney, receive, depositCopper, netAfterCut } from "./economics.ts";
import { classifyRaidIngredient, RAID_CRAFTS, THIN_QTY, type RaidRecipe } from "./raid.ts";
import { pythonRound } from "./stats.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export type PlayKind = "craft" | "scarcity" | "trap" | "timing" | "bundle";
export type PlayVerb = "craft" | "buy" | "skip" | "hold" | "flip";
export type TimingMode = "flip_tonight" | "sleep_on_it";

export interface PlayMarketItem {
  id: number;
  name?: string;
  quality?: number | null;
  stack?: number | null;
  vendor?: number | null;
  median_price?: number | null;
  median_qty?: number | null;
  listing_freq?: number | null;
  cycle?: string | null;
  cheap?: string | null;
  expensive?: string | null;
  net_margin_pct?: number | null;
  score?: number | null;
  eligible?: boolean | null;
  reject?: string | null;
  buy_now?: number | null;
  sell_now?: number | null;
  recent_price?: number | null;
  recent_qty?: number | null;
  snapshot_price?: number | null;
  snapshot_qty?: number | null;
  snapshot_hour?: number | null;
  snapshot_weekday?: string | null;
  half_life_hours?: number | null;
  volatility?: number | null;
}

export interface SeriesSample {
  t0: number;
  step: number;
  p: (number | null)[];
  q: (number | null)[];
}

export interface MoneyPlay {
  rank: number;
  kind: PlayKind;
  verb: PlayVerb;
  item_id: number;
  name: string;
  market_key: string;
  market_label: string;
  confidence: "low" | "medium";
  actionable: boolean;
  title: string;
  action: string;
  why: string;
  text: string;
  buy_price: number | null;
  sell_price: number | null;
  profit: number | null;
  capital: number | null;
  lot: number | null;
  buy_window: string | null;
  sell_window: string | null;
  recipe_name?: string;
  reagents?: { item_id: number; name: string; qty: number; unit_price: number }[];
  reagent_cost?: number | null;
  feeds?: string[];
  median_qty?: number | null;
  recent_qty?: number | null;
  recent_price?: number | null;
  timing?: TimingMode;
  score: number;
}

export interface MoneyPlaysReport {
  caveat: string;
  default_market: string;
  kinds: PlayKind[];
  plays: MoneyPlay[];
  counts: Record<PlayKind, number>;
}

export const DEFAULT_PLAYS_MARKET = "eu-normal-alliance";

/** Minimum net after cut on one craft to keep a craft transform. */
export const MIN_CRAFT_PROFIT = 5000; // 50s
/** Prefer crafts with at least this margin on reagent capital. */
export const MIN_CRAFT_MARGIN = 0.12;
/** Thin book ceiling for scarcity / flip-tonight. */
export const THIN_BOOK_QTY = 80;
/** Crowded book floor for sleep-on-it. */
export const CROWDED_BOOK_QTY = 500;
/** Recent qty vs median for an oversupply trap. */
export const TRAP_QTY_RATIO = 1.75;
/** Recent price vs median for an oversupply trap. */
export const TRAP_PRICE_RATIO = 0.88;

function unitBuy(item: PlayMarketItem | undefined): number | null {
  if (!item) return null;
  const price = item.buy_now ?? item.median_price ?? item.snapshot_price ?? null;
  if (price == null || !(price > 0)) return null;
  return price;
}

function unitSell(item: PlayMarketItem | undefined): number | null {
  if (!item) return null;
  const price = item.sell_now ?? item.median_price ?? item.snapshot_price ?? null;
  if (price == null || !(price > 0)) return null;
  return price;
}

/** Average the last N listed samples from a compact series. */
export function recentFromSeries(series: SeriesSample | null | undefined, n = 8): { price: number; qty: number } | null {
  if (!series?.p?.length || !series?.q?.length) return null;
  const prices: number[] = [];
  const qtys: number[] = [];
  for (let i = series.p.length - 1; i >= 0 && prices.length < n; i--) {
    const p = series.p[i];
    const q = series.q[i];
    if (p != null && q != null && p > 0 && q > 0) {
      prices.push(p);
      qtys.push(q);
    }
  }
  if (prices.length < 4) return null;
  return {
    price: prices.reduce((a, b) => a + b, 0) / prices.length,
    qty: qtys.reduce((a, b) => a + b, 0) / qtys.length,
  };
}

function lotOf(item: PlayMarketItem, fallback = 1): number {
  const stack = Math.max(1, Number(item.stack || 1));
  const qty = item.median_qty || 0;
  const depth = Math.max(1, Math.floor(0.15 * qty));
  let size = Math.max(1, Math.min(depth, Math.max(stack, Math.floor(qty * 0.05) || 1)));
  if (stack >= 5 && size >= stack) size -= size % stack;
  return Math.max(size || stack, 1);
}

export function craftTransformPlays(
  market: { key: string; label: string; items: PlayMarketItem[] },
  recipes: RaidRecipe[],
  names: Map<number, string>,
): MoneyPlay[] {
  const byId = new Map(market.items.map((row) => [row.id, row]));
  const out: MoneyPlay[] = [];
  for (const recipe of recipes) {
    const product = byId.get(recipe.item_id);
    const sell = unitSell(product);
    if (sell == null) continue;
    const reagents: { item_id: number; name: string; qty: number; unit_price: number }[] = [];
    let cost = 0;
    let missing = false;
    for (const mat of recipe.reagents) {
      const ah = byId.get(mat.item_id);
      const unit = unitBuy(ah);
      if (unit == null) {
        missing = true;
        break;
      }
      reagents.push({
        item_id: mat.item_id,
        name: names.get(mat.item_id) || ah?.name || `Item ${mat.item_id}`,
        qty: mat.qty,
        unit_price: pythonRound(unit),
      });
      cost += unit * mat.qty;
    }
    if (missing || cost <= 0) continue;
    const stack = Math.max(1, Number(product?.stack || 1));
    const vendor = Number(product?.vendor || 0);
    const deposit = depositCopper(vendor, stack, recipe.craft_qty, "8h") || 0;
    const profit = receive(sell) * recipe.craft_qty - cost - deposit;
    const margin = profit / cost;
    if (profit < MIN_CRAFT_PROFIT || margin < MIN_CRAFT_MARGIN) continue;
    const productName = names.get(recipe.item_id) || product?.name || recipe.name;
    const matLine = reagents.map((row) => `${row.qty}x ${row.name} @ ${fmtMoney(row.unit_price)}`).join(", ");
    const action = `BUY mats (${fmtMoney(cost)}), CRAFT ${recipe.name}, LIST at ${fmtMoney(sell)}. Edge after 5% cut and 8h deposit: ${fmtMoney(profit)}.`;
    const why = `Reagents print at ${fmtMoney(cost)}; the finished flask lists near ${fmtMoney(sell)}. After the cut that is ${pythonRound(margin * 100, 1)}% on craft capital, not a bag flip.`;
    out.push({
      rank: 0,
      kind: "craft",
      verb: "craft",
      item_id: recipe.item_id,
      name: productName,
      market_key: market.key,
      market_label: market.label,
      confidence: margin >= 0.4 && (product?.median_qty || 0) >= 20 ? "medium" : "low",
      actionable: true,
      title: `Craft transform: ${recipe.name}`,
      action,
      why,
      text: `On ${market.label}, buy reagents for ${recipe.name} (${matLine}) for about ${fmtMoney(cost)}, craft it, and list at ${fmtMoney(sell)}. You receive ${fmtMoney(receive(sell))} after the 5% cut. Expected edge after the 8h deposit (${fmtMoney(deposit)}) is ${fmtMoney(profit)} (${pythonRound(margin * 100, 1)}% on the reagent capital). This is an AH to craft to AH play, not a bag flip of the finished flask alone.`,
      buy_price: pythonRound(cost),
      sell_price: pythonRound(sell),
      profit: pythonRound(profit),
      capital: pythonRound(cost),
      lot: recipe.craft_qty,
      buy_window: null,
      sell_window: product?.expensive || null,
      recipe_name: recipe.name,
      reagents,
      reagent_cost: pythonRound(cost),
      median_qty: product?.median_qty ?? null,
      score: profit / 10000,
    });
  }
  out.sort((a, b) => (b.profit || 0) - (a.profit || 0));
  return out;
}

export function scarcityPlays(
  market: { key: string; label: string; items: PlayMarketItem[] },
  recipes: RaidRecipe[],
  names: Map<number, string>,
): MoneyPlay[] {
  const byId = new Map(market.items.map((row) => [row.id, row]));
  const demand = new Map<number, { units: number; feeds: Set<string> }>();
  for (const recipe of recipes) {
    for (const mat of recipe.reagents) {
      let row = demand.get(mat.item_id);
      if (!row) {
        row = { units: 0, feeds: new Set() };
        demand.set(mat.item_id, row);
      }
      row.units += mat.qty;
      row.feeds.add(recipe.name);
    }
  }
  const out: MoneyPlay[] = [];
  for (const [itemId, agg] of demand) {
    const ah = byId.get(itemId);
    if (!ah) continue;
    const qty = ah.median_qty;
    const buy = unitBuy(ah);
    if (qty == null || buy == null) continue;
    const feeds = [...agg.feeds].sort((a, b) => a.localeCompare(b));
    const classified = classifyRaidIngredient({
      recipe_count: feeds.length,
      demand_units: agg.units,
      median_qty: qty,
      eligible: Boolean(ah.eligible),
      cycle: ah.cycle ?? null,
    });
    // Absolute thin books also count even when coverage vs one-of-each crafts looks fine.
    const absoluteThin = qty < THIN_BOOK_QTY && feeds.length >= 1;
    if (classified.signal !== "thin_vs_demand" && !absoluteThin) continue;
    const name = names.get(itemId) || ah.name || `Item ${itemId}`;
    const lot = lotOf(ah);
    const action = `BUY ≤ ${fmtMoney(buy)} while the book is thin (${Math.round(qty)} listed vs raid craft demand). Hold for crafts that need it; do not dump undercuts.`;
    const why = classified.why;
    out.push({
      rank: 0,
      kind: "scarcity",
      verb: "buy",
      item_id: itemId,
      name,
      market_key: market.key,
      market_label: market.label,
      confidence: qty < 200 && feeds.length >= 3 ? "medium" : "low",
      actionable: true,
      title: `Scarcity window: ${name}`,
      action,
      why,
      text: `On ${market.label}, ${name} feeds ${feeds.join(", ")}. The two-week median listing is about ${Math.round(qty)} units at ${fmtMoney(buy)}. ${why} Buy a small lot (${lot}) at or under ${fmtMoney(buy)}, hold for crafters or your own crafts, and do not reset the book with a deep undercut. Listed quantity is not sales.`,
      buy_price: pythonRound(buy),
      sell_price: unitSell(ah) == null ? null : pythonRound(unitSell(ah)!),
      profit: null,
      capital: pythonRound(buy * lot),
      lot,
      buy_window: ah.cheap || null,
      sell_window: ah.expensive || null,
      feeds,
      median_qty: qty,
      score: feeds.length * 20 + Math.max(0, THIN_QTY - qty),
    });
  }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return out.slice(0, 12);
}

export function trapPlays(
  market: { key: string; label: string; items: PlayMarketItem[]; series?: Record<string, SeriesSample> },
  names: Map<number, string>,
): MoneyPlay[] {
  const out: MoneyPlay[] = [];
  for (const item of market.items) {
    const medianPrice = item.median_price;
    const medianQty = item.median_qty;
    if (medianPrice == null || medianQty == null || medianPrice < 1000 || medianQty < 15) continue;
    let recentPrice = item.recent_price ?? null;
    let recentQty = item.recent_qty ?? null;
    if ((recentPrice == null || recentQty == null) && market.series) {
      const sample = recentFromSeries(market.series[String(item.id)]);
      if (sample) {
        recentPrice = sample.price;
        recentQty = sample.qty;
      }
    }
    if (recentPrice == null || recentQty == null) continue;
    if (recentQty < TRAP_QTY_RATIO * medianQty) continue;
    if (recentPrice > TRAP_PRICE_RATIO * medianPrice) continue;
    const name = names.get(item.id) || item.name || `Item ${item.id}`;
    const crush = 1 - recentPrice / medianPrice;
    const action = `SKIP buys. Recent listings are ${Math.round(recentQty)} vs median ${Math.round(medianQty)}, and the print is ${fmtMoney(recentPrice)} against a ${fmtMoney(medianPrice)} book. Wait for the flood to clear.`;
    const why = `The last few scans look oversupplied and already crushed (${pythonRound(crush * 100, 0)}% under the two-week median). Buying into that is a trap, not a discount.`;
    out.push({
      rank: 0,
      kind: "trap",
      verb: "skip",
      item_id: item.id,
      name,
      market_key: market.key,
      market_label: market.label,
      confidence: crush >= 0.25 ? "medium" : "low",
      actionable: false,
      title: `Oversupply trap: ${name}`,
      action,
      why,
      text: `On ${market.label}, skip ${name} for now. Recent listed quantity is about ${Math.round(recentQty)} against a two-week median of ${Math.round(medianQty)}, and the recent print (${fmtMoney(recentPrice)}) sits ${pythonRound(crush * 100, 0)}% under the book median (${fmtMoney(medianPrice)}). That is a fake-scarcity reverse: the shelf is flooded. Wait for quantity to fall before you buy.`,
      buy_price: pythonRound(medianPrice),
      sell_price: pythonRound(recentPrice),
      profit: null,
      capital: null,
      lot: null,
      buy_window: null,
      sell_window: null,
      median_qty: medianQty,
      recent_qty: pythonRound(recentQty, 1),
      recent_price: pythonRound(recentPrice),
      score: crush * 100 + recentQty / medianQty,
    });
  }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return out.slice(0, 10);
}

export function timingPlays(
  market: { key: string; label: string; items: PlayMarketItem[] },
  cycleRows: PlayMarketItem[],
): MoneyPlay[] {
  const out: MoneyPlay[] = [];
  for (const row of cycleRows) {
    if (!row.eligible || !row.cycle || row.buy_now == null || row.sell_now == null) continue;
    if (!(row.buy_now > 0) || !(row.sell_now > 0)) continue;
    const qty = row.median_qty || 0;
    let timing: TimingMode;
    let verb: PlayVerb;
    let title: string;
    let action: string;
    let why: string;
    let text: string;
    if (qty > 0 && qty < THIN_BOOK_QTY) {
      timing = "flip_tonight";
      verb = "flip";
      title = `Flip tonight: ${row.name}`;
      action = `BUY ≤ ${fmtMoney(row.buy_now)} in ${row.cheap}, LIST at ${fmtMoney(row.sell_now)} in ${row.expensive}. Thin book (${Math.round(qty)} listed): turn it in one window, do not park a week of stock.`;
      why = `Only about ${Math.round(qty)} units sit listed. A small lot moves; overnight parking invites someone else to reset the shelf.`;
      text = `On ${market.label}, treat ${row.name} as a flip-tonight play. Buy at or below ${fmtMoney(row.buy_now)} during ${row.cheap}, and list at ${fmtMoney(row.sell_now)} during ${row.expensive}. The median book is only about ${Math.round(qty)} listed, so run one lot and clear it. Do not sleep on a deep stack.`;
    } else if (qty >= CROWDED_BOOK_QTY) {
      timing = "sleep_on_it";
      verb = "hold";
      title = `Sleep on it: ${row.name}`;
      action = `HOLD in bags through the cheap window. LIST only at the open of ${row.expensive} at ${fmtMoney(row.sell_now)}. Crowded book (${Math.round(qty)} listed): early posts get undercut overnight.`;
      why = `About ${Math.round(qty)} units sit listed. Posting the night before the sell window is how you donate the deposit to undercuts.`;
      text = `On ${market.label}, sleep on ${row.name}. Buy at or below ${fmtMoney(row.buy_now)} during ${row.cheap} if you want stock, keep it in bags (no deposit), and list at ${fmtMoney(row.sell_now)} only when ${row.expensive} opens. The book is crowded (about ${Math.round(qty)} listed); early posts get undercut.`;
    } else continue;
    const lot = lotOf(row);
    out.push({
      rank: 0,
      kind: "timing",
      verb,
      item_id: row.id,
      name: row.name || `Item ${row.id}`,
      market_key: market.key,
      market_label: market.label,
      confidence: "low",
      actionable: true,
      title,
      action,
      why,
      text,
      buy_price: pythonRound(row.buy_now),
      sell_price: pythonRound(row.sell_now),
      profit: pythonRound(netAfterCut(row.sell_now, row.buy_now) * lot),
      capital: pythonRound(row.buy_now * lot),
      lot,
      buy_window: row.cheap || null,
      sell_window: row.expensive || null,
      median_qty: qty,
      timing,
      score: Math.abs(qty - (timing === "flip_tonight" ? 0 : 2000)) + (row.score || 0),
    });
  }
  out.sort((a, b) => {
    if (a.timing !== b.timing) return a.timing === "flip_tonight" ? -1 : 1;
    return (b.profit || 0) - (a.profit || 0);
  });
  return out.slice(0, 10);
}

export function bundlePlays(
  crafts: MoneyPlay[],
  scarcity: MoneyPlay[],
): MoneyPlay[] {
  const out: MoneyPlay[] = [];
  // Shared-mat bundles: scarce reagents that unlock multiple positive craft transforms.
  const craftByFeed = new Map<string, MoneyPlay[]>();
  for (const play of crafts) {
    for (const mat of play.reagents || []) {
      const list = craftByFeed.get(String(mat.item_id)) || [];
      list.push(play);
      craftByFeed.set(String(mat.item_id), list);
    }
  }
  for (const scarce of scarcity) {
    const linked = craftByFeed.get(String(scarce.item_id)) || [];
    if (linked.length < 2) continue;
    linked.sort((a, b) => (b.profit || 0) - (a.profit || 0));
    const best = linked[0];
    const names = linked.map((row) => row.recipe_name || row.name);
    const action = `BUY ${scarce.name} (scarce shared mat), then CRAFT ${best.recipe_name} first (best edge ${fmtMoney(best.profit)}). Same mat feeds ${names.length} crafts.`;
    const why = `${scarce.name} sits thin and unlocks ${names.join(", ")}. One purchase covers bundled flask demand; spend it on the best craft margin first.`;
    out.push({
      rank: 0,
      kind: "bundle",
      verb: "buy",
      item_id: scarce.item_id,
      name: scarce.name,
      market_key: scarce.market_key,
      market_label: scarce.market_label,
      confidence: linked.length >= 3 ? "medium" : "low",
      actionable: true,
      title: `Bundled demand: ${scarce.name}`,
      action,
      why,
      text: `On ${scarce.market_label}, ${scarce.name} is thin and shared by ${names.join(", ")}. Buy a small lot at or under ${fmtMoney(scarce.buy_price)}, then craft ${best.recipe_name} first (about ${fmtMoney(best.profit)} after cut and deposit). Hold leftover mats for the other crafts in the bundle rather than listing the herb raw into a thin book.`,
      buy_price: scarce.buy_price,
      sell_price: best.sell_price,
      profit: best.profit,
      capital: scarce.capital,
      lot: scarce.lot,
      buy_window: scarce.buy_window,
      sell_window: best.sell_window,
      recipe_name: best.recipe_name,
      feeds: names,
      median_qty: scarce.median_qty,
      score: linked.length * 50 + (best.profit || 0) / 10000,
    });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, 8);
}

function emptyCounts(): Record<PlayKind, number> {
  return { craft: 0, scarcity: 0, trap: 0, timing: 0, bundle: 0 };
}

export function buildMoneyPlays(
  markets: { key: string; label: string; items: PlayMarketItem[]; series?: Record<string, SeriesSample> }[],
  names: Map<number, string>,
  options: { recipes?: RaidRecipe[]; defaultMarket?: string; perKind?: number } = {},
): MoneyPlaysReport {
  const recipes = options.recipes ?? RAID_CRAFTS.recipes;
  const defaultMarket = options.defaultMarket ?? DEFAULT_PLAYS_MARKET;
  const perKind = options.perKind ?? 6;
  const plays: MoneyPlay[] = [];
  const counts = emptyCounts();

  for (const market of markets) {
    const crafts = craftTransformPlays(market, recipes, names).slice(0, perKind);
    const scarcity = scarcityPlays(market, recipes, names).slice(0, perKind);
    const traps = trapPlays(market, names).slice(0, perKind);
    const timingSource = market.items.filter((row) => row.eligible && row.buy_now && row.sell_now);
    const timing = timingPlays(market, timingSource).slice(0, perKind);
    const bundles = bundlePlays(crafts, scarcity).slice(0, Math.min(4, perKind));
    for (const play of [...crafts, ...scarcity, ...traps, ...timing, ...bundles]) {
      counts[play.kind] += 1;
      plays.push(play);
    }
  }

  plays.sort(
    (a, b) =>
      Number(b.actionable) - Number(a.actionable) ||
      kindRank(a.kind) - kindRank(b.kind) ||
      b.score - a.score ||
      a.name.localeCompare(b.name) ||
      a.market_key.localeCompare(b.market_key),
  );
  plays.forEach((play, index) => {
    play.rank = index + 1;
  });

  return {
    caveat:
      "Craft edges use book buy quotes on reagents and the book sell on the finished craft, then the 5% cut and an 8h deposit on the product. Scarcity and bundles use raid alchemy recipe fan-in, not observed sales. Oversupply traps compare recent listed quantity and price to the two-week median. Timing plays size the same cycle windows as the Playbook against listing depth. Listed quantity is not a sale count.",
    default_market: defaultMarket,
    kinds: ["craft", "scarcity", "trap", "timing", "bundle"],
    plays,
    counts,
  };
}

function kindRank(kind: PlayKind): number {
  if (kind === "craft") return 0;
  if (kind === "bundle") return 1;
  if (kind === "scarcity") return 2;
  if (kind === "timing") return 3;
  return 4;
}

/** Rebuild plays from committed dashboard JSON when a full pack rebuild is not available. */
export function buildMoneyPlaysFromPublic(
  publicDir = path.join(ROOT, "dashboard", "public", "data"),
  options: { markets?: string[]; recipes?: RaidRecipe[] } = {},
): MoneyPlaysReport {
  const raidPath = path.join(publicDir, "raid_demand.json");
  const metaPath = path.join(publicDir, "meta.json");
  const raid = JSON.parse(readFileSync(raidPath, "utf8"));
  const meta = JSON.parse(readFileSync(metaPath, "utf8"));
  const wanted = options.markets?.length
    ? options.markets
    : (meta.markets || []).map((row: { key: string }) => row.key);
  const recipes: RaidRecipe[] = options.recipes ?? (raid.recipes || []).map((row: any) => ({
    spell_id: row.spell_id,
    item_id: row.item_id,
    name: row.name,
    craft_qty: row.craft_qty,
    profession: row.profession,
    tier: row.tier,
    reagents: (row.reagents || []).map((mat: any) => ({ item_id: mat.item_id, qty: mat.qty })),
  }));
  const names = new Map<number, string>();
  for (const recipe of recipes) {
    names.set(recipe.item_id, recipe.name);
    for (const mat of recipe.reagents) {
      const named = (raid.recipes || [])
        .flatMap((row: any) => row.reagents || [])
        .find((row: any) => row.item_id === mat.item_id);
      if (named?.name) names.set(mat.item_id, named.name);
    }
  }
  const markets = [];
  for (const key of wanted) {
    const itemsPath = path.join(publicDir, "m", key, "items.json");
    const seriesPath = path.join(publicDir, "m", key, "series.json");
    const summaryPath = path.join(publicDir, "m", key, "summary.json");
    if (!existsSync(itemsPath)) continue;
    const items = JSON.parse(readFileSync(itemsPath, "utf8")) as PlayMarketItem[];
    const summary = existsSync(summaryPath) ? JSON.parse(readFileSync(summaryPath, "utf8")) : { key, label: key };
    // Explorer rows lack buy_now/sell_now; promote median into cycle quotes when a cycle exists.
    for (const row of items) {
      if (row.eligible && row.median_price) {
        if (row.buy_now == null) row.buy_now = row.median_price;
        if (row.sell_now == null && row.net_margin_pct != null) {
          row.sell_now = pythonRound(row.median_price * (1 + Math.max(0.05, row.net_margin_pct / 0.95)));
        } else if (row.sell_now == null) {
          row.sell_now = row.median_price;
        }
      }
      if (row.name) names.set(row.id, row.name);
    }
    // Enrich with playbook / top10 buy_now when present for this house.
    for (const file of ["playbook.json", "top10.json"]) {
      const blob = JSON.parse(readFileSync(path.join(publicDir, file), "utf8"));
      const rows = file === "playbook.json"
        ? [...(blob.plays || []), ...(blob.also_actionable || [])]
        : blob;
      for (const play of rows) {
        if (play.market_key !== key) continue;
        const item = items.find((row) => row.id === (play.item_id || play.id));
        if (!item) continue;
        if (play.buy_price != null) item.buy_now = play.buy_price;
        if (play.buy_now != null) item.buy_now = play.buy_now;
        if (play.sell_price != null) item.sell_now = play.sell_price;
        if (play.sell_now != null) item.sell_now = play.sell_now;
        if (play.buy_window) item.cheap = play.buy_window;
        if (play.cheap_label) item.cheap = play.cheap_label;
        if (play.sell_window) item.expensive = play.sell_window;
        if (play.expensive_label) item.expensive = play.expensive_label;
        if (play.cycle) item.cycle = play.cycle;
        item.eligible = true;
      }
    }
    let series: Record<string, SeriesSample> | undefined;
    if (existsSync(seriesPath)) series = JSON.parse(readFileSync(seriesPath, "utf8"));
    markets.push({
      key,
      label: summary.label || key,
      items,
      series,
    });
  }
  return buildMoneyPlays(markets, names, {
    recipes,
    defaultMarket: raid.default_market || DEFAULT_PLAYS_MARKET,
  });
}
