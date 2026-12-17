import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RELEASE_URL = "https://api.github.com/repos/gusnino123/goonberg/releases/tags/data";
const PACK_NAME = /^GoonbergData-(\d{4})\.(\d{2})\.(\d{2})\.zip$/;
export const WAGO_BUILD = "1.60.1.71427";
/** Default house for `npm run update` (EU · Normal · Alliance / PvE). */
export const DEFAULT_UPDATE_MARKETS = ["eu-normal-alliance"] as const;
const ITEM_TABLES = ["ItemSparse", "Item", "ItemSubClass"];
const UA = "wow-forever-auction-book";
const STAMP = path.join(ROOT, "data", "processed", "goonberg_source.txt");
const RAW = path.join(ROOT, "data", "raw");
const DBC = path.join(ROOT, "data", "reference", "source");

function splitMarkets(value: string): string[] {
  return value.split(",").map((part) => part.trim()).filter(Boolean);
}

/** Resolve which houses to score. Default: EU Normal Alliance. Override with `--all`, `--markets a,b`, or `MARKETS`. */
export function resolveUpdateMarkets(argv: string[], env: NodeJS.ProcessEnv = process.env): string[] | "all" {
  if (argv.includes("--all") || env.MARKETS === "all") return "all";
  const flag = argv.indexOf("--markets");
  if (flag >= 0) {
    const value = argv[flag + 1];
    if (!value || value.startsWith("--")) throw new Error("--markets needs a comma-separated list of house keys (or use --all)");
    const keys = splitMarkets(value);
    if (!keys.length) throw new Error("--markets needs a comma-separated list of house keys (or use --all)");
    return keys;
  }
  if (env.MARKETS) {
    const keys = splitMarkets(env.MARKETS);
    if (!keys.length) throw new Error("MARKETS is empty; set house keys or MARKETS=all");
    return keys;
  }
  return [...DEFAULT_UPDATE_MARKETS];
}

export function pickPack(assets: { name?: string; browser_download_url?: string }[]): { name: string; browser_download_url?: string } {
  let best: { key: [number, number, number]; asset: { name: string; browser_download_url?: string } } | null = null;
  for (const asset of assets) {
    const match = PACK_NAME.exec(asset.name || "");
    if (!match) continue;
    const key: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const named = { name: asset.name || "", browser_download_url: asset.browser_download_url };
    if (!best || key[0] > best.key[0] || (key[0] === best.key[0] && (key[1] > best.key[1] || (key[1] === best.key[1] && key[2] > best.key[2])))) {
      best = { key, asset: named };
    }
  }
  if (!best) throw new Error("the data release has no GoonbergData-YYYY.MM.DD.zip");
  return best.asset;
}

export function readStamp(file = STAMP): string {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

async function fetchJson(url: string): Promise<any> {
  const response = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": UA } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

async function download(url: string, dest: string): Promise<void> {
  mkdirSync(path.dirname(dest), { recursive: true });
  const response = await fetch(url, { headers: { "User-Agent": UA } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  writeFileSync(dest, Buffer.from(await response.arrayBuffer()));
}

function unpack(zipPath: string, dest: string): void {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  execFileSync("unzip", ["-q", "-o", zipPath, "-d", dest], { stdio: "inherit" });
}

async function ensureItemTables(source: string, buildId: string, refresh: boolean): Promise<void> {
  mkdirSync(source, { recursive: true });
  for (const table of ITEM_TABLES) {
    const dest = path.join(source, `${table}.csv`);
    if (!refresh && existsSync(dest)) continue;
    await download(`https://wago.tools/db2/${table}/csv?build=${buildId}`, dest);
  }
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const force = argv.includes("--force");
  const downloadOnly = argv.includes("--download-only");
  const markets = resolveUpdateMarkets(argv);
  const asset = pickPack((await fetchJson(RELEASE_URL)).assets || []);
  const name = asset.name;
  // Refresh Forever item tables when missing, or always on --download-only.
  await ensureItemTables(DBC, process.env.WAGO_BUILD || WAGO_BUILD, downloadOnly);
  if (!force && !downloadOnly && readStamp() === name) {
    console.log(`already on ${name}`);
    return 0;
  }
  const zipPath = path.join(RAW, name);
  console.log(`downloading ${name}`);
  if (!asset.browser_download_url) throw new Error(`${name} has no download url`);
  await download(asset.browser_download_url, zipPath);
  unpack(zipPath, path.join(RAW, "unpacked"));
  if (downloadOnly) {
    console.log(`downloaded ${name}`);
    return 0;
  }
  const scope = markets === "all" ? "all houses" : markets.join(", ");
  console.log(`rebuilding from ${name} (${scope})`);
  const { build } = await import("./build.ts");
  await build(path.join(RAW, "unpacked"), DBC, path.join(ROOT, "data", "processed"), path.join(ROOT, "dashboard", "public", "data"), { markets });
  mkdirSync(path.dirname(STAMP), { recursive: true });
  writeFileSync(STAMP, `${name}\n`);
  console.log(`updated to ${name}`);
  return 0;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invoked) {
  main().then((code) => process.exit(code)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
