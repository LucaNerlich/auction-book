import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { formatLocal, localClock, TZ_NAME, WEEKDAYS } from "./clock.ts";
import { analyzeSeries } from "./cycles.ts";
import { fmtMoney } from "./economics.ts";
import { writeAuctions, writeJson, writeMetrics } from "./export.ts";
import { fallbackItem, loadItems, type ItemInfo } from "./items.ts";
import { parsePack, resolutionOf, SLOT_SECONDS, type MarketPack } from "./parse.ts";
import { buildPlay, buildPlaybook } from "./playbook.ts";
import { buildMoneyPlays, DEFAULT_PLAYS_MARKET } from "./plays.ts";
import { buildRaidDemand, DEFAULT_RAID_MARKET, RAID_CRAFTS } from "./raid.ts";
import { attachNames, buildSeasonalReport, TRACKED_IDS } from "./seasonal.ts";
import { median, num, pythonRound } from "./stats.ts";
import { writeSuggestions } from "./suggestions.ts";

const SERIES_CAP = 700;
const PRICE_CAP = 50_000 * 10_000;

function compact(price: number[], qty: number[], t0: number) {
  const p: (number | null)[] = [];
  const q: (number | null)[] = [];
  for (let i = 0; i < price.length; i++) {
    if (!Number.isFinite(price[i]) || price[i] <= 0 || !Number.isFinite(qty[i]) || qty[i] <= 0) {
      p.push(null);
      q.push(null);
    } else {
      p.push(Math.round(price[i]));
      q.push(Math.round(qty[i]));
    }
  }
  return { t0, step: SLOT_SECONDS, p, q };
}

function indexSeries(seriesMap: Map<number, Map<number, [number, number]>>, slots: number[]) {
  if (slots.length < 8) return null;
  const lo = 0.8;
  const hi = 1.25;
  let value = 100;
  const points: [number, number][] = [[slots[0] * SLOT_SECONDS, 100]];
  let members = 0;
  for (let i = 0; i < slots.length - 1; i++) {
    const left = slots[i];
    const right = slots[i + 1];
    const cands: [number, number, number][] = [];
    for (const [itemId, samples] of seriesMap) {
      const a = samples.get(left);
      const b = samples.get(right);
      if (!a || !b || a[0] <= 0 || b[0] <= 0 || a[1] < 20 || b[1] < 20) continue;
      cands.push([Math.sqrt(a[0] * a[1] * b[0] * b[1]), itemId, b[0] / a[0]]);
    }
    cands.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    const chosen = cands.slice(0, 25);
    members = chosen.length;
    if (chosen.length) {
      const cap = chosen.reduce((sum, row) => sum + row[0], 0) * 0.1;
      let nume = 0;
      let den = 0;
      for (const [weight, , ratio] of chosen) {
        const used = Math.min(weight, cap);
        nume += used * Math.log(Math.min(hi, Math.max(lo, ratio)));
        den += used;
      }
      value *= Math.exp(nume / den);
    }
    points.push([right * SLOT_SECONDS, pythonRound(value, 2)]);
  }
  const back = new Map(slots.map((slot, i) => [slot, points[i][1]]));
  const ref = back.get(slots[slots.length - 1] - 4);
  const change = ref ? pythonRound(((points[points.length - 1][1] - ref) / ref) * 100, 1) : null;
  return { name: "Goonberg Index", value: points[points.length - 1][1], change_24h_pct: change, members, series: points };
}

function weekdayGold(gold: number[], weekdays: number[]) {
  return WEEKDAYS.map((weekday, day) => {
    const sample = gold.filter((_, i) => weekdays[i] === day && Number.isFinite(gold[i]));
    return { weekday, slots: sample.length, median_gold: sample.length ? pythonRound(median(sample), 1) : null };
  });
}

function gridOf(pack: MarketPack): [number[], number[]] {
  const six = pack.slots.filter((slot) => resolutionOf(slot) === "6h");
  if (!six.length) throw new Error(`${pack.market} has no 6-hour slots`);
  const start = Math.min(...six);
  const end = Math.max(...six);
  const grid: number[] = [];
  const timestamps: number[] = [];
  for (let slot = start; slot <= end; slot++) {
    grid.push(slot);
    timestamps.push(slot * SLOT_SECONDS);
  }
  return [grid, timestamps];
}

