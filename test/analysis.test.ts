import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localClock } from "../analysis/clock.ts";
import { analyzeSeries } from "../analysis/cycles.ts";
import { depositCopper, fmtMoney, minListPrice, netMargin } from "../analysis/economics.ts";
import { pythonRound } from "../analysis/stats.ts";
import { loadItems } from "../analysis/items.ts";
import { parsePack, resolutionOf } from "../analysis/parse.ts";
import { measureItem } from "../analysis/seasonal.ts";
import { ADDON_FILE, renderSuggestions } from "../analysis/suggestions.ts";
import { DEFAULT_UPDATE_MARKETS, pickPack, resolveUpdateMarkets } from "../analysis/update.ts";
import { parseAuctionBookSavedVariables, scanAdvice } from "../analysis/scan.ts";
import {
  aggregateReagentDemand,
  buildRaidDemand,
  classifyRaidIngredient,
  DEFAULT_RAID_MARKET,
  RAID_CRAFTS,
} from "../analysis/raid.ts";
import {
  buildMoneyPlays,
  craftTransformPlays,
  recentFromSeries,
  trapPlays,
} from "../analysis/plays.ts";

const SAMPLE = `
GoonbergPack = {
v = 2,
market = "US PvP - Horde",
t = 1797399156,
slot = 21600,
base = 83154,
days = "0 4 5",
items = {
[2589]="2s,1e;0,2s,1e;4,3c,2s;5,4a,rs",
}
}
`;

test("parse pack and resolution", () => {
  const pack = parsePack(SAMPLE);
  assert.equal(pack.region, "US");
  assert.equal(pack.ruleset, "PvP");
  assert.equal(pack.faction, "Horde");
  assert.equal(pack.key, "us-pvp-horde");
  assert.deepEqual(pack.snapshot.get(2589), [100, 50]);
  const points = pack.history.get(2589)!;
  assert.deepEqual(points.map((row) => row[0]), [83154, 83158, 83159]);
  assert.equal(resolutionOf(points[0][0]), "day");
  assert.equal(resolutionOf(points[1][0]), "day");
  assert.equal(resolutionOf(points[2][0]), "6h");
  assert.equal(points[1][1], parseInt("3c", 36));
});

test("rejects an unknown pack version", () => {
  assert.throws(() => parsePack('v = 1,\nmarket = "US PvP - Horde",\nt = 1,\nslot = 21600,\nbase = 1,\n'), /unsupported/);
});

function grid(n = 56) {
  const slot = Array.from({ length: n }, (_, i) => 83159 + i);
  const ts = slot.map((value) => value * 21600);
  return { slot, ts, ...localClock(ts, "America/New_York") };
}

function run(price: number[], qty: number[], bonding = 0, classId = 7) {
  const { slot, ts, weekdays, hours } = grid(price.length);
  return analyzeSeries(price, qty, slot, ts, weekdays, hours, bonding, classId);
}

test("weekly cycle clears the gates", () => {
  const { weekdays } = grid();
  const price = weekdays.map((day) => (day === 1 ? 1000 : day === 4 ? 2000 : 1400));
  const row = run(price, price.map(() => 100));
  assert.equal(row.eligible, true, row.reject);
  assert.equal(row.cycle, "weekly");
  assert.equal(row.cheapLabel, "Tuesday");
  assert.equal(row.expensiveLabel, "Friday");
  assert.ok(row.netMarginPct > 0.05);
  assert.ok(row.score > 0);
});

test("daily cycle clears the gates", () => {
  const { hours } = grid();
  const price = hours.map((hour) => ({ 0: 1000, 2: 1800 }[Math.floor(hour / 6)] ?? 1400));
  const row = run(price, price.map(() => 80));
  assert.equal(row.eligible, true, row.reject);
  assert.equal(row.cycle, "daily");
  assert.ok(row.cheapLabel?.includes("01:00"));
  assert.ok(row.expensiveLabel?.includes("13:00"));
});

test("a one percent wiggle is not a flip", () => {
  const price = Array.from({ length: 56 }, (_, i) => 10000 * (1 + 0.01 * Math.sin((2 * Math.PI * i) / 4)));
  const row = run(price, price.map(() => 100));
  assert.equal(row.eligible, false);
  assert.ok(["margin", "unstable", "no_cycle"].includes(row.reject));
});

