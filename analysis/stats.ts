/** Small numeric helpers. Medians match NumPy's linear percentile. */

export function mean(values: number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

export function median(values: number[]): number {
  return percentile(values, 50);
}

export function percentile(values: number[], pct: number): number {
  if (!values.length) return NaN;
  const sorted = values.slice().sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const index = ((sorted.length - 1) * pct) / 100;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - index) + sorted[hi] * (index - lo);
}

export function stdev(values: number[]): number {
  if (!values.length) return NaN;
  const center = mean(values);
  let sum = 0;
  for (const value of values) sum += (value - center) ** 2;
  return Math.sqrt(sum / values.length);
}

export function linreg(xs: number[], ys: number[]): [number, number] {
  const n = xs.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const intercept = (sy - slope * sx) / n;
  return [slope, intercept];
}

export function linspace(start: number, end: number, count: number): number[] {
  if (count <= 1) return [start];
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(start + ((end - start) * i) / (count - 1));
  return out;
}

function ranks(values: number[]): number[] {
  const order = values.map((_, index) => index).sort((a, b) => values[a] - values[b] || a - b);
  const out = new Array<number>(values.length);
  let i = 0;
  while (i < values.length) {
    let j = i;
    while (j + 1 < values.length && values[order[j + 1]] === values[order[i]]) j += 1;
    const rank = 0.5 * (i + j) + 1;
    for (let k = i; k <= j; k++) out[order[k]] = rank;
    i = j + 1;
  }
  return out;
}

export function spearman(left: number[], right: number[]): number {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < left.length; i++) {
    if (Number.isFinite(left[i]) && Number.isFinite(right[i])) {
      xs.push(left[i]);
      ys.push(right[i]);
    }
  }
  if (xs.length < 4) return NaN;
  const rx = ranks(xs);
  const ry = ranks(ys);
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    const a = rx[i] - mx;
    const b = ry[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? NaN : num / den;
}

/** Half-to-even, matching Python's round. */
export function pythonRound(value: number, digits = 0): number {
  const sign = value < 0 ? -1 : 1;
  const factor = 10 ** digits;
  const scaled = Math.abs(value) * factor;
  const snapped = Number(scaled.toFixed(8));
  const base = Math.floor(snapped);
  const fraction = snapped - base;
  const even = base % 2 === 0;
  const rounded = fraction > 0.5 || (fraction === 0.5 && !even) ? base + 1 : base;
  return (sign * rounded) / factor;
}

export function roundTo(value: number, digits: number): number | null {
  if (!Number.isFinite(value)) return null;
  return pythonRound(value, digits);
}

export function num(value: number | null | undefined, digits?: number): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return digits == null ? value : roundTo(value, digits);
}
