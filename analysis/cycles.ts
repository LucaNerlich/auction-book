import { netAfterCut, netMargin } from "./economics.ts";
import { linreg, linspace, mean, median, percentile, pythonRound, spearman, stdev } from "./stats.ts";

export const MIN_INLIERS = 36;
export const MIN_LISTING_FREQ = 0.7;
export const MIN_MEDIAN_QTY = 20;
const MIN_NET_MARGIN = 0.05;
const MIN_NET_COPPER = 50;
const MIN_LAG_CORR = 0.2;
const MIN_SPEARMAN = 0.5;
const MIN_PHASE_N = 6;
const MIN_HALF_N = 2;
const MIN_SPAN_DAYS = 12;
const OUTLIER_RATIO = 8;
const DEPTH_FRACTION = 0.15;
const HALF_LIFT = 1.02;

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export interface CycleReading {
  ok: boolean;
  reason: string;
  lowPhase: number | null;
  highPhase: number | null;
  lowLabel: string | null;
  highLabel: string | null;
  typicalLow: number;
  typicalHigh: number;
  netMarginPct: number;
  netCopper: number;
  spearman: number;
  lagCorr: number;
  reliability: number;
  cyclesPerWeek: number;
  profile: (number | null)[];
}

export interface SeriesResult {
  nSlots: number;
  nListed: number;
  nInliers: number;
  listingFreq: number;
  spanDays: number;
  medianPrice: number;
  medianQty: number;
  volatility: number;
  cv: number;
  halfLifeHours: number;
  returnAcf: number;
  cycle: "daily" | "weekly" | null;
  typicalLow: number;
  typicalHigh: number;
  grossSpread: number;
  netMarginPct: number;
  netCopper: number;
  reliability: number;
  spearman: number;
  lagCorr: number;
  cheapLabel: string | null;
  expensiveLabel: string | null;
  depth: number;
  goldPerWeek: number;
  score: number;
  eligible: boolean;
  reject: string;
  buyNow: number;
  sellNow: number;
  recentPrice: number;
  recentQty: number;
  profileWeek: (number | null)[];
  profileDay: (number | null)[];
  removalP25: number;
  removalMedian: number;
  cheapQty: number;
  cycleHours: number | null;
}

function fillSmallGaps(series: number[], maxGap: number): number[] | null {
  const values = series.slice();
  const missing = values.map((value) => !Number.isFinite(value));
  if (missing.filter(Boolean).length / values.length > 0.25) return null;
  let i = 0;
  while (i < values.length) {
    if (!missing[i]) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < values.length && missing[j]) j += 1;
    const gap = j - i;
    if (gap > maxGap) return null;
    if (i > 0 && j < values.length) {
      const ramp = linspace(values[i - 1], values[j], gap + 2);
      for (let k = 0; k < gap; k++) values[i + k] = ramp[k + 1];
    }
    i = j;
  }
  const finiteIdx = values.map((value, index) => (Number.isFinite(value) ? index : -1)).filter((index) => index >= 0);
  if (finiteIdx.length < 16) return null;
  return values.slice(finiteIdx[0], finiteIdx[finiteIdx.length - 1] + 1);
}

function lagCorr(series: number[], lag: number): number {
  const filled = fillSmallGaps(series, 4);
  if (!filled || lag >= filled.length - 8) return NaN;
  const left = filled.slice(0, -lag);
  const right = filled.slice(lag);
  const ml = mean(left);
  const mr = mean(right);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < left.length; i++) {
    const a = left[i] - ml;
    const b = right[i] - mr;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? NaN : num / den;
}

function phaseMedian(values: number[], phases: number[], phase: number, mask: boolean[]): [number, number] {
  const chosen: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (mask[i] && phases[i] === phase && Number.isFinite(values[i])) chosen.push(values[i]);
  }
  if (!chosen.length) return [NaN, 0];
  return [median(chosen), chosen.length];
}