test("bound items never rank", () => {
  const price = Array.from({ length: 56 }, (_, i) => (i % 7 ? 1000 : 2000));
  const qty = price.map(() => 100);
  assert.equal(run(price, qty, 1).reject, "bop");
  assert.equal(run(price, qty, 0, 12).reject, "quest");
  assert.equal(run(price, qty, 4).reject, "quest");
  assert.equal(run(price, qty, -1).reject, "unknown");
});

test("deposits and money", () => {
  assert.equal(depositCopper(13, 20, 40, "8h"), 2 * Math.floor(13 * 20 * 0.2));
  assert.equal(depositCopper(13, 20, 25, "8h"), Math.floor(13 * 20 * 0.2) + Math.floor(13 * 5 * 0.2));
  assert.equal(depositCopper(0, 20, 40, "24h"), 2);
  assert.equal(depositCopper(null, 20, 40, "8h"), null);
  assert.equal(minListPrice(100, 0), Math.ceil(100 / 0.95));
  assert.equal(netMargin(2000, 1000), 0.9);
  assert.equal(fmtMoney(15013), "1g 50s 13c");
  assert.equal(fmtMoney(-50), "-50c");
  assert.equal(fmtMoney(748.5), "7s 48c");
  assert.equal(pythonRound(749.5), 750);
  assert.equal(pythonRound(0.625, 2), 0.62);
});

test("event window versus the days beside it", () => {
  const ts = Array.from({ length: 40 }, (_, i) => 1_700_000_000 + i * 21600);
  const qty = ts.map(() => 50);
  const flat = measureItem(ts.map(() => 100), qty, ts, ts[10], ts[26]);
  assert.equal(flat.status, "flat");
  const spiked = ts.map((_, i) => (i >= 10 && i < 26 ? 200 : 100));
  const hit = measureItem(spiked, qty, ts, ts[10], ts[26]);
  assert.equal(hit.status, "spike");
  assert.ok(hit.netMarginPct > 0.5);
  const short = measureItem(spiked, qty, ts, ts[10], ts[12]);
  assert.equal(short.status, "partial");
  const falling = ts.map((_, i) => 200 + ((100 - 200) * i) / 39);
  const trend = measureItem(falling, qty, ts, ts[10], ts[26]);
  assert.notEqual(trend.status, "spike");
  assert.equal(trend.status, "trend");
});

test("linen cloth from the Forever item tables", () => {
  const dbc = "/tmp/goonberg/dbc";
  try {
    readFileSync(`${dbc}/ItemSparse.csv`);
  } catch {
    return;
  }
  const items = loadItems(`${dbc}/ItemSparse.csv`, `${dbc}/Item.csv`, `${dbc}/ItemSubClass.csv`);
  const linen = items.get(2589)!;
  assert.equal(linen.name, "Linen Cloth");
  assert.equal(linen.vendorCopper, 13);
  assert.equal(linen.className, "Trade Goods");
  assert.equal(linen.stack, 20);
  assert.equal(linen.bonding, 0);
});

test("pack choice uses the date", () => {
  const chosen = pickPack([
    { name: "notes.txt" },
    { name: "GoonbergData-2026.12.09.zip" },
    { name: "GoonbergData-2026.12.16.zip" },
    { name: "GoonbergData-2026.11.30.zip" },
  ]);
  assert.equal(chosen.name, "GoonbergData-2026.12.16.zip");
  assert.throws(() => pickPack([{ name: "GoonbergData.zip" }]), /no GoonbergData/);
});

test("update markets default to EU Normal Alliance", () => {
  assert.deepEqual(resolveUpdateMarkets([]), [...DEFAULT_UPDATE_MARKETS]);
  assert.deepEqual(DEFAULT_UPDATE_MARKETS, ["eu-normal-alliance"]);
  assert.equal(resolveUpdateMarkets(["--all"]), "all");
  assert.equal(resolveUpdateMarkets([], { MARKETS: "all" }), "all");
  assert.deepEqual(resolveUpdateMarkets(["--markets", "eu-pvp-horde,us-normal-alliance"]), ["eu-pvp-horde", "us-normal-alliance"]);
  assert.deepEqual(resolveUpdateMarkets([], { MARKETS: "eu-normal-horde" }), ["eu-normal-horde"]);
  assert.equal(resolveUpdateMarkets(["--all"], { MARKETS: "eu-pvp-horde" }), "all");
  assert.throws(() => resolveUpdateMarkets(["--markets"]), /--markets needs/);
});