function utcLabel(ts: number): string {
  const date = new Date(ts * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  return `${day} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${hour}:${minute} UTC`;
}

export function processMarket(pack: MarketPack, items: Map<number, ItemInfo>) {
  const [grid, timestamps] = gridOf(pack);
  const tzName = TZ_NAME[pack.region];
  const clock = localClock(timestamps, tzName);
  const slotOf = new Map(grid.map((slot, index) => [slot, index]));
  const n = grid.length;
  const t0 = timestamps[0];
  const snap = formatLocal(pack.snapshotTs, tzName);
  const auctions = { region: pack.region, ruleset: pack.ruleset, faction: pack.faction, itemId: [] as number[], slotIndex: [] as number[], ts: [] as number[], price: [] as number[], qty: [] as number[], resolution: [] as string[] };
  const seriesMap = new Map<number, Map<number, [number, number]>>();
  const explorer: Record<string, any>[] = [];
  const eligible: Record<string, any>[] = [];
  const metricRows: Record<string, any>[] = [];
  const seriesOut = new Map<number, [number, number, ReturnType<typeof compact>]>();
  const tracked = new Map<number, { p: number[]; q: number[] }>();
  const funnel: Record<string, number> = {};
  const listedGold = new Array(n).fill(0);
  let lastGold = 0;
  const lastSlot = grid[n - 1];

  for (const [itemId, points] of pack.history) {
    const info = items.get(itemId) ?? fallbackItem(itemId);
    const price = new Array(n).fill(NaN);
    const qty = new Array(n).fill(NaN);
    const samples = new Map<number, [number, number]>();
    for (const [slot, rawPrice, rawQty] of points) {
      const kind = resolutionOf(slot);
      auctions.itemId.push(itemId);
      auctions.slotIndex.push(slot);
      auctions.ts.push(slot * SLOT_SECONDS);
      auctions.price.push(rawPrice);
      auctions.qty.push(rawQty);
      auctions.resolution.push(kind);
      if (kind !== "6h") continue;
      const pos = slotOf.get(slot);
      if (pos == null) continue;
      price[pos] = rawPrice;
      qty[pos] = rawQty;
      samples.set(slot, [rawPrice, rawQty]);
      if (rawPrice <= PRICE_CAP) {
        listedGold[pos] += (rawPrice * rawQty) / 10000;
        if (slot === lastSlot) lastGold += (rawPrice * rawQty) / 10000;
      }
    }
    if (samples.size) seriesMap.set(itemId, samples);
    const result = analyzeSeries(price, qty, grid, timestamps, clock.weekdays, clock.hours, info.bonding, info.classId);
    funnel[result.reject] = (funnel[result.reject] ?? 0) + 1;
    const [snapPrice, snapQty] = pack.snapshot.get(itemId) ?? [0, 0];
    const row: Record<string, any> = {
      market_key: pack.key,
      market_label: pack.label,
      region: pack.region,
      ruleset: pack.ruleset,
      faction: pack.faction,
      item_id: itemId,
      name: info.name,
      quality: info.quality,
      class_name: info.className,
      subclass_name: info.subclassName,
      bonding: info.bonding,
      stack: info.stack,
      vendor: info.vendorCopper,
      n_listed: result.nListed,
      n_inliers: result.nInliers,
      listing_freq: num(result.listingFreq, 3),
      span_days: num(result.spanDays, 2),
      median_price: num(result.medianPrice, 1),
      median_qty: num(result.medianQty, 1),
      volatility: num(result.volatility, 4),
      cv: num(result.cv, 3),
      return_acf: num(result.returnAcf, 3),
      half_life_hours: num(result.halfLifeHours, 1),
      cycle: result.cycle,
      cheap_label: result.cheapLabel,
      expensive_label: result.expensiveLabel,
      net_margin_pct: num(result.netMarginPct, 3),
      net_copper: num(result.netCopper, 1),
      reliability: num(result.reliability, 3),
      spearman: num(result.spearman, 3),
      lag_corr: num(result.lagCorr, 3),
      score: num(result.score, 3),
      gold_per_week: num(result.goldPerWeek, 3),
      eligible: result.eligible,
      reject: result.reject,
      buy_now: num(result.buyNow, 1),
      sell_now: num(result.sellNow, 1),
      cheap_qty: num(result.cheapQty, 1),
      removal_p25: num(result.removalP25, 1),
      removal_median: num(result.removalMedian, 1),
      recent_price: num(result.recentPrice, 1),
      recent_qty: num(result.recentQty, 1),
      snapshot_price: snapPrice,
      snapshot_qty: snapQty,
      snapshot_ts_label: snap.label,
      snapshot_hour: snap.hour,
      snapshot_weekday: snap.weekday,
      profile_day: result.profileDay,
      profile_week: result.profileWeek,
      cycles_per_week: result.cycle === "daily" ? 7 : result.cycle === "weekly" ? 1 : 0,
    };
    metricRows.push(row);
    explorer.push({
      id: itemId,
      name: info.name,
      quality: info.quality,
      class: info.className,
      subclass: info.subclassName,
      bonding: info.bonding,
      stack: info.stack,
      vendor: info.vendorCopper,
      median_price: row.median_price,
      median_qty: row.median_qty,
      listing_freq: row.listing_freq,
      volatility: row.volatility,
      cv: row.cv,
      cycle: row.cycle,
      cheap: row.cheap_label,
      expensive: row.expensive_label,
      net_margin_pct: row.net_margin_pct,
      score: row.score,
      eligible: row.eligible,
      reject: row.reject,
      half_life_hours: row.half_life_hours,
      n_listed: row.n_listed,
    });
    const keepChart = result.eligible || (result.nListed >= 16 && (result.medianQty || 0) >= 8) || TRACKED_IDS.has(itemId);
    if (keepChart) seriesOut.set(itemId, [result.score || 0, result.medianQty || 0, compact(price, qty, t0)]);
    if (TRACKED_IDS.has(itemId)) tracked.set(itemId, { p: price.slice(), q: qty.slice() });
    if (result.eligible) eligible.push({ ...row, series: compact(price, qty, t0) });
  }

  let series = seriesOut;
  if (series.size > SERIES_CAP) {
    const ranked = [...series.entries()].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]);
    const keep = new Set(ranked.slice(0, SERIES_CAP).map(([id]) => id));
    for (const id of series.keys()) if (TRACKED_IDS.has(id)) keep.add(id);
    series = new Map([...series].filter(([id]) => keep.has(id)));
  }

  const index = indexSeries(seriesMap, grid);
  return {
    key: pack.key,
    label: pack.label,
    region: pack.region,
    ruleset: pack.ruleset,
    faction: pack.faction,
    tz: tzName,
    utc_offset_min: clock.offsetMin,
    snapshot_label: snap.label,
    snapshot_ts: pack.snapshotTs,
    n_items: pack.history.size,
    n_slots: n,
    slots: timestamps.slice(),
    first_ts: t0,
    last_ts: timestamps[timestamps.length - 1],
    listed_gold_last: pythonRound(lastGold, 1),
    listed_gold_median: pythonRound(median(listedGold), 1),
    weekday_gold: weekdayGold(listedGold, clock.weekdays),
    index,
    funnel,
    eligible,
    explorer,
    series: Object.fromEntries([...series].map(([id, payload]) => [String(id), payload[2]])),
    timestamps,
    tracked,
    auctions,
    metricRows,
  };
}

