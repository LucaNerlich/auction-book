import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import { parquetWriteFile } from "hyparquet-writer";

export function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = clean(item);
    return out;
  }
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  return value;
}

export function writeJson(file: string, payload: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(clean(payload)));
}

type Column = { name: string; data: unknown[]; type: string; nullable?: boolean };

async function writeColumns(file: string, columnData: Column[]): Promise<void> {
  mkdirSync(path.dirname(file), { recursive: true });
  await parquetWriteFile({
    filename: file,
    columnData,
    codec: "ZSTD",
    compressors: { ZSTD: (input: Uint8Array) => zstdCompressSync(input) },
  });
}

export async function writeAuctions(file: string, tables: {
  region: string;
  ruleset: string;
  faction: string;
  itemId: number[];
  slotIndex: number[];
  ts: number[];
  price: number[];
  qty: number[];
  resolution: string[];
}[]): Promise<void> {
  const merged = {
    region: [] as string[],
    ruleset: [] as string[],
    faction: [] as string[],
    itemId: [] as number[],
    slotIndex: [] as number[],
    ts: [] as number[],
    price: [] as number[],
    qty: [] as number[],
    resolution: [] as string[],
  };
  for (const table of tables) {
    for (let i = 0; i < table.itemId.length; i++) {
      merged.region.push(table.region);
      merged.ruleset.push(table.ruleset);
      merged.faction.push(table.faction);
      merged.itemId.push(table.itemId[i]);
      merged.slotIndex.push(table.slotIndex[i]);
      merged.ts.push(table.ts[i]);
      merged.price.push(table.price[i]);
      merged.qty.push(table.qty[i]);
      merged.resolution.push(table.resolution[i]);
    }
  }
  if (!merged.itemId.length) throw new Error("no auction rows to write");
  await writeColumns(file, [
    { name: "region", data: merged.region, type: "STRING" },
    { name: "ruleset", data: merged.ruleset, type: "STRING" },
    { name: "faction", data: merged.faction, type: "STRING" },
    { name: "item_id", data: merged.itemId, type: "INT32" },
    { name: "slot_index", data: merged.slotIndex, type: "INT32" },
    { name: "ts", data: merged.ts.map(BigInt), type: "INT64" },
    { name: "price_copper", data: merged.price.map(BigInt), type: "INT64" },
    { name: "qty", data: merged.qty.map(BigInt), type: "INT64" },
    { name: "resolution", data: merged.resolution, type: "STRING" },
  ]);
}

export async function writeMetrics(file: string, rows: Record<string, any>[]): Promise<void> {
  const col = (name: string) => rows.map((row) => (row[name] == null || (typeof row[name] === "number" && !Number.isFinite(row[name])) ? null : row[name]));
  await writeColumns(file, [
    { name: "market_key", data: col("market_key"), type: "STRING" },
    { name: "region", data: col("region"), type: "STRING" },
    { name: "ruleset", data: col("ruleset"), type: "STRING" },
    { name: "faction", data: col("faction"), type: "STRING" },
    { name: "item_id", data: col("item_id"), type: "INT32" },
    { name: "name", data: col("name"), type: "STRING" },
    { name: "quality", data: col("quality"), type: "INT32", nullable: true },
    { name: "class_name", data: col("class_name"), type: "STRING" },
    { name: "subclass_name", data: col("subclass_name"), type: "STRING" },
    { name: "bonding", data: col("bonding"), type: "INT32" },
    { name: "stack", data: col("stack"), type: "INT32" },
    { name: "vendor_copper", data: col("vendor"), type: "INT32" },
    { name: "n_listed", data: col("n_listed"), type: "INT32" },
    { name: "n_inliers", data: col("n_inliers"), type: "INT32" },
    { name: "listing_freq", data: col("listing_freq"), type: "FLOAT", nullable: true },
    { name: "span_days", data: col("span_days"), type: "FLOAT", nullable: true },
    { name: "median_price", data: col("median_price"), type: "DOUBLE", nullable: true },
    { name: "median_qty", data: col("median_qty"), type: "DOUBLE", nullable: true },
    { name: "volatility", data: col("volatility"), type: "FLOAT", nullable: true },
    { name: "cv", data: col("cv"), type: "FLOAT", nullable: true },
    { name: "return_acf", data: col("return_acf"), type: "FLOAT", nullable: true },
    { name: "half_life_hours", data: col("half_life_hours"), type: "FLOAT", nullable: true },
    { name: "cycle", data: col("cycle"), type: "STRING", nullable: true },
    { name: "cheap_label", data: col("cheap_label"), type: "STRING", nullable: true },
    { name: "expensive_label", data: col("expensive_label"), type: "STRING", nullable: true },
    { name: "net_margin_pct", data: col("net_margin_pct"), type: "FLOAT", nullable: true },
    { name: "net_copper", data: col("net_copper"), type: "DOUBLE", nullable: true },
    { name: "reliability", data: col("reliability"), type: "FLOAT", nullable: true },
    { name: "spearman", data: col("spearman"), type: "FLOAT", nullable: true },
    { name: "lag_corr", data: col("lag_corr"), type: "FLOAT", nullable: true },
    { name: "score", data: col("score"), type: "DOUBLE", nullable: true },
    { name: "eligible", data: col("eligible"), type: "BOOLEAN" },
    { name: "reject", data: col("reject"), type: "STRING" },
  ]);
}