test("suggestion lua quotes and skips a house that is not actionable", () => {
  const text = renderSuggestions({
    plays: [
      {
        actionable: true,
        item_id: 1,
        name: 'A "quote"',
        buy_price: 10,
        sell_price: 20,
        market_key: "eu-pvp-horde",
        market_label: "EU · PvP · Horde",
        buy_window: "01:00–07:00",
        sell_window: "13:00–19:00",
        size: 1,
        confidence: "low",
        profit_after_deposit: 5,
        deposit_duration: "8h",
        do_not_list_below: 12,
        text: "line\nnext",
      },
      {
        actionable: false,
        item_id: 2,
        name: "Skip",
        buy_price: 1,
        sell_price: 2,
        market_key: "us-pvp-horde",
        market_label: "US · PvP · Horde",
        buy_window: "Monday",
        sell_window: "Tuesday",
        size: 1,
        confidence: "low",
        text: "no",
      },
    ],
    also_actionable: [],
  }, { stock_up: [] }, "stamp");
  assert.match(text, /name = "A \\"quote\\""/);
  assert.match(text, /EU - PvP - Horde/);
  assert.match(text, /01:00-07:00/);
  assert.match(text, /line\\nnext/);
  assert.equal(text.includes("Skip"), false);
  assert.equal(text.includes(" · "), false);
});

test("committed suggestions match the dashboard json", () => {
  const publicDir = new URL("../dashboard/public/data/", import.meta.url);
  const playbook = JSON.parse(readFileSync(new URL("playbook.json", publicDir), "utf8"));
  const seasonal = JSON.parse(readFileSync(new URL("seasonal.json", publicDir), "utf8"));
  const meta = JSON.parse(readFileSync(new URL("meta.json", publicDir), "utf8"));
  const moneyPlays = JSON.parse(readFileSync(new URL("plays.json", publicDir), "utf8"));
  const text = renderSuggestions(playbook, seasonal, meta.coverage.snapshot_label, moneyPlays);
  assert.equal(readFileSync(ADDON_FILE, "utf8"), text);
  assert.match(text, /id = 13468/);
  assert.match(text, /buy = 141828/);
  assert.match(text, /id = 11404/);
  assert.match(text, /kind = "craft"/);
  assert.match(text, /kind = "trap"/);
});

test("raid craft catalog aggregates Forever flask reagents", () => {
  assert.equal(DEFAULT_RAID_MARKET, "eu-normal-alliance");
  assert.ok(RAID_CRAFTS.recipes.length >= 20);
  const supreme = RAID_CRAFTS.recipes.find((row) => row.name === "Flask of Supreme Power");
  assert.ok(supreme);
  assert.deepEqual(
    supreme.reagents.map((row) => [row.item_id, row.qty]),
    [
      [13463, 30],
      [13465, 10],
      [13468, 1],
      [8925, 1],
    ],
  );
  const natural = RAID_CRAFTS.recipes.find((row) => row.name === "Flask of Natural Aggression");
  assert.ok(natural);
  assert.ok(natural.reagents.some((row) => row.item_id === 248822)); // Death Lotus
  const demand = aggregateReagentDemand();
  assert.ok((demand.get(13468)?.feeds.length || 0) >= 5); // Black Lotus
  assert.ok((demand.get(248822)?.feeds.length || 0) >= 4); // Death Lotus
  const thin = classifyRaidIngredient({
    recipe_count: 5,
    demand_units: 5,
    median_qty: 180,
    eligible: true,
    cycle: "weekly",
  });
  assert.equal(thin.signal, "thin_vs_demand");
  const cycle = classifyRaidIngredient({
    recipe_count: 2,
    demand_units: 30,
    median_qty: 5000,
    eligible: true,
    cycle: "daily",
  });
  assert.equal(cycle.signal, "cycle_ok");
  const names = new Map([
    [13468, "Black Lotus"],
    [8925, "Crystal Vial"],
    [13463, "Dreamfoil"],
    [13465, "Mountain Silversage"],
  ]);
  const report = buildRaidDemand(
    [
      {
        key: "eu-normal-alliance",
        label: "EU · Normal · Alliance",
        items: [
          { id: 13468, name: "Black Lotus", median_price: 140000, median_qty: 600, eligible: false, reject: "unstable", cycle: "weekly" },
          {
            id: 18256,
            name: "Imbued Vial",
            median_price: 5500,
            median_qty: 180,
            eligible: true,
            cycle: "weekly",
            cheap: "Saturday",
            expensive: "Tuesday",
            net_margin_pct: 0.1,
            buy_now: 5000,
            sell_now: 6000,
            stack: 20,
            vendor: 100,
            cheap_qty: 180,
            removal_p25: 20,
            reliability: 0.5,
            lag_corr: 0.4,
            spearman: 0.7,
            score: 2,
          },
          {
            id: 13512,
            name: "Flask of Supreme Power",
            median_price: 350000,
            median_qty: 40,
            eligible: true,
            cycle: "weekly",
            cheap: "Saturday",
            expensive: "Tuesday",
            buy_now: 330000,
            sell_now: 400000,
            stack: 5,
            vendor: 5000,
            cheap_qty: 40,
            removal_p25: 5,
            reliability: 0.5,
            lag_corr: 0.4,
            spearman: 0.7,
            score: 10,
          },
        ],
      },
    ],
    names,
  );
  assert.equal(report.default_market, "eu-normal-alliance");
  const vial = report.ingredients.find((row) => row.item_id === 18256);
  assert.equal(vial?.signal, "thin_vs_demand");
  assert.ok(vial?.feeds.some((name) => name.includes("Natural")));
  assert.ok(report.suggestions.length >= 2);
  const ingredientTip = report.suggestions.find((row) => row.role === "ingredient" && row.play.item_id === 18256);
  assert.ok(ingredientTip);
  assert.equal(ingredientTip.play.buy_price, 5000);
  assert.equal(ingredientTip.play.sell_price, 6000);
  assert.match(ingredientTip.play.text, /Buy Imbued Vial/);
  assert.match(ingredientTip.play.text, /Saturday/);
  const craftTip = report.suggestions.find((row) => row.role === "craft" && row.play.item_id === 13512);
  assert.ok(craftTip);
  assert.ok(report.actionable_count >= 1);
});