function dedupe(rows: Record<string, any>[]): Record<string, any>[] {
  const best = new Map<number, Record<string, any>>();
  for (const row of rows) {
    const current = best.get(row.item_id);
    if (!current || (row.score || 0) > (current.score || 0)) best.set(row.item_id, row);
  }
  return [...best.values()].sort((a, b) => (b.score || 0) - (a.score || 0));
}

function publicFlip(row: Record<string, any>, rank: number) {
  return {
    rank,
    item_id: row.item_id,
    name: row.name,
    quality: row.quality,
    class_name: row.class_name,
    subclass_name: row.subclass_name,
    bonding: row.bonding,
    stack: row.stack,
    vendor: row.vendor,
    market_key: row.market_key,
    market_label: row.market_label,
    cycle: row.cycle,
    cheap_label: row.cheap_label,
    expensive_label: row.expensive_label,
    buy_now: row.buy_now,
    sell_now: row.sell_now,
    net_margin_pct: row.net_margin_pct,
    net_copper: row.net_copper,
    median_qty: row.median_qty,
    listing_freq: row.listing_freq,
    score: row.score,
    gold_per_week: row.gold_per_week,
    reliability: row.reliability,
    lag_corr: row.lag_corr,
    spearman: row.spearman,
    volatility: row.volatility,
    cv: row.cv,
    half_life_hours: row.half_life_hours,
    return_acf: row.return_acf,
    profile_day: row.profile_day,
    profile_week: row.profile_week,
    series: row.series,
  };
}