function phaseValues(values: number[], phases: number[], phase: number, mask: boolean[]): number[] {
  const chosen: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (mask[i] && phases[i] === phase && Number.isFinite(values[i])) chosen.push(values[i]);
  }
  return chosen;
}

function emptyCycle(labels: string[], reason: string): CycleReading {
  return {
    ok: false,
    reason,
    lowPhase: null,
    highPhase: null,
    lowLabel: null,
    highLabel: null,
    typicalLow: NaN,
    typicalHigh: NaN,
    netMarginPct: NaN,
    netCopper: NaN,
    spearman: NaN,
    lagCorr: NaN,
    reliability: 0,
    cyclesPerWeek: 0,
    profile: labels.map(() => null),
  };
}

function assessCycle(
  adjusted: number[],
  residual: number[],
  phases: number[],
  labels: string[],
  half: boolean[],
  inliers: boolean[],
  periodSlots: number,
  cyclesPerWeek: number,
): CycleReading {
  const full = inliers.map((flag, i) => flag && Number.isFinite(adjusted[i]));
  const medians: number[] = [];
  const counts: number[] = [];
  for (let phase = 0; phase < labels.length; phase++) {
    const [med, count] = phaseMedian(adjusted, phases, phase, full);
    medians.push(med);
    counts.push(count);
  }
  const finite = medians.filter((value) => Number.isFinite(value));
  if (finite.length < 2) return emptyCycle(labels, "no_cycle");
  let low = 0;
  let high = 0;
  for (let i = 1; i < medians.length; i++) {
    if (Number.isFinite(medians[i]) && (!Number.isFinite(medians[low]) || medians[i] < medians[low])) low = i;
    if (Number.isFinite(medians[i]) && (!Number.isFinite(medians[high]) || medians[i] > medians[high])) high = i;
  }
  if (low === high || !(medians[high] > medians[low])) return emptyCycle(labels, "no_cycle");
  const lowPrice = medians[low];
  const highPrice = medians[high];
  const margin = netMargin(highPrice, lowPrice);
  const netCopper = netAfterCut(highPrice, lowPrice);
  const first = full.map((flag, i) => flag && !half[i]);
  const second = full.map((flag, i) => flag && half[i]);
  let halfOk = true;
  for (const part of [first, second]) {
    const [lo, nlo] = phaseMedian(adjusted, phases, low, part);
    const [hi, nhi] = phaseMedian(adjusted, phases, high, part);
    if (nlo < MIN_HALF_N || nhi < MIN_HALF_N || !(hi > lo * HALF_LIFT)) {
      halfOk = false;
      break;
    }
  }
  const left = labels.map((_, phase) => phaseMedian(adjusted, phases, phase, first)[0]);
  const right = labels.map((_, phase) => phaseMedian(adjusted, phases, phase, second)[0]);
  const rho = spearman(left, right);
  const lag = lagCorr(residual, periodSlots);
  let reliability = 0;
  if (Number.isFinite(rho) && Number.isFinite(lag)) reliability = Math.max(0, rho) * Math.max(0, lag);
  let reason = "ok";
  if (counts[low] < MIN_PHASE_N || counts[high] < MIN_PHASE_N) reason = "samples";
  else if (!halfOk) reason = "unstable";
  else if (!Number.isFinite(rho) || rho < MIN_SPEARMAN) reason = "unstable";
  else if (!Number.isFinite(lag) || lag < MIN_LAG_CORR) reason = "unstable";
  else if (margin == null || margin < MIN_NET_MARGIN || netCopper < MIN_NET_COPPER) reason = "margin";
  return {
    ok: reason === "ok",
    reason,
    lowPhase: low,
    highPhase: high,
    lowLabel: labels[low],
    highLabel: labels[high],
    typicalLow: lowPrice,
    typicalHigh: highPrice,
    netMarginPct: margin ?? NaN,
    netCopper,
    spearman: rho,
    lagCorr: lag,
    reliability,
    cyclesPerWeek,
    profile: medians.map((value) => (Number.isFinite(value) ? pythonRound(value, 1) : null)),
  };
}

