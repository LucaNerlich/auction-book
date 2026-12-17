export const SLOT_SECONDS = 21600;
export const DAILY_UNTIL_TS = Date.UTC(2026, 11, 2, 12, 0, 0) / 1000;
export const DAILY_UNTIL_SLOT = Math.floor(DAILY_UNTIL_TS / SLOT_SECONDS);

const MARKET = /^\s*market = "(.*)",\s*$/;
const INT = /^\s*(v|t|slot|base) = (\d+),?\s*$/;
const DAYS = /^\s*days = "([^"]*)"/;
const ITEM = /^\[(\d+)\]="([^"]*)",?\s*$/;

export interface MarketPack {
  market: string;
  region: string;
  ruleset: string;
  faction: string;
  version: number;
  snapshotTs: number;
  slotSeconds: number;
  base: number;
  slots: number[];
  history: Map<number, [number, number, number][]>;
  snapshot: Map<number, [number, number]>;
  key: string;
  label: string;
}

export function splitMarket(name: string): [string, string, string] {
  const [left, faction] = name.split(" - ");
  const space = left.indexOf(" ");
  return [left.slice(0, space), left.slice(space + 1), faction];
}

export function resolutionOf(slotIndex: number): "day" | "6h" {
  return slotIndex <= DAILY_UNTIL_SLOT ? "day" : "6h";
}

export function parsePack(text: string): MarketPack {
  let version: number | null = null;
  let snapshotTs: number | null = null;
  let slot: number | null = null;
  let base: number | null = null;
  let market: string | null = null;
  let dayOffsets: number[] = [];
  const history = new Map<number, [number, number, number][]>();
  const snapshot = new Map<number, [number, number]>();
  for (const line of text.split(/\r?\n/)) {
    const intMatch = INT.exec(line);
    if (intMatch) {
      const value = Number(intMatch[2]);
      if (intMatch[1] === "v") version = value;
      else if (intMatch[1] === "t") snapshotTs = value;
      else if (intMatch[1] === "slot") slot = value;
      else if (intMatch[1] === "base") base = value;
      continue;
    }
    const marketMatch = MARKET.exec(line);
    if (marketMatch) {
      market = marketMatch[1];
      continue;
    }
    const daysMatch = DAYS.exec(line);
    if (daysMatch) {
      dayOffsets = daysMatch[1].split(/\s+/).filter(Boolean).map((token) => parseInt(token, 36));
      continue;
    }
    const itemMatch = ITEM.exec(line);
    if (!itemMatch || base == null) continue;
    const itemId = Number(itemMatch[1]);
    const parts = itemMatch[2].split(";").filter(Boolean);
    if (!parts.length) continue;
    const now = parts[0].split(",");
    if (now.length >= 2) snapshot.set(itemId, [parseInt(now[0], 36), parseInt(now[1], 36)]);
    const points: [number, number, number][] = [];
    const seen = new Set<number>();
    for (const seg of parts.slice(1)) {
      const fields = seg.split(",");
      if (fields.length !== 3) continue;
      const slotIndex = base + parseInt(fields[0], 36);
      const price = parseInt(fields[1], 36);
      const qty = parseInt(fields[2], 36);
      if (price <= 0 || qty <= 0 || seen.has(slotIndex)) continue;
      seen.add(slotIndex);
      points.push([slotIndex, price, qty]);
    }
    points.sort((a, b) => a[0] - b[0]);
    if (points.length) history.set(itemId, points);
  }
  if (version == null || snapshotTs == null || slot == null || base == null || market == null) {
    throw new Error("Goonberg pack is missing v, market, t, slot or base");
  }
  if (version !== 2) throw new Error(`unsupported Goonberg pack version ${version}`);
  if (slot !== SLOT_SECONDS) throw new Error(`expected a ${SLOT_SECONDS}s slot, got ${slot}`);
  const [region, ruleset, faction] = splitMarket(market);
  const slotSet = new Set<number>(dayOffsets.map((off) => base + off));
  for (const points of history.values()) for (const [slotIndex] of points) slotSet.add(slotIndex);
  const rulesetKey = ruleset.toLowerCase().replace(/ /g, "-");
  return {
    market,
    region,
    ruleset,
    faction,
    version,
    snapshotTs,
    slotSeconds: slot,
    base,
    slots: [...slotSet].sort((a, b) => a - b),
    history,
    snapshot,
    key: `${region.toLowerCase()}-${rulesetKey}-${faction.toLowerCase()}`,
    label: `${region} · ${ruleset} · ${faction === "Neutral" ? "Neutral AH" : faction}`,
  };
}