function marketMeta(market: ReturnType<typeof processMarket>) {
  return {
    key: market.key,
    label: market.label,
    region: market.region,
    ruleset: market.ruleset,
    faction: market.faction,
    tz: market.tz,
    utc_offset_min: market.utc_offset_min,
    n_items: market.n_items,
    n_slots: market.n_slots,
    first_ts: market.first_ts,
    last_ts: market.last_ts,
    listed_gold_last: market.listed_gold_last,
    listed_gold_median: market.listed_gold_median,
    snapshot_label: market.snapshot_label,
    index_value: market.index?.value ?? null,
    index_24h: market.index?.change_24h_pct ?? null,
  };
}

function coverageOf(markets: ReturnType<typeof processMarket>[], metricRows: Record<string, any>[], ranked: Record<string, any>[]) {
  const funnel: Record<string, number> = {};
  for (const market of markets) {
    for (const [key, count] of Object.entries(market.funnel)) funnel[key] = (funnel[key] ?? 0) + count;
  }
  const busiest = markets.reduce((best, market) => (market.listed_gold_last > best.listed_gold_last ? market : best));
  const closes = markets.map((market) => market.index?.series?.at(-1)?.[1]).filter((value): value is number => value != null);
  const indexClose = busiest.index?.series?.at(-1)?.[1] ?? null;
  let indexNote: string | null = null;
  if (indexClose != null && closes.length) {
    const liquid = markets.filter((market) => market.listed_gold_last >= 500_000 && market.index).map((market) => market.index!.series.at(-1)![1]);
    indexNote = `The Goonberg index on ${busiest.label} starts this file at 100 and finishes at ${pythonRound(indexClose).toFixed(0)}. Houses with at least 500,000g listed finished between ${pythonRound(Math.min(...liquid)).toFixed(0)} and ${pythonRound(Math.max(...liquid)).toFixed(0)}. Thinner neutral and roleplay houses finished lower, down to ${pythonRound(Math.min(...closes)).toFixed(0)}. Listed commodity prices fell through the fortnight. A cycle edge is a wiggle on that decline. The buy and sell quotes are scaled to the last 48 hours, which already sits on the lower level, and another leg down can erase an 8% gap.`;
  }
  const first = Math.min(...markets.map((market) => market.first_ts));
  const last = Math.max(...markets.map((market) => market.last_ts));
  return {
    markets: markets.length,
    item_rows: metricRows.length,
    unique_items: new Set(metricRows.map((row) => row.item_id)).size,
    eligible_rows: markets.reduce((sum, market) => sum + (market.funnel.ok ?? 0), 0),
    eligible_unique: ranked.length,
    first_ts: first,
    last_ts: last,
    first_label: utcLabel(first),
    last_label: utcLabel(last),
    snapshot_ts: markets[0]?.snapshot_ts ?? null,
    snapshot_utc: markets[0] ? utcLabel(markets[0].snapshot_ts) : null,
    snapshot_label: markets[0]?.snapshot_label ?? null,
    slot_seconds: SLOT_SECONDS,
    slots_6h: markets[0]?.n_slots ?? 0,
    daily_points_excluded_from_cycles: "Slots at or before 2 Dec 2026 12:00 UTC are one-price-per-day and are stored with resolution=day. Cycle and seasonal stats use the 6-hour grid only.",
    busiest: busiest.label,
    busiest_key: busiest.key,
    busiest_gold: `${pythonRound(busiest.listed_gold_last).toLocaleString("en-US")}g`,
    index_close: indexClose,
    index_note: indexNote,
    funnel,
    ah_cut: 0.05,
    score: "(net copper after the 5% cut, scaled to the last 48 hours) / 10000 × max(1, 0.15 × median listed qty) × cycles per week × max(0, Spearman) × max(0, lag correlation)",
  };
}