function logTrend(price: number[], inliers: boolean[]): { slope: number; intercept: number; idx: number[] } | null {
  const idx: number[] = [];
  for (let i = 0; i < inliers.length; i++) if (inliers[i]) idx.push(i);
  if (idx.length < 8) return null;
  const [slope, intercept] = linreg(idx.map(Number), idx.map((i) => Math.log(price[i])));
  return { slope, intercept, idx };
}

function removal(qty: number[], slotIndex: number[], inliers: boolean[]): { p25: number; median: number } {
  const positive: number[] = [];
  for (let i = 0; i < qty.length - 1; i++) {
    if (slotIndex[i + 1] !== slotIndex[i] + 1) continue;
    if (!(inliers[i] && inliers[i + 1])) continue;
    const drop = qty[i] - qty[i + 1];
    if (drop > 0) positive.push(drop);
  }
  if (positive.length >= 4) return { p25: percentile(positive, 25), median: median(positive) };
  if (positive.length) return { p25: Math.min(...positive), median: median(positive) };
  return { p25: 0, median: 0 };
}

function pick(day: CycleReading, week: CycleReading): CycleReading | null {
  const ok = [day, week].filter((cycle) => cycle.ok);
  if (!ok.length) {
    const scored = [day, week].filter((cycle) => Number.isFinite(cycle.typicalLow));
    if (!scored.length) return null;
    return scored.reduce((best, cycle) => ((Number.isFinite(cycle.netCopper) ? cycle.netCopper : -1) > (Number.isFinite(best.netCopper) ? best.netCopper : -1) ? cycle : best));
  }
  return ok.reduce((best, cycle) => {
    const score = cycle.netCopper * cycle.cyclesPerWeek * Math.max(cycle.reliability, 1e-6);
    const bestScore = best.netCopper * best.cyclesPerWeek * Math.max(best.reliability, 1e-6);
    return score > bestScore ? cycle : best;
  });
}

function nearestFailure(day: CycleReading, week: CycleReading): string {
  const order: Record<string, number> = { samples: 0, unstable: 1, margin: 2, no_cycle: 3 };
  const best = [day, week].reduce((left, right) => ((order[left.reason] ?? 9) <= (order[right.reason] ?? 9) ? left : right));
  if (best.reason === "margin") return "margin";
  if (best.reason === "samples" || best.reason === "unstable") return "unstable";
  return "no_cycle";
}

