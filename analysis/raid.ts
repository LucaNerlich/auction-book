import { readFileSync } from "node:fs";
import { pythonRound } from "./stats.ts";

export interface RaidReagent {
  item_id: number;
  qty: number;
}

export interface RaidRecipe {
  spell_id: number;
  item_id: number;
  name: string;
  craft_qty: number;
  profession: string;
  tier: string;
  reagents: RaidReagent[];
}

export interface RaidCraftCatalog {
  source: string;
  build: string;
  profession: string;
  note: string;
  recipes: RaidRecipe[];
}

/** Explorer / metric row fields we join against. */
export interface RaidMarketItem {
  id: number;
  name?: string;
  median_price?: number | null;
  median_qty?: number | null;
  listing_freq?: number | null;
  cycle?: string | null;
  cheap?: string | null;
  expensive?: string | null;
  net_margin_pct?: number | null;
  score?: number | null;
  eligible?: boolean | null;
  reject?: string | null;
}

export type RaidSignal = "thin_vs_demand" | "cycle_ok" | "watched";

export interface RaidIngredientRow {
  item_id: number;
  name: string;
  market_key: string;
  market_label: string;
  recipe_count: number;
  demand_units: number;
  feeds: string[];
  median_price: number | null;
  median_qty: number | null;
  listing_freq: number | null;
  cycle: string | null;
  cheap: string | null;
  expensive: string | null;
  net_margin_pct: number | null;
  score: number | null;
  eligible: boolean;
  reject: string | null;
  coverage_ratio: number | null;
  signal: RaidSignal;
  why: string;
}

export interface RaidDemandReport {
  caveat: string;
  source: string;
  build: string;
  profession: string;
  default_market: string;
  recipe_count: number;
  recipes: {
    spell_id: number;
    item_id: number;
    name: string;
    craft_qty: number;
    profession: string;
    tier: string;
    reagents: { item_id: number; name: string; qty: number }[];
  }[];
  ingredients: RaidIngredientRow[];
}

const catalog = JSON.parse(readFileSync(new URL("./raid_crafts.json", import.meta.url), "utf8")) as RaidCraftCatalog;

export const RAID_CRAFTS: RaidCraftCatalog = catalog;
export const DEFAULT_RAID_MARKET = "eu-normal-alliance";

/** Listed qty below this, with real recipe demand, counts as a thin book. */
export const THIN_QTY = 800;
/** Coverage = median_qty / demand_units; below this looks tight vs one-of-each crafts. */
export const THIN_COVERAGE = 40;

export function aggregateReagentDemand(recipes: RaidRecipe[] = RAID_CRAFTS.recipes): Map<
  number,
  { demand_units: number; feeds: string[] }
> {
  const out = new Map<number, { demand_units: number; feeds: Set<string> }>();
  for (const recipe of recipes) {
    for (const mat of recipe.reagents) {
      let row = out.get(mat.item_id);
      if (!row) {
        row = { demand_units: 0, feeds: new Set() };
        out.set(mat.item_id, row);
      }
      row.demand_units += mat.qty;
      row.feeds.add(recipe.name);
    }
  }
  return new Map(
    [...out.entries()].map(([itemId, row]) => [
      itemId,
      { demand_units: row.demand_units, feeds: [...row.feeds].sort((a, b) => a.localeCompare(b)) },
    ]),
  );
}

export function classifyRaidIngredient(input: {
  recipe_count: number;
  demand_units: number;
  median_qty: number | null;
  eligible: boolean;
  cycle: string | null;
}): { signal: RaidSignal; why: string; coverage_ratio: number | null } {
  const qty = input.median_qty != null && Number.isFinite(input.median_qty) ? input.median_qty : null;
  const coverage = qty != null && input.demand_units > 0 ? qty / input.demand_units : null;
  const thin = qty != null && (qty < THIN_QTY || (coverage != null && coverage < THIN_COVERAGE));
  if (thin) {
    return {
      signal: "thin_vs_demand",
      why: `Feeds ${input.recipe_count} raid/high alchemy craft${input.recipe_count === 1 ? "" : "s"} and the listed book looks thin versus that demand.`,
      coverage_ratio: coverage == null ? null : pythonRound(coverage, 2),
    };
  }
  if (input.eligible && input.cycle) {
    return {
      signal: "cycle_ok",
      why: `Feeds ${input.recipe_count} craft${input.recipe_count === 1 ? "" : "s"} and already clears a ${input.cycle} cycle on this house.`,
      coverage_ratio: coverage == null ? null : pythonRound(coverage, 2),
    };
  }
  return {
    signal: "watched",
    why: `Feeds ${input.recipe_count} craft${input.recipe_count === 1 ? "" : "s"}; the book is deep enough that thinness is not the story.`,
    coverage_ratio: coverage == null ? null : pythonRound(coverage, 2),
  };
}

