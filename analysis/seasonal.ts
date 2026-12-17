import { readFileSync } from "node:fs";
import { fmtMoney, netAfterCut, netMargin } from "./economics.ts";
import { median, pythonRound } from "./stats.ts";

export interface CatalogEvent {
  id: string;
  name: string;
  in_calendar: boolean;
  in_data: boolean;
  when: string;
  note: string;
}

export interface TrackedItem {
  id: number;
  event: string;
  role: string;
  qty: number;
  use: string;
  confound: boolean;
  name?: string;
}

const catalog = JSON.parse(readFileSync(new URL("./catalog.json", import.meta.url), "utf8")) as {
  events: CatalogEvent[];
  tracked: TrackedItem[];
};

export const EVENTS: CatalogEvent[] = catalog.events;
export const TRACKED: TrackedItem[] = catalog.tracked.map((row) => ({ ...row }));
export const TRACKED_IDS = new Set(TRACKED.map((row) => row.id));

export const DARKMOON_UTC: Record<string, [number, number]> = {
  US: [Date.UTC(2026, 11, 7, 12) / 1000, Date.UTC(2026, 11, 14, 12) / 1000],
  EU: [Date.UTC(2026, 11, 7, 3) / 1000, Date.UTC(2026, 11, 14, 3) / 1000],
};
export const WINTER_UTC: Record<string, [number, number]> = {
  US: [Date.UTC(2026, 11, 15, 14) / 1000, Date.UTC(2027, 0, 2, 14) / 1000],
  EU: [Date.UTC(2026, 11, 15, 5) / 1000, Date.UTC(2027, 0, 2, 5) / 1000],
};

export interface Reading {
  eventN: number;
  offN: number;
  eventPrice: number;
  offPrice: number;
  eventQty: number;
  offQty: number;
  netMarginPct: number;
  netCopper: number;
  movePct: number;
  status: string;
  earlyN?: number;
  lateN?: number;
  earlyPrice?: number;
  latePrice?: number;
  noise?: number;
  marketKey?: string;
  marketLabel?: string;
  region?: string;
}

function windowMask(timestamps: number[], start: number, end: number): boolean[] {
  return timestamps.map((ts) => ts < end && ts + 6 * 3600 > start);
}

function take(values: number[], mask: boolean[]): number[] {
  return values.filter((_, i) => mask[i]);
}