export function analyzeSeries(
  price: number[],
  qty: number[],
  slotIndex: number[],
  timestamps: number[],
  weekday: number[],
  hour: number[],
  bonding: number,
  classId: number,
): SeriesResult {
  const nSlots = price.length;
  const listed = price.map((value, i) => Number.isFinite(value) && value > 0 && Number.isFinite(qty[i]) && qty[i] > 0);
  const nListed = listed.filter(Boolean).length;
  const listingFreq = nSlots ? nListed / nSlots : 0;
  const result: SeriesResult = {
    nSlots,
    nListed,
    nInliers: 0,
    listingFreq,
    spanDays: 0,
    medianPrice: NaN,
    medianQty: NaN,
    volatility: NaN,
    cv: NaN,
    halfLifeHours: NaN,
    returnAcf: NaN,
    cycle: null,
    typicalLow: NaN,
    typicalHigh: NaN,
    grossSpread: NaN,
    netMarginPct: NaN,
    netCopper: NaN,
    reliability: 0,
    spearman: NaN,
    lagCorr: NaN,
    cheapLabel: null,
    expensiveLabel: null,
    depth: 0,
    goldPerWeek: 0,
    score: 0,
    eligible: false,
    reject: "sparse",
    buyNow: NaN,
    sellNow: NaN,
    recentPrice: NaN,
    recentQty: NaN,
    profileWeek: Array(7).fill(null),
    profileDay: Array(4).fill(null),
    removalP25: 0,
    removalMedian: 0,
    cheapQty: NaN,
    cycleHours: null,
  };
  if (classId === 12 || bonding === 4) {
    result.reject = "quest";
    return result;
  }
  if (bonding === 1) {
    result.reject = "bop";
    return result;
  }
  if (bonding < 0) {
    result.reject = "unknown";
    return result;
  }
  if (nListed < 8) return result;
  const deep = listed.map((flag, i) => flag && qty[i] >= 5);
  const pool = deep.filter(Boolean).length >= 8 ? deep : listed;
  const refPrices = price.filter((_, i) => pool[i]);
  const ref = median(refPrices);
  if (!(ref > 0)) return result;
  let inliers = listed.map((flag, i) => flag && price[i] <= ref * OUTLIER_RATIO && price[i] >= ref / OUTLIER_RATIO);
  if (inliers.filter(Boolean).length < 8) inliers = listed.slice();
  const inlierPrices = price.filter((_, i) => inliers[i]);
  const inlierQty = qty.filter((_, i) => inliers[i]);
  const inlierSlots = slotIndex.filter((_, i) => inliers[i]);
  result.nInliers = inlierPrices.length;
  result.medianPrice = median(inlierPrices);
  result.medianQty = median(inlierQty);
  result.cv = result.medianPrice ? stdev(inlierPrices) / result.medianPrice : NaN;
  result.spanDays = result.nInliers ? ((inlierSlots[inlierSlots.length - 1] - inlierSlots[0]) * 6) / 24 : 0;
  const returns: number[] = [];
  let prev = -1;
  for (let i = 0; i < nSlots; i++) {
    if (!inliers[i]) continue;
    if (prev >= 0 && slotIndex[i] === slotIndex[prev] + 1) returns.push(Math.log(price[i]) - Math.log(price[prev]));
    prev = i;
  }
  if (returns.length >= 8) {
    result.volatility = stdev(returns);
    if (returns.length >= 12) {
      const a = returns.slice(0, -1);
      const b = returns.slice(1);
      const ma = mean(a);
      const mb = mean(b);
      let num = 0;
      let dx = 0;
      let dy = 0;
      for (let i = 0; i < a.length; i++) {
        const da = a[i] - ma;
        const db = b[i] - mb;
        num += da * db;
        dx += da * da;
        dy += db * db;
      }
      const den = Math.sqrt(dx * dy);
      result.returnAcf = den ? num / den : NaN;
    }
  }
  const drops = removal(qty, slotIndex, inliers);
  result.removalP25 = drops.p25;
  result.removalMedian = drops.median;
  const trend = logTrend(price, inliers);
  if (!trend) return result;
  const residual = price.map(() => NaN);
  const adjusted = price.map(() => NaN);
  const logs = price.map((value, i) => (inliers[i] ? Math.log(value) : NaN));
  const center = median(logs.filter((value) => Number.isFinite(value)));
  for (const i of trend.idx) {
    residual[i] = logs[i] - (trend.slope * i + trend.intercept);
    adjusted[i] = Math.exp(residual[i] + center);
  }
  const idx = trend.idx;
  if (idx.length >= 12) {
    const pairs: [number, number][] = [];
    for (let k = 0; k < idx.length - 1; k++) {
      const i = idx[k];
      const j = idx[k + 1];
      if (slotIndex[j] === slotIndex[i] + 1) pairs.push([residual[i], residual[j]]);
    }
    if (pairs.length >= 12) {
      let varA = 0;
      let cov = 0;
      for (const [a, b] of pairs) {
        varA += a * a;
        cov += a * b;
      }
      const phi = varA ? cov / varA : NaN;
      if (Number.isFinite(phi) && phi > 0 && phi < 1) result.halfLifeHours = (-Math.log(2) / Math.log(phi)) * 6;
    }
  }
  const dayPhase = hour.map((value) => Math.floor(value / 6));
  const dailyLabels: string[] = [];
  for (let phase = 0; phase < 4; phase++) {
    const members = hour.filter((_, i) => dayPhase[i] === phase);
    const start = members.length ? members[0] : phase * 6;
    const end = (start + 6) % 24;
    dailyLabels.push(`${String(start).padStart(2, "0")}:00–${String(end).padStart(2, "0")}:00`);
  }
  const mid = timestamps[Math.floor(timestamps.length / 2)];
  const half = timestamps.map((ts) => ts >= mid);
  const day = assessCycle(adjusted, residual, dayPhase, dailyLabels, half, inliers, 4, 7);
  const week = assessCycle(adjusted, residual, weekday, WEEKDAYS, half, inliers, 28, 1);
  result.profileDay = day.profile;
  result.profileWeek = week.profile;
  const chosen = pick(day, week);
  if (chosen && chosen.typicalLow > 0) {
    result.cycle = chosen === day ? "daily" : "weekly";
    result.cycleHours = chosen === day ? 24 : 168;
    result.typicalLow = chosen.typicalLow;
    result.typicalHigh = chosen.typicalHigh;
    result.grossSpread = chosen.typicalLow ? chosen.typicalHigh / chosen.typicalLow - 1 : NaN;
    result.netMarginPct = chosen.netMarginPct;
    result.netCopper = chosen.netCopper;
    result.reliability = chosen.reliability;
    result.spearman = chosen.spearman;
    result.lagCorr = chosen.lagCorr;
    result.cheapLabel = chosen.lowLabel;
    result.expensiveLabel = chosen.highLabel;
    const phase = chosen.lowPhase ?? -1;
    const cheapQty = qty.filter((_, i) => inliers[i] && (result.cycle === "daily" ? dayPhase[i] === phase : weekday[i] === phase));
    if (cheapQty.length) result.cheapQty = median(cheapQty);
  }
  const recentCut = Math.max(...timestamps) - 48 * 3600;
  const recentPrices = price.filter((_, i) => inliers[i] && timestamps[i] >= recentCut);
  const recentQty = qty.filter((_, i) => inliers[i] && timestamps[i] >= recentCut);
  if (recentPrices.length >= 3) {
    result.recentPrice = median(recentPrices);
    result.recentQty = median(recentQty);
  } else {
    result.recentPrice = result.medianPrice;
    result.recentQty = result.medianQty;
  }
  const centerLevel = median(adjusted.filter((_, i) => inliers[i]));
  if (chosen?.ok && centerLevel && result.recentPrice > 0) {
    result.buyNow = result.recentPrice * (chosen.typicalLow / centerLevel);
    result.sellNow = result.recentPrice * (chosen.typicalHigh / centerLevel);
  } else if (chosen && chosen.typicalLow > 0) {
    result.buyNow = chosen.typicalLow;
    result.sellNow = chosen.typicalHigh;
  }
  if (listingFreq < MIN_LISTING_FREQ || result.nInliers < MIN_INLIERS || result.spanDays < MIN_SPAN_DAYS) {
    result.reject = "sparse";
  } else if (result.medianQty < MIN_MEDIAN_QTY) {
    result.reject = "illiquid";
  } else if (!(day.ok || week.ok)) {
    result.reject = nearestFailure(day, week);
  } else if (!chosen?.ok) {
    result.reject = "no_cycle";
  } else {
    const scale = chosen.typicalLow ? result.buyNow / chosen.typicalLow : 1;
    const netNow = netAfterCut(result.sellNow, result.buyNow);
    const depth = Math.max(1, DEPTH_FRACTION * result.medianQty);
    result.depth = depth;
    result.netCopper = netNow;
    result.netMarginPct = netMargin(result.sellNow, result.buyNow) ?? NaN;
    result.typicalLow = chosen.typicalLow * scale;
    result.typicalHigh = chosen.typicalHigh * scale;
    const goldWeek = (netNow / 10000) * depth * chosen.cyclesPerWeek * chosen.reliability;
    result.goldPerWeek = goldWeek;
    result.score = goldWeek;
    result.eligible = true;
    result.reject = "ok";
  }
  return result;
}