function discoverPacks(raw: string): string[] {
  const paths: string[] = [];
  for (const entry of readdirSync(raw, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith("GoonbergData_")) continue;
    const file = path.join(raw, entry.name, "Data.lua");
    paths.push(file);
  }
  paths.sort();
  return paths;
}

export type BuildOptions = {
  /** House keys to score (`eu-normal-alliance`, …). `"all"` or omit = every house in the pack. */
  markets?: string[] | "all";
};

export async function build(raw: string, dbc: string, processed: string, publicDir: string, options: BuildOptions = {}) {
  for (const table of ["ItemSparse.csv", "Item.csv", "ItemSubClass.csv"]) {
    const dest = path.join(dbc, table);
    if (!existsSync(dest)) {
      throw new Error(
        `missing ${dest}; run \`bash scripts/download_sources.sh\` or \`npm run update\` to fetch the Forever item tables`,
      );
    }
  }
  const items = loadItems(path.join(dbc, "ItemSparse.csv"), path.join(dbc, "Item.csv"), path.join(dbc, "ItemSubClass.csv"));
  const linen = items.get(2589);
  if (!linen || linen.name !== "Linen Cloth" || linen.vendorCopper !== 13 || linen.className !== "Trade Goods") {
    throw new Error(`item database failed the linen check: ${linen?.name}`);
  }
  const paths = discoverPacks(raw);
  if (paths.length !== 24) throw new Error(`expected 24 Data.lua files under ${raw}, found ${paths.length}`);
  const wanted = !options.markets || options.markets === "all" ? null : new Set(options.markets);
  const markets = [];
  const metricRows: Record<string, any>[] = [];
  const tables = [];
  const seenKeys = new Set<string>();
  for (const file of paths) {
    const pack = parsePack(readFileSync(file, "utf8"));
    seenKeys.add(pack.key);
    if (wanted && !wanted.has(pack.key)) continue;
    console.log(`scoring ${pack.label} (${pack.history.size} items)`);
    const market = processMarket(pack, items);
    markets.push(market);
    metricRows.push(...market.metricRows);
    tables.push(market.auctions);
  }
  if (wanted) {
    const missing = [...wanted].filter((key) => !seenKeys.has(key));
    if (missing.length) throw new Error(`unknown market key(s): ${missing.join(", ")}`);
    if (!markets.length) throw new Error(`no markets matched filter ${[...wanted].join(", ")}`);
  }
  mkdirSync(processed, { recursive: true });
  await writeAuctions(path.join(processed, "auctions.parquet"), tables);
  await writeMetrics(path.join(processed, "item_metrics.parquet"), metricRows);

  const seen = [...new Set(metricRows.map((row) => row.item_id))].sort((a, b) => a - b);
  const itemsPath = path.join(path.dirname(processed), "reference", "items.csv");
  mkdirSync(path.dirname(itemsPath), { recursive: true });
  const lines = ["item_id,name,quality,class,subclass,bonding,stack,vendor_copper"];
  for (const itemId of seen) {
    const info = items.get(itemId) ?? fallbackItem(itemId);
    lines.push(`${itemId},"${info.name.replaceAll('"', "'")}",${info.quality},"${info.className}","${info.subclassName}",${info.bonding},${info.stack},${info.vendorCopper}`);
  }
  writeFileSync(itemsPath, lines.join("\n") + "\n");

  const ranked = dedupe(markets.flatMap((market) => market.eligible));
  const top = ranked.slice(0, 10);
  const coverage = coverageOf(markets, metricRows, ranked);
  const playbook = buildPlaybook(top, coverage);
  if (playbook.actionable_count < 5) {
    const chosen = new Set(top.map((row) => row.item_id));
    const extra = ranked
      .filter((row) => !chosen.has(row.item_id))
      .map((row) => [buildPlay(row, 0).profit_after_deposit as number, row] as const)
      .filter(([profit]) => profit > 0)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 10);
    playbook.also_actionable = extra.map(([, row], index) => buildPlay(row, index + 1));
  } else playbook.also_actionable = [];

  const quotes = new Map<number, Record<string, any>>();
  const seasonalInput = markets.map((market) => {
    const series: Record<number, { p: number[]; q: number[] }> = {};
    for (const [itemId, sample] of market.tracked) {
      series[itemId] = sample;
      const listedP: number[] = [];
      const listedQ: number[] = [];
      for (let i = 0; i < sample.p.length; i++) {
        if (Number.isFinite(sample.p[i]) && sample.p[i] > 0 && Number.isFinite(sample.q[i]) && sample.q[i] > 0) {
          listedP.push(sample.p[i]);
          listedQ.push(sample.q[i]);
        }
      }
      if (listedP.length < 4) continue;
      const medQ = median(listedQ);
      const current = quotes.get(itemId);
      if (!current || medQ > current.median_qty) {
        quotes.set(itemId, {
          median_price: pythonRound(median(listedP)),
          median_qty: pythonRound(medQ, 1),
          market_label: market.label,
          market_key: market.key,
        });
      }
    }
    return { key: market.key, label: market.label, region: market.region, timestamps: market.timestamps, series };
  });
  const names = new Map<number, string>();
  const stacks = new Map<number, number>();
  for (const itemId of TRACKED_IDS) {
    const info = items.get(itemId) ?? fallbackItem(itemId);
    names.set(itemId, info.name);
    stacks.set(itemId, info.stack);
  }
  const report = buildSeasonalReport(seasonalInput);
  attachNames(report, names, stacks);
  for (const row of report.hypotheses) {
    const quote = quotes.get(row.item_id);
    if (!quote?.median_price) {
      row.off_season_price = null;
      continue;
    }
    row.off_season_price = quote.median_price;
    row.off_season_qty = quote.median_qty;
    row.off_season_market = quote.market_label;
    row.text += ` The December median on ${quote.market_label} is ${fmtMoney(quote.median_price)} with about ${pythonRound(quote.median_qty).toFixed(0)} listed. That is an off-season reference. No sell price was measured, so no margin is claimed.`;
  }
  for (const row of report.measured) {
    const market = markets.find((item) => item.key === row.market_key);
    const tracked = market?.tracked.get(row.item_id);
    if (market && tracked) row.series = compact(tracked.p, tracked.q, market.first_ts);
  }

  mkdirSync(publicDir, { recursive: true });
  for (const market of markets) {
    const folder = path.join(publicDir, "m", market.key);
    writeJson(path.join(folder, "summary.json"), {
      key: market.key,
      label: market.label,
      region: market.region,
      ruleset: market.ruleset,
      faction: market.faction,
      tz: market.tz,
      utc_offset_min: market.utc_offset_min,
      slots: market.slots,
      n_items: market.n_items,
      n_slots: market.n_slots,
      listed_gold_last: market.listed_gold_last,
      listed_gold_median: market.listed_gold_median,
      weekday_gold: market.weekday_gold,
      index: market.index,
      funnel: market.funnel,
      snapshot_label: market.snapshot_label,
    });
    writeJson(path.join(folder, "items.json"), market.explorer);
    writeJson(path.join(folder, "series.json"), market.series);
  }
  const raidNames = new Map<number, string>();
  for (const recipe of RAID_CRAFTS.recipes) {
    const product = items.get(recipe.item_id) ?? fallbackItem(recipe.item_id);
    raidNames.set(recipe.item_id, product.name);
    for (const mat of recipe.reagents) {
      const info = items.get(mat.item_id) ?? fallbackItem(mat.item_id);
      raidNames.set(mat.item_id, info.name);
    }
  }
  const raidMarkets = markets.map((market) => ({
    key: market.key,
    label: market.label,
    items: market.metricRows.map((row) => ({
      id: row.item_id,
      name: row.name,
      quality: row.quality,
      stack: row.stack,
      vendor: row.vendor,
      median_price: row.median_price,
      median_qty: row.median_qty,
      listing_freq: row.listing_freq,
      cycle: row.cycle,
      cheap: row.cheap_label,
      expensive: row.expensive_label,
      net_margin_pct: row.net_margin_pct,
      score: row.score,
      eligible: row.eligible,
      reject: row.reject,
      buy_now: row.buy_now,
      sell_now: row.sell_now,
      cheap_qty: row.cheap_qty,
      removal_p25: row.removal_p25,
      reliability: row.reliability,
      lag_corr: row.lag_corr,
      spearman: row.spearman,
      half_life_hours: row.half_life_hours,
      volatility: row.volatility,
      gold_per_week: row.gold_per_week,
      recent_price: row.recent_price,
      recent_qty: row.recent_qty,
      snapshot_price: row.snapshot_price,
      snapshot_qty: row.snapshot_qty,
      snapshot_ts_label: row.snapshot_ts_label,
      snapshot_hour: row.snapshot_hour,
      snapshot_weekday: row.snapshot_weekday,
    })),
    series: market.series as Record<string, { t0: number; step: number; p: (number | null)[]; q: (number | null)[] }>,
  }));
  const defaultMarket = markets.some((market) => market.key === DEFAULT_RAID_MARKET)
    ? DEFAULT_RAID_MARKET
    : markets[0]?.key;
  const raid = buildRaidDemand(raidMarkets, raidNames, { defaultMarket });
  const playNames = new Map(raidNames);
  for (const market of markets) {
    for (const row of market.metricRows) playNames.set(row.item_id, row.name);
  }
  const moneyPlays = buildMoneyPlays(raidMarkets, playNames, {
    defaultMarket: markets.some((market) => market.key === DEFAULT_PLAYS_MARKET) ? DEFAULT_PLAYS_MARKET : defaultMarket,
  });

  writeJson(path.join(publicDir, "meta.json"), { markets: markets.map(marketMeta), coverage });
  writeJson(path.join(publicDir, "top10.json"), top.map((row, index) => publicFlip(row, index + 1)));
  writeJson(path.join(publicDir, "playbook.json"), playbook);
  writeJson(path.join(publicDir, "seasonal.json"), report);
  writeJson(path.join(publicDir, "raid_demand.json"), raid);
  writeJson(path.join(publicDir, "plays.json"), moneyPlays);
  writeSuggestions(playbook, report, coverage.snapshot_label || "", undefined, moneyPlays);
  writeJson(path.join(processed, "coverage.json"), coverage);
  writeJson(path.join(processed, "top10.json"), top.map((row, index) => publicFlip(row, index + 1)));
  writeJson(path.join(processed, "raid_demand.json"), raid);
  writeJson(path.join(processed, "plays.json"), moneyPlays);
  const thin = raid.ingredients.filter((row) => row.signal === "thin_vs_demand").length;
  console.log(`eligible rows ${markets.reduce((sum, market) => sum + market.eligible.length, 0)}, unique ${ranked.length}, top ${top.length}, playbook actionable ${playbook.actionable_count}, stock-up ${report.stock_up.length}, raid tips ${raid.actionable_count}/${raid.suggestions.length}, thin ${thin}, money plays ${moneyPlays.plays.length}`);
  return { coverage, top, playbook, seasonal: report, raid, plays: moneyPlays };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invoked) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const argv = process.argv.slice(2);
  const arg = (name: string, fallback: string) => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : fallback;
  };
  let markets: BuildOptions["markets"];
  if (argv.includes("--all")) markets = "all";
  else {
    const value = arg("--markets", "");
    if (value) markets = value.split(",").map((part) => part.trim()).filter(Boolean);
  }
  await build(
    arg("--raw", path.join(root, "data", "raw", "unpacked")),
    arg("--dbc", path.join(root, "data", "reference", "source")),
    arg("--processed", path.join(root, "data", "processed")),
    arg("--public", path.join(root, "dashboard", "public", "data")),
    { markets },
  );
}
