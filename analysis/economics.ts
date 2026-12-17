import { pythonRound } from "./stats.ts";

export const AH_CUT = 0.05;
export const DEPOSIT_RATES: Record<string, number> = { "2h": 0.05, "8h": 0.2, "24h": 0.6 };
export const DEPOSIT_SOURCE =
  "Community report for WoW Forever: 5%, 20% and 60% of vendor sell " +
  "for a 2-hour, 8-hour and 24-hour auction, with a 1-copper minimum " +
  "per stack. Not confirmed in a Blizzard note, and not in this price file.";

export function receive(sellCopper: number): number {
  return sellCopper * (1 - AH_CUT);
}

export function netAfterCut(sellCopper: number, buyCopper: number): number {
  return receive(sellCopper) - buyCopper;
}

export function netMargin(sellCopper: number, buyCopper: number): number | null {
  if (buyCopper <= 0 || sellCopper <= 0) return null;
  return netAfterCut(sellCopper, buyCopper) / buyCopper;
}

export function depositCopper(vendorEach: number | null, stack: number, units: number, duration: string): number | null {
  if (units <= 0) return 0;
  if (vendorEach == null || vendorEach < 0) return null;
  const rate = DEPOSIT_RATES[duration];
  const size = Math.max(1, stack || 1);
  const full = Math.floor(units / size);
  const rem = units % size;
  let cost = 0;
  if (full) cost += full * Math.max(1, Math.floor(vendorEach * size * rate));
  if (rem) cost += Math.max(1, Math.floor(vendorEach * rem * rate));
  return cost;
}

export function minListPrice(buyCopper: number, depositEach: number): number {
  const buy = buyCopper < 0 ? 0 : buyCopper;
  const deposit = depositEach < 0 ? 0 : depositEach;
  return Math.ceil((buy + deposit) / (1 - AH_CUT) - 1e-9);
}

export function fmtMoney(copper: number | null | undefined): string {
  if (copper == null || !Number.isFinite(copper)) return "n/a";
  const sign = copper < 0 ? "-" : "";
  let cents = pythonRound(Math.abs(copper));
  const gold = Math.floor(cents / 10000);
  cents %= 10000;
  const silver = Math.floor(cents / 100);
  cents %= 100;
  const parts: string[] = [];
  if (gold) parts.push(`${gold}g`);
  if (silver || gold) parts.push(`${silver}s`);
  parts.push(`${cents}c`);
  return sign + parts.join(" ");
}