function signalRank(signal: RaidSignal): number {
  if (signal === "thin_vs_demand") return 0;
  if (signal === "cycle_ok") return 1;
  return 2;
}

export function buildRaidDemand(
  markets: { key: string; label: string; items: RaidMarketItem[] }[],
  names: Map<number, string>,
  options: { recipes?: RaidRecipe[]; defaultMarket?: string } = {},
): RaidDemandReport {
  const recipes = options.recipes ?? RAID_CRAFTS.recipes;
  const defaultMarket = options.defaultMarket ?? DEFAULT_RAID_MARKET;
  const demand = aggregateReagentDemand(recipes);
  const ingredients: RaidIngredientRow[] = [];

  for (const market of markets) {
    const byId = new Map(market.items.map((row) => [row.id, row]));
    for (const [itemId, agg] of demand) {
      const ah = byId.get(itemId);
      const name = names.get(itemId) || ah?.name || `Item ${itemId}`;
      const medianQty = ah?.median_qty ?? null;
      const eligible = Boolean(ah?.eligible);
      const cycle = ah?.cycle ?? null;
      const classified = classifyRaidIngredient({
        recipe_count: agg.feeds.length,
        demand_units: agg.demand_units,
        median_qty: medianQty,
        eligible,
        cycle,
      });
      ingredients.push({
        item_id: itemId,
        name,
        market_key: market.key,
        market_label: market.label,
        recipe_count: agg.feeds.length,
        demand_units: agg.demand_units,
        feeds: agg.feeds,
        median_price: ah?.median_price ?? null,
        median_qty: medianQty,
        listing_freq: ah?.listing_freq ?? null,
        cycle,
        cheap: ah?.cheap ?? null,
        expensive: ah?.expensive ?? null,
        net_margin_pct: ah?.net_margin_pct ?? null,
        score: ah?.score ?? null,
        eligible,
        reject: ah?.reject ?? (ah ? null : "unlisted"),
        coverage_ratio: classified.coverage_ratio,
        signal: classified.signal,
        why: classified.why,
      });
    }
  }

  ingredients.sort(
    (a, b) =>
      signalRank(a.signal) - signalRank(b.signal) ||
      b.recipe_count - a.recipe_count ||
      (a.median_qty ?? 1e12) - (b.median_qty ?? 1e12) ||
      a.name.localeCompare(b.name) ||
      a.market_key.localeCompare(b.market_key),
  );

  const recipeRows = recipes.map((recipe) => ({
    spell_id: recipe.spell_id,
    item_id: recipe.item_id,
    name: recipe.name,
    craft_qty: recipe.craft_qty,
    profession: recipe.profession,
    tier: recipe.tier,
    reagents: recipe.reagents.map((mat) => ({
      item_id: mat.item_id,
      name: names.get(mat.item_id) || `Item ${mat.item_id}`,
      qty: mat.qty,
    })),
  }));

  return {
    caveat:
      "Demand is one craft of each curated Alchemy raid/high consumable, not observed sales. Listed quantity is how many units sat on the house, not how many sold. Thin-vs-demand flags a shallow book relative to that recipe fan-in; it is not a buy tip by itself. Cycle_ok means the ingredient already clears the book's flip gates on this house.",
    source: RAID_CRAFTS.source,
    build: RAID_CRAFTS.build,
    profession: RAID_CRAFTS.profession,
    default_market: defaultMarket,
    recipe_count: recipes.length,
    recipes: recipeRows,
    ingredients,
  };
}