test("parse AuctionBook SavedVariables blob", () => {
  const sample = `
AuctionBookDB = {
["scan"] = {
["house"] = "eu-normal-alliance",
["blob"] = "11737,250000,3;248821,18000,40",
["t"] = 1797497108,
["n"] = 2,
["partial"] = false,
},
}
`;
  const scan = parseAuctionBookSavedVariables(sample);
  assert.equal(scan.house, "eu-normal-alliance");
  assert.equal(scan.n, 2);
  assert.equal(scan.partial, false);
  assert.equal(scan.prices["11737"].min, 250000);
  assert.equal(scan.prices["248821"].qty, 40);
  assert.ok(scan.label.includes("2026"));
  const buy = scanAdvice({
    min: 18000,
    qty: 40,
    buy: 19000,
    sell: 21000,
    cycle: "daily",
    buyWindow: "07:00–13:00",
    sellWindow: "19:00–01:00",
    weekday: scan.weekday,
    hour: 9,
    when: scan.label,
    money: fmtMoney,
  });
  assert.equal(buy.verdict, "buy");
  assert.match(buy.text, /buy candidate/);
});

test("craft transform clears cut and deposit on a cheap-mat flask", () => {
  const names = new Map([
    [13512, "Flask of Supreme Power"],
    [13463, "Dreamfoil"],
    [13465, "Mountain Silversage"],
    [13468, "Black Lotus"],
    [8925, "Crystal Vial"],
  ]);
  const recipes = [
    {
      spell_id: 17637,
      item_id: 13512,
      name: "Flask of Supreme Power",
      craft_qty: 1,
      profession: "Alchemy",
      tier: "raid",
      reagents: [
        { item_id: 13463, qty: 30 },
        { item_id: 13465, qty: 10 },
        { item_id: 13468, qty: 1 },
        { item_id: 8925, qty: 1 },
      ],
    },
  ];
  const market = {
    key: "eu-normal-alliance",
    label: "EU - Normal - Alliance",
    items: [
      { id: 13463, name: "Dreamfoil", median_price: 1000, median_qty: 5000, stack: 20, vendor: 100 },
      { id: 13465, name: "Mountain Silversage", median_price: 2000, median_qty: 4000, stack: 20, vendor: 100 },
      { id: 13468, name: "Black Lotus", median_price: 50000, median_qty: 200, stack: 20, vendor: 1000 },
      { id: 8925, name: "Crystal Vial", median_price: 500, median_qty: 8000, stack: 20, vendor: 125 },
      {
        id: 13512,
        name: "Flask of Supreme Power",
        median_price: 400000,
        median_qty: 40,
        stack: 5,
        vendor: 5000,
        sell_now: 400000,
      },
    ],
  };
  const crafts = craftTransformPlays(market, recipes, names);
  assert.ok(crafts.length >= 1);
  assert.equal(crafts[0].kind, "craft");
  assert.equal(crafts[0].verb, "craft");
  assert.ok(crafts[0].profit! > 0);
  assert.match(crafts[0].action, /CRAFT/);
  assert.equal(crafts[0].action.includes("—"), false);
});

