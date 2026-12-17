import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatLocal, TZ_NAME } from "./clock.ts";

export interface ScanListing {
  min: number;
  qty: number;
}

export interface AddonScan {
  house: string;
  t: number;
  n: number;
  partial: boolean;
  label: string;
  weekday: string;
  hour: number;
  prices: Record<string, ScanListing>;
  source: string;
}

const FOREVER_ROOTS = [
  "/Applications/World of Warcraft/_forever_",
  join(homedir(), "Applications/World of Warcraft/_forever_"),
];

export function findAuctionBookSavedVariables(root?: string): string | null {
  const roots = root ? [root] : FOREVER_ROOTS;
  let best: { path: string; mtime: number } | null = null;
  for (const base of roots) {
    const accounts = join(base, "WTF", "Account");
    let names: string[];
    try {
      names = readdirSync(accounts);
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(accounts, name, "SavedVariables", "AuctionBook.lua");
      try {
        const mtime = statSync(path).mtimeMs;
        if (!best || mtime > best.mtime) best = { path, mtime };
      } catch {
        /* missing */
      }
    }
  }
  return best?.path ?? null;
}

function regionOf(house: string): "US" | "EU" {
  return house.startsWith("us-") ? "US" : "EU";
}

/** Parse AuctionBook account SavedVariables into a dashboard-ready scan. */
export function parseAuctionBookSavedVariables(text: string, source = "AuctionBook.lua"): AddonScan {
  const house = /\[?\s*"?house"?\s*\]?\s*=\s*"([^"]+)"/.exec(text)?.[1];
  const tRaw = /\[?\s*"?t"?\s*\]?\s*=\s*(\d+)/.exec(text)?.[1];
  const nRaw = /\[?\s*"?n"?\s*\]?\s*=\s*(\d+)/.exec(text)?.[1];
  const partial = /\[?\s*"?partial"?\s*\]?\s*=\s*(true|false)/.exec(text)?.[1] === "true";
  const blob = /\[?\s*"?blob"?\s*\]?\s*=\s*"([^"]*)"/.exec(text)?.[1];
  if (!house || !tRaw || blob == null) {
    throw new Error("AuctionBook SavedVariables is missing scan.house, scan.t, or scan.blob");
  }
  const t = Number(tRaw);
  const prices: Record<string, ScanListing> = {};
  for (const part of blob.split(";")) {
    if (!part) continue;
    const [id, min, qty] = part.split(",");
    if (!id || min == null) continue;
    prices[id] = { min: Number(min), qty: Number(qty || 0) };
  }
  const n = nRaw != null ? Number(nRaw) : Object.keys(prices).length;
  const zone = TZ_NAME[regionOf(house)];
  const local = formatLocal(t, zone);
  return {
    house,
    t,
    n,
    partial,
    label: local.label,
    weekday: local.weekday,
    hour: local.hour,
    prices,
    source,
  };
}

export function readAddonScan(path: string): AddonScan {
  return parseAuctionBookSavedVariables(readFileSync(path, "utf8"), path);
}

export function writeScanJson(scan: AddonScan, outPath: string): void {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(scan)}\n`);
}

export function clockInWindow(cycle: string, windowLabel: string | null | undefined, weekday: string, hour: number): boolean {
  if (!windowLabel) return false;
  if (cycle === "weekly") return windowLabel === weekday;
  if (!windowLabel.includes(":")) return false;
  const start = Number(windowLabel.split(":")[0]);
  return ((hour - start) % 24 + 24) % 24 < 6;
}

export type ScanVerdict = "buy" | "wait" | "at_sell" | "between" | "missing";

export function scanAdvice(opts: {
  min: number | null | undefined;
  qty: number | null | undefined;
  buy: number;
  sell: number;
  cycle: string;
  buyWindow: string;
  sellWindow: string;
  weekday: string;
  hour: number;
  when: string;
  money: (copper: number) => string;
}): { verdict: ScanVerdict; text: string } {
  const { buy, sell, cycle, buyWindow, sellWindow, weekday, hour, when, money } = opts;
  const cheap = clockInWindow(cycle, buyWindow, weekday, hour);
  const expensive = clockInWindow(cycle, sellWindow, weekday, hour);
  const clock = cheap
    ? "The browse clock is inside the cheap window."
    : expensive
      ? "The browse clock is inside the sell window."
      : "The browse clock is between the two windows.";
  const min = opts.min ?? 0;
  const qty = opts.qty ?? 0;
  if (min <= 0 || qty <= 0) {
    return {
      verdict: "missing",
      text: `Your browse (${when}) does not have this item listed. ${clock} Wait for the buy window rather than chasing a missing price. Cheapest listing is not the book's 15% median.`,
    };
  }
  if (min <= buy * 1.02 && cheap) {
    return {
      verdict: "buy",
      text: `Your browse (${when}) is ${money(min)}, at or under ${money(buy)}, and ${clock[0].toLowerCase()}${clock.slice(1)} That is a buy candidate. Cheapest listing is not the book's 15% median.`,
    };
  }
  if (min <= buy * 1.02) {
    return {
      verdict: "wait",
      text: `Your browse (${when}) is ${money(min)}, at or under the buy, but ${clock[0].toLowerCase()}${clock.slice(1)} Wait for ${buyWindow}. Cheapest listing is not the book's 15% median.`,
    };
  }
  if (min >= sell * 0.98) {
    return {
      verdict: "at_sell",
      text: `Your browse (${when}) is ${money(min)}, already at the sell. Do not buy it here. ${clock} Cheapest listing is not the book's 15% median.`,
    };
  }
  return {
    verdict: "between",
    text: `Your browse (${when}) is ${money(min)}, between the buy and the sell. ${clock} No trade at that print. Cheapest listing is not the book's 15% median.`,
  };
}

const DEFAULT_OUT = join("dashboard", "public", "data", "scan.json");

function main(argv: string[]): void {
  const outFlag = argv.indexOf("--out");
  const outPath = outFlag >= 0 ? argv[outFlag + 1] : DEFAULT_OUT;
  const pathFlag = argv.indexOf("--path");
  const path = pathFlag >= 0 ? argv[pathFlag + 1] : findAuctionBookSavedVariables();
  if (!path) {
    console.error("No AuctionBook.lua SavedVariables found under World of Warcraft/_forever_/WTF/Account.");
    process.exit(1);
  }
  const scan = readAddonScan(path);
  writeScanJson(scan, outPath);
  console.log(`wrote ${outPath} · ${scan.house} · ${scan.n} listings · ${scan.label}${scan.partial ? " · partial" : ""}`);
  console.log(`source ${path}`);
}

const invoked = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invoked) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
