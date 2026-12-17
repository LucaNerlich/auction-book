export function money(copper) {
  if (copper == null || Number.isNaN(Number(copper))) return "n/a";
  const sign = copper < 0 ? "-" : "";
  let n = Math.round(Math.abs(copper));
  const gold = Math.floor(n / 10000);
  n %= 10000;
  const silver = Math.floor(n / 100);
  const copperLeft = n % 100;
  const parts = [];
  if (gold) parts.push(`${gold}g`);
  if (silver || gold) parts.push(`${silver}s`);
  parts.push(`${copperLeft}c`);
  return sign + parts.join(" ");
}

export function pct(value) {
  if (value == null || Number.isNaN(Number(value))) return "n/a";
  return `${(value * 100).toFixed(1)}%`;
}

export function stamp(unix) {
  if (!unix) return "";
  return new Date(unix * 1000).toISOString().slice(5, 16).replace("T", " ");
}

export function confidenceVariant(level) {
  if (level === "medium") return "positive";
  if (level === "low") return "notice";
  if (level === "hypothesis") return "informative";
  return "neutral";
}

export function raidSignalVariant(signal) {
  if (signal === "thin_vs_demand") return "notice";
  if (signal === "cycle_ok") return "positive";
  return "informative";
}