export function measureItem(price: number[], qty: number[], timestamps: number[], start: number, end: number): Reading {
  const listed = price.map((value, i) => Number.isFinite(value) && value > 0 && Number.isFinite(qty[i]) && qty[i] > 0);
  const during = windowMask(timestamps, start, end);
  const event = listed.map((flag, i) => flag && during[i]);
  const off = listed.map((flag, i) => flag && !during[i]);
  const out: Reading = {
    eventN: event.filter(Boolean).length,
    offN: off.filter(Boolean).length,
    eventPrice: NaN,
    offPrice: NaN,
    eventQty: NaN,
    offQty: NaN,
    netMarginPct: NaN,
    netCopper: NaN,
    movePct: NaN,
    status: "unlisted",
  };
  if (out.eventN === 0 && out.offN === 0) return out;
  if (out.offN) {
    out.offPrice = median(take(price, off));
    out.offQty = median(take(qty, off));
  }
  if (out.eventN) {
    out.eventPrice = median(take(price, event));
    out.eventQty = median(take(qty, event));
  }
  if (out.eventN < 4 || out.offN < 8 || !out.offPrice || !out.eventPrice) {
    out.status = out.eventN || out.offN ? "partial" : "unlisted";
    if (out.offPrice && out.eventPrice) {
      out.movePct = out.eventPrice / out.offPrice - 1;
      const margin = netMargin(out.eventPrice, out.offPrice);
      out.netMarginPct = margin ?? NaN;
      out.netCopper = netAfterCut(out.eventPrice, out.offPrice);
    }
    return out;
  }
  const early = listed.map((flag, i) => flag && timestamps[i] + 6 * 3600 <= start);
  const late = listed.map((flag, i) => flag && timestamps[i] >= end);
  out.earlyN = early.filter(Boolean).length;
  out.lateN = late.filter(Boolean).length;
  out.earlyPrice = out.earlyN ? median(take(price, early)) : NaN;
  out.latePrice = out.lateN ? median(take(price, late)) : NaN;
  out.movePct = out.eventPrice / out.offPrice - 1;
  const margin = netMargin(out.eventPrice, out.offPrice);
  out.netMarginPct = margin ?? NaN;
  out.netCopper = netAfterCut(out.eventPrice, out.offPrice);
  const offIdx = off.map((flag, i) => (flag ? i : -1)).filter((i) => i >= 0);
  const diffs: number[] = [];
  for (let k = 0; k < offIdx.length - 1; k++) {
    const i = offIdx[k];
    const j = offIdx[k + 1];
    if (timestamps[j] - timestamps[i] <= 6 * 3600 + 1) diffs.push(Math.abs(Math.log(price[j] / price[i])));
  }
  const noise = diffs.length ? median(diffs) : 0.05;
  out.noise = noise;
  const jump = Math.abs(Math.log(out.eventPrice / out.offPrice));
  const pays = margin != null && margin >= 0.05 && out.netCopper >= 25 && jump > Math.max(0.04, noise);
  const aboveEarly = (out.earlyN ?? 0) >= 4 && out.eventPrice > (out.earlyPrice ?? NaN) * 1.02;
  const aboveLate = (out.lateN ?? 0) >= 4 && out.eventPrice > (out.latePrice ?? NaN) * 1.02;
  const fileEndsDuring = timestamps[timestamps.length - 1] < end;
  if (pays && aboveEarly && aboveLate) out.status = "spike";
  else if (pays && fileEndsDuring && aboveEarly && (out.lateN ?? 0) < 4) out.status = "opening";
  else if (
    (out.earlyN ?? 0) >= 4 &&
    (out.lateN ?? 0) >= 4 &&
    out.eventPrice < (out.earlyPrice ?? NaN) &&
    out.eventPrice > (out.latePrice ?? NaN) * 1.02
  ) out.status = "trend";
  else if (out.eventPrice < out.offPrice * 0.97) out.status = "cheaper";
  else out.status = "flat";
  return out;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function roundOrNull(value: unknown, digits = 0): number | null {
  if (!finite(value)) return null;
  return pythonRound(value, digits);
}

export function storageLine(name: string, stack: number, units: number): string {
  const size = Math.max(1, stack);
  const slots = units ? Math.ceil(units / size) : 0;
  return `${units} ${name} fills ${slots} ${slots === 1 ? "bag slot" : "bag slots"} at ${size} per stack.`;
}

function buyWhen(eventId: string, recommend: boolean): string {
  if (eventId === "darkmoon") {
    return recommend
      ? "The days the faire is dark. In this file that is 2–6 Dec and the hours after 14 Dec. Next gap before the faire is about 14 Dec through 3 Jan, then sell 4–11 Jan."
      : "No buy. This month's faire did not clear a repeatable premium over the adjacent days.";
  }
  return recommend
    ? "For this year, the cheap window was before 15 Dec and has closed. For 2027, after 2 Jan, once the holiday vendors leave."
    : "No buy from this opening. The first hours of the feast did not clear the 5% cut against the prior two weeks.";
}

function sellWhen(eventId: string): string {
  return eventId === "darkmoon"
    ? "While the faire is open and the carnies are accepting turn-ins: 7–14 Dec in this file, and 4–11 Jan 2027 next."
    : "After 15 Dec 06:00 realm time, once Greatfather Winter is in Ironforge and Orgrimmar. The file only sees the first hours of that.";
}

function measuredText(spec: TrackedItem, event: CatalogEvent, headline: Record<string, any> | null, recommend: boolean, confidence: string, lot: number, spikes: number, compared: number): string {
  const name = spec.name || `Item ${spec.id}`;
  if (!headline || headline.status === "unlisted") {
    return `${name} did not show up often enough on any auction house in this file to price the ${event.name} trade. ${spec.use}`;
  }
  const margin = headline.netMarginPct;
  const marginText = finite(margin) ? `${(margin * 100).toFixed(1)}%` : "n/a";
  let shoulders = "";
  if (headline.earlyN && headline.lateN) {
    shoulders = ` Before it, ${fmtMoney(headline.earlyPrice)} across ${headline.earlyN} slots; after it, ${fmtMoney(headline.latePrice)} across ${headline.lateN} slots.`;
  } else if (headline.earlyN) {
    shoulders = ` Before it, ${fmtMoney(headline.earlyPrice)} across ${headline.earlyN} slots. This file ends while the event is still open, so there is no after-price.`;
  }
  let base = `On ${headline.marketLabel}, the median outside the event was ${fmtMoney(headline.offPrice)} (${headline.offN} slots) and during it ${fmtMoney(headline.eventPrice)} (${headline.eventN} slots). After the 5% cut that is ${marginText} per item.${shoulders} ${spikes} of ${compared} markets cleared the same kind of move.`;
  const offQty = headline.offQty || 0;
  const eventQty = headline.eventQty || 0;
  if (offQty && eventQty > offQty * 1.8) base += " Listed quantity rose with the price, so this was not a shortage.";
  else if (offQty && eventQty < offQty * 0.75) base += " Listed quantity fell while the price rose.";
  if (spec.confound) base += " Raid week started 9 Dec, and this item is also a raiding material, so the move is not attributed to the holiday.";
  if (spec.role === "event-only") base += " This item is not something you can warehouse before the vendors or the drops exist.";
  if (recommend) base += ` Confidence is ${confidence}: one observed cycle, not a year of seasons. A cautious lot is ${lot}, which is a handful of turn-ins and not more than 15% of the off-window listings.`;
  else if (headline.status === "cheaper") base += " It was cheaper during the window than outside it. Stocking it for the event would have lost money.";
  else if (headline.status === "trend") base += " The event price sits between a higher price before the window and a lower price after it. That is the market drifting down, not a holiday bump.";
  else if (headline.status === "opening") base += " Only the opening hours are in this file. It is not a completed season.";
  else if (headline.status === "partial") base += " There are not enough slots on both sides of the window to call this a spike.";
  else base += " The gap is inside ordinary noise, or it does not clear both the days before the event and the days after it. Not a stock-up.";
  return base;
}

function summarize(spec: TrackedItem, event: CatalogEvent, readings: Record<string, any>[]): Record<string, any> {
  const usable = readings.filter((row) => ["spike", "opening", "trend", "flat", "cheaper", "partial"].includes(row.status) && finite(row.offPrice));
  const positive = new Set(spec.event === "winter-veil" ? ["opening", "spike"] : ["spike"]);
  const spikes = usable.filter((row) => positive.has(row.status));
  const listed = readings.filter((row) => finite(row.offQty));
  const headline = listed.length ? listed.reduce((best, row) => ((row.offQty || 0) > (best.offQty || 0) ? row : best)) : null;
  const compared = usable.filter((row) => row.status !== "partial" && finite(row.movePct));
  const agree = compared.length ? compared.filter((row) => row.movePct > 0.03).length / compared.length : 0;
  const share = compared.length ? spikes.length / compared.length : 0;
  const headlineOk = Boolean(headline) && positive.has(headline.status);
  let recommend = headlineOk && agree >= 0.6 && share >= 0.45 && !spec.confound && spec.role !== "event-only";
  let confidence = "low";
  if (recommend && spec.event !== "winter-veil" && (headline?.eventN || 0) >= 12 && agree >= 0.7 && share >= 0.5) confidence = "medium";
  if (spec.event === "winter-veil") {
    confidence = "low";
    recommend = recommend && headline != null && (headline.eventN || 0) >= 4;
  }
  if (!recommend) confidence = "none";
  let lot = spec.qty * 4;
  if (headline && finite(headline.offQty)) lot = Math.trunc(Math.max(spec.qty, Math.min(lot, Math.floor(0.15 * headline.offQty))));
  const text = measuredText(spec, event, headline, recommend, confidence, lot, spikes.length, compared.length);
  return {
    item_id: spec.id,
    event_id: spec.event,
    event: event.name,
    role: spec.role,
    use: spec.use,
    confound: spec.confound,
    recommend,
    confidence: headline && headline.status !== "unlisted" ? confidence : "none",
    status: headline?.status ?? "unlisted",
    markets_compared: compared.length,
    markets_spiked: spikes.length,
    agreement: compared.length ? pythonRound(agree, 2) : null,
    market_label: headline?.marketLabel ?? null,
    market_key: headline?.marketKey ?? null,
    buy_price: roundOrNull(headline?.offPrice),
    sell_price: roundOrNull(headline?.eventPrice),
    buy_when: buyWhen(spec.event, recommend),
    sell_when: sellWhen(spec.event),
    net_margin_pct: roundOrNull(headline?.netMarginPct, 3),
    net_copper: roundOrNull(headline?.netCopper),
    off_qty: roundOrNull(headline?.offQty),
    event_qty: roundOrNull(headline?.eventQty),
    event_n: headline?.eventN ?? 0,
    off_n: headline?.offN ?? 0,
    early_price: roundOrNull(headline?.earlyPrice),
    late_price: roundOrNull(headline?.latePrice),
    early_n: headline?.earlyN ?? 0,
    late_n: headline?.lateN ?? 0,
    lot,
    hold: spec.event === "darkmoon"
      ? "The next faire after this file is 4–11 Jan 2027, about three weeks of bag space."
      : "Winter Veil 2026 is already open in this snapshot. A buy for next year sits until 15 Dec 2027.",
    text,
  };
}

function hypothesis(spec: TrackedItem): Record<string, any> {
  const event = EVENTS.find((row) => row.id === spec.event)!;
  return {
    item_id: spec.id,
    event_id: spec.event,
    event: event.name,
    role: spec.role,
    use: spec.use,
    when: event.when,
    confidence: "hypothesis",
    recommend: false,
    text: `${event.name} is not inside this price file (${event.when}). ${event.note} ${spec.use} No expected margin is stated, because none was measured.`,
  };
}

export function buildSeasonalReport(markets: { key: string; label: string; region: string; timestamps: number[]; series: Record<number, { p: number[]; q: number[] }> }[]): Record<string, any> {
  const measured = [];
  for (const spec of TRACKED) {
    const event = EVENTS.find((row) => row.id === spec.event)!;
    if (!event.in_data) continue;
    const window = spec.event === "darkmoon" ? DARKMOON_UTC : WINTER_UTC;
    const perMarket = markets.map((market) => {
      const [start, end] = window[market.region];
      const series = market.series[spec.id];
      const reading: Record<string, any> = series
        ? measureItem(series.p, series.q, market.timestamps, start, end)
        : { status: "unlisted", eventN: 0, offN: 0 };
      reading.marketKey = market.key;
      reading.marketLabel = market.label;
      reading.region = market.region;
      return reading;
    });
    measured.push(summarize(spec, event, perMarket));
  }
  const hypotheses = TRACKED.filter((spec) => !EVENTS.find((event) => event.id === spec.event)!.in_data).map(hypothesis);
  return {
    events: EVENTS,
    measured,
    hypotheses,
    stock_up: measured.filter((row) => row.recommend),
    data_through: "2026-12-16T05:32:36Z",
    caveat: "Realm-time openings are applied as Pacific for US markets and CET for EU markets. A slot counts as 'during' the event when its 6-hour window overlaps that opening. Margins subtract the 5% auction cut and nothing else.",
  };
}

export function attachNames(report: Record<string, any>, names: Map<number, string>, stacks: Map<number, number>): void {
  for (const bucket of ["measured", "hypotheses", "stock_up"] as const) {
    for (const row of report[bucket]) {
      row.name = names.get(row.item_id) ?? `Item ${row.item_id}`;
      const stack = stacks.get(row.item_id) ?? 1;
      row.stack = stack;
      const lot = row.lot || 0;
      row.storage = lot ? storageLine(row.name, stack, lot) : `${row.name} stacks to ${stack}.`;
    }
  }
  for (const spec of TRACKED) spec.name = names.get(spec.id) ?? `Item ${spec.id}`;
}