test("oversupply trap flags flooded recent book", () => {
  const series = {
    t0: 0,
    step: 21600,
    p: [10000, 10000, 10000, 10000, 2000, 2000, 2000, 2000],
    q: [100, 100, 100, 100, 400, 400, 400, 400],
  };
  const recent = recentFromSeries(series);
  assert.ok(recent);
  assert.ok(recent!.qty > 175);
  assert.ok(recent!.price < 8800);
  const traps = trapPlays(
    {
      key: "eu-normal-alliance",
      label: "EU - Normal - Alliance",
      items: [{ id: 1, name: "Flooded Herb", median_price: 10000, median_qty: 100 }],
      series: { "1": series },
    },
    new Map([[1, "Flooded Herb"]]),
  );
  assert.equal(traps.length, 1);
  assert.equal(traps[0].verb, "skip");
  assert.equal(traps[0].actionable, false);
  assert.match(traps[0].action, /SKIP/);
});

test("money plays report covers five kinds on a toy house", () => {
  const names = new Map([
    [100, "Shared Mat"],
    [200, "Flask A"],
    [201, "Flask B"],
    [300, "Thin Flip"],
    [301, "Crowded Flip"],
  ]);
  const recipes = [
    {
      spell_id: 1,
      item_id: 200,
      name: "Flask A",
      craft_qty: 1,
      profession: "Alchemy",
      tier: "raid",
      reagents: [{ item_id: 100, qty: 5 }],
    },
    {
      spell_id: 2,
      item_id: 201,
      name: "Flask B",
      craft_qty: 1,
      profession: "Alchemy",
      tier: "raid",
      reagents: [{ item_id: 100, qty: 5 }],
    },
  ];
  const report = buildMoneyPlays(
    [
      {
        key: "eu-normal-alliance",
        label: "EU - Normal - Alliance",
        items: [
          { id: 100, name: "Shared Mat", median_price: 1000, median_qty: 50, stack: 20, vendor: 10 },
          { id: 200, name: "Flask A", median_price: 50000, median_qty: 30, stack: 5, vendor: 100, sell_now: 50000 },
          { id: 201, name: "Flask B", median_price: 40000, median_qty: 30, stack: 5, vendor: 100, sell_now: 40000 },
          {
            id: 300,
            name: "Thin Flip",
            eligible: true,
            cycle: "daily",
            cheap: "07:00-13:00",
            expensive: "19:00-01:00",
            buy_now: 10000,
            sell_now: 15000,
            median_qty: 40,
            stack: 1,
            vendor: 0,
            score: 5,
          },
          {
            id: 301,
            name: "Crowded Flip",
            eligible: true,
            cycle: "daily",
            cheap: "07:00-13:00",
            expensive: "19:00-01:00",
            buy_now: 1000,
            sell_now: 1500,
            median_qty: 6000,
            stack: 20,
            vendor: 1,
            score: 5,
          },
        ],
        series: {
          "100": {
            t0: 0,
            step: 21600,
            p: [5000, 5000, 5000, 5000, 1000, 1000, 1000, 1000],
            q: [40, 40, 40, 40, 200, 200, 200, 200],
          },
        },
      },
    ],
    names,
    { recipes },
  );
  assert.ok(report.counts.craft >= 1);
  assert.ok(report.counts.scarcity >= 1);
  assert.ok(report.counts.timing >= 1);
  assert.ok(report.counts.bundle >= 1);
  assert.ok(report.plays.some((play) => play.timing === "flip_tonight"));
  assert.ok(report.plays.some((play) => play.timing === "sleep_on_it"));
  assert.equal(report.default_market, "eu-normal-alliance");
});
