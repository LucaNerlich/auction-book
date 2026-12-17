import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pythonRound } from "./stats.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ADDON_FILE = path.join(ROOT, "addon", "AuctionBook", "Suggestions.lua");

const NOTE = "Buy and sell numbers are the Goonberg 6-hour book for that house. Profit is after the 5% auction cut and the deposit assumed in the playbook. Creative plays (craft, scarcity, trap, timing, bundle) use the same book. A browse scan reports the cheapest listing, which is not the 15% median the book uses.";

/** Cap creative tips per house so the in-game list stays scannable. */
const CREATIVE_TIPS_PER_HOUSE = 12;

export function plain(text: string | null | undefined): string {
  if (!text) return "";
  return String(text).replace(/\r/g, "").replaceAll(" · ", " - ").replaceAll("–", "-").replaceAll("—", "-");
}

export function luaQuote(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`;
}

function luaInt(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return "nil";
  return String(pythonRound(Number(value)));
}

function cycleTip(play: Record<string, any>) {
  return {
    id: Number(play.item_id),
    kind: "cycle",
    name: plain(play.name),
    buy: Number(play.buy_price),
    sell: Number(play.sell_price),
    buyWhen: plain(play.buy_window),
    sellWhen: plain(play.sell_window),
    lot: Number(play.size),
    confidence: plain(play.confidence),
    profit: play.profit_after_deposit == null ? null : Number(play.profit_after_deposit),
    duration: plain(play.deposit_duration || ""),
    floor: play.do_not_list_below == null ? null : Number(play.do_not_list_below),
    event: "",
    text: plain(play.text),
  };
}

function seasonTip(row: Record<string, any>) {
  return {
    id: Number(row.item_id),
    kind: "season",
    name: plain(row.name || `Item ${row.item_id}`),
    buy: row.buy_price == null ? null : Number(row.buy_price),
    sell: row.sell_price == null ? null : Number(row.sell_price),
    buyWhen: plain(row.buy_when),
    sellWhen: plain(row.sell_when),
    lot: Number(row.lot || 0),
    confidence: plain(row.confidence),
    profit: null,
    duration: "",
    floor: null,
    event: plain(row.event),
    text: plain(row.text),
  };
}

function creativeTip(play: Record<string, any>) {
  return {
    id: Number(play.item_id),
    kind: plain(play.kind || "craft"),
    name: plain(play.name),
    buy: play.buy_price == null ? null : Number(play.buy_price),
    sell: play.sell_price == null ? null : Number(play.sell_price),
    buyWhen: plain(play.buy_window || play.title || ""),
    sellWhen: plain(play.sell_window || ""),
    lot: play.lot == null ? 0 : Number(play.lot),
    confidence: plain(play.confidence),
    profit: play.profit == null ? null : Number(play.profit),
    duration: plain(play.kind === "craft" ? "8h" : play.timing || ""),
    floor: null,
    event: plain(play.title || play.kind || ""),
    text: plain(play.text || play.action),
  };
}

export function collectTips(
  playbook: Record<string, any>,
  seasonal: Record<string, any>,
  moneyPlays?: Record<string, any> | null,
): Record<string, { label: string; tips: any[] }> {
  const grouped: Record<string, { label: string; tips: any[] }> = {};
  const add = (key: string, label: string, tip: any) => {
    const bucket = grouped[key] ?? { label: plain(label) || key, tips: [] };
    if (label) bucket.label = plain(label);
    bucket.tips.push(tip);
    grouped[key] = bucket;
  };
  for (const play of [...(playbook.plays || []), ...(playbook.also_actionable || [])]) {
    if (!play.actionable) continue;
    if (play.buy_price == null || play.sell_price == null || !play.market_key) continue;
    add(play.market_key, play.market_label || play.market_key, cycleTip(play));
  }
  for (const row of seasonal.stock_up || []) {
    if (!row.recommend || !row.market_key) continue;
    add(row.market_key, row.market_label || row.market_key, seasonTip(row));
  }
  const creativeByHouse = new Map<string, any[]>();
  for (const play of moneyPlays?.plays || []) {
    if (!play.market_key || !play.item_id) continue;
    // Include traps (actionable false) so the addon warns in-game.
    const list = creativeByHouse.get(play.market_key) || [];
    list.push(play);
    creativeByHouse.set(play.market_key, list);
  }
  for (const [key, list] of creativeByHouse) {
    const label = list[0]?.market_label || key;
    const capped = list
      .slice()
      .sort((a, b) => Number(b.actionable) - Number(a.actionable) || (b.score || 0) - (a.score || 0))
      .slice(0, CREATIVE_TIPS_PER_HOUSE);
    for (const play of capped) add(key, label, creativeTip(play));
  }
  return grouped;
}

function tipLua(tip: Record<string, any>, indent: string): string {
  const fields = [
    `id = ${tip.id}`,
    `kind = ${luaQuote(tip.kind)}`,
    `name = ${luaQuote(tip.name)}`,
    `buy = ${luaInt(tip.buy)}`,
    `sell = ${luaInt(tip.sell)}`,
    `buyWhen = ${luaQuote(tip.buyWhen)}`,
    `sellWhen = ${luaQuote(tip.sellWhen)}`,
    `lot = ${luaInt(tip.lot)}`,
    `confidence = ${luaQuote(tip.confidence)}`,
    `profit = ${luaInt(tip.profit)}`,
    `duration = ${luaQuote(tip.duration)}`,
    `floor = ${luaInt(tip.floor)}`,
    `event = ${luaQuote(tip.event)}`,
    `text = ${luaQuote(tip.text)}`,
  ];
  return `{\n${indent}  ${fields.join(`,\n${indent}  `)},\n${indent}}`;
}

export function renderSuggestions(
  playbook: Record<string, any>,
  seasonal: Record<string, any>,
  generated: string,
  moneyPlays?: Record<string, any> | null,
): string {
  const grouped = collectTips(playbook, seasonal, moneyPlays);
  const lines = [
    "-- Generated by analysis/suggestions.ts. Do not edit by hand.",
    `-- Snapshot label: ${plain(generated)}`,
    "AuctionBookTips = {",
    `  generated = ${luaQuote(plain(generated))},`,
    `  note = ${luaQuote(NOTE)},`,
    "  houses = {",
  ];
  for (const key of Object.keys(grouped).sort()) {
    const house = grouped[key];
    lines.push(`    [${luaQuote(key)}] = {`);
    lines.push(`      label = ${luaQuote(house.label)},`);
    for (const tip of house.tips) lines.push(`      ${tipLua(tip, "      ")},`);
    lines.push("    },");
  }
  lines.push("  },");
  lines.push("}");
  lines.push("");
  return lines.join("\n");
}

export function writeSuggestions(
  playbook: Record<string, any>,
  seasonal: Record<string, any>,
  generated: string,
  dest = ADDON_FILE,
  moneyPlays?: Record<string, any> | null,
): string {
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, renderSuggestions(playbook, seasonal, generated, moneyPlays));
  return dest;
}

export function exportFromPublic(folder = path.join(ROOT, "dashboard", "public", "data"), dest?: string): string {
  const playbook = JSON.parse(readFileSync(path.join(folder, "playbook.json"), "utf8"));
  const seasonal = JSON.parse(readFileSync(path.join(folder, "seasonal.json"), "utf8"));
  const meta = JSON.parse(readFileSync(path.join(folder, "meta.json"), "utf8"));
  let moneyPlays = null;
  try {
    moneyPlays = JSON.parse(readFileSync(path.join(folder, "plays.json"), "utf8"));
  } catch {
    moneyPlays = null;
  }
  return writeSuggestions(playbook, seasonal, meta.coverage?.snapshot_label || "", dest, moneyPlays);
}
