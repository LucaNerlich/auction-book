# Goonberg auction book

Historic auction prices for **WoW Forever**, the realmless Blizzard client that launched in November 2026, taken from the [Goonberg Data](https://github.com/gusnino123/goonberg) pack that feeds the Goonberg Terminal addon. This repo turns that pack into a dataset, a scored list of repeating buy-low/sell-high cycles, a trading playbook, and a seasonal stock-up list.

WoW Forever is not a private server and it has no named realms. Each economy is a region (US or EU), a ruleset (Normal, PvP, Roleplay, Roleplay PvP), and a faction (Alliance, Horde, or the neutral goblin houses in Booty Bay, Gadgetzan, and Everlook). The 24 houses in this file do not share an auction house. A price from one line is not a price on another.

The raw Lua is Blizzard Game Data API output, republished by the addon author for use with Goonberg Terminal. It is not relicensed here and it is not committed. What is committed is a parser and the derived tables.

## Run the dashboard

```bash
cd dashboard
npm install
npm run dev
```

Open the URL Vite prints (http://localhost:5173). Tabs cover Playbook, Plays (creative craft/scarcity/timing/trap routes), Top 10, Seasonal, Raid, Overview, and Explorer, with a house picker (default EU · Normal · Alliance). `npm run build` writes a static site to `dashboard/dist`.

## Auction Book addon

The same tips are written into `addon/AuctionBook/Suggestions.lua` for the in-game addon. Copy `addon/AuctionBook` to `_forever_/Interface/AddOns/AuctionBook`, then `/reload`.

`/ab` opens the list (default EU Normal Alliance / PvE, or the house you last pinned). The arrows walk every house that has a tip. **Here** (or `/ab here`) detects the house from the client portal, realm name, faction, and whether you are in Booty Bay, Gadgetzan, or Everlook. `/ab house eu-pvp-horde` pins another house until you change it.

Each tip row is clickable: **left-click** puts that item name in the open auction house search bar and runs the browse. **Right-click** shows the full tip. Kind filters (All / Cycle / Craft / Scarce / …) narrow the list. With the AH open, **Shift-click** an item in bags or chat also fills the search bar (chat edit boxes still win when they have focus). `/ab search Black Lotus` does the same from chat.

Tip rows cover playbook cycles, seasonal stock-ups, and creative money plays: buy at or below, list at, the window, the lot, and the profit after the 5% cut and the deposit where it applies. The same lines are added to the item tooltip while that house is selected.

`/ab scan`, or the Scan button, browses the open auction house once and saves the cheapest listing. The row then says whether that listing is at or under the book's buy. The cheapest listing is not the 15% median the book is priced from. The scan does not post, cancel, or bid. Stop saves whatever has arrived. The last browse is kept in `AuctionBookDB` until the next scan. The panel remembers its position and can be resized from the bottom-right grip.

A dataset rebuild rewrites `Suggestions.lua` in the same step. Copy that file into the addon folder again and `/reload`.

### Import a browse into the dashboard

After `/ab scan` (or the Scan button), log out or `/reload` so WoW writes `AuctionBook.lua`, then:

```bash
npm run import-scan
```

That reads the Forever account SavedVariables under `/Applications/World of Warcraft/_forever_/WTF/Account/.../SavedVariables/AuctionBook.lua` and writes `dashboard/public/data/scan.json` (gitignored). Restart or refresh the dashboard: Playbook cards for that house show your browse cheapest listing next to the book's buy/sell. The cheapest listing is not the 15% median the book uses.

`npm run import-scan -- --path /path/to/AuctionBook.lua` and `--out path/to/scan.json` override the defaults.

## Update from the latest Goonberg pack

```bash
npm install
npm run update
```

This reads the moving `data` release on gusnino123/goonberg and takes the newest `GoonbergData-YYYY.MM.DD.zip`. If `data/processed/goonberg_source.txt` already names that file, it stops. A newer pack is unpacked, scored, and written into the dashboard JSON, the parquet tables, and `addon/AuctionBook/Suggestions.lua`. Copy `Suggestions.lua` into the addon folder again and `/reload`.

By default `npm run update` scores only **EU · Normal · Alliance** (`eu-normal-alliance`). Score every house with `npm run update -- --all`, or pick keys with `npm run update -- --markets eu-normal-alliance,eu-pvp-horde`. The same list can be set with `MARKETS` (`MARKETS=all` or a comma-separated key list).

`npm run update -- --force` rebuilds the pack already named in the stamp. `bash scripts/download_sources.sh` only downloads. `npm run build -- --raw data/raw/unpacked` scores a pack that is already unpacked (all houses unless you pass `--markets` / `--all`). The Forever item tables (`ItemSparse` / `Item` / `ItemSubClass`) are committed under `data/reference/source/` from wago.tools build 1.60.1.71427; `npm run update` / `bash scripts/download_sources.sh` refresh them when missing or when `WAGO_BUILD` is set. Raw Goonberg zips stay untracked under `data/raw/`. Scoring, parquet, and the Lua export run in Node, the same toolchain as the dashboard. Tests: `npm test`.

### Raid craft demand

`analysis/raid_crafts.json` is a curated set of Forever Alchemy raid/high consumable recipes taken from wago.tools `SpellReagents` / `SpellEffect` / `SkillLineAbility` / `SpellName` on the same build (not invented reagent counts). `npm run build` / `npm run update` joins those reagents (and the finished crafts) to each scored house and writes `dashboard/public/data/raid_demand.json`. The dashboard **Raid** tab leads with Playbook-style buy/sell tips when a raid reagent or finished consumable clears the same flip gates, then lists thin-vs-demand ingredients (default house EU · Normal · Alliance). Tips reuse the book's cheap/expensive quotes, 5% cut, and deposit math. Listed quantity is still not sales.

### Creative money plays

`analysis/plays.ts` turns the same book plus raid recipes into five play kinds and writes `dashboard/public/data/plays.json` (and a compact subset into `Suggestions.lua`):

1. **Craft transform** - buy reagents on the AH, craft, list the finished consumable when the edge clears the cut and an 8h deposit.
2. **Scarcity window** - raid reagents whose listed book looks thin versus craft demand; buy small, do not reset the shelf.
3. **Oversupply trap** - recent listed qty up and price crushed versus the two-week median; skip the fake discount.
4. **Sleep vs flip** - Playbook cycle windows sized by depth: thin book means flip tonight, crowded book means hold in bags and post only at sell open.
5. **Bundled demand** - one thin shared mat feeds several positive crafts; spend it on the best craft edge first.

The dashboard **Plays** tab shows them per house. Listed quantity is still not sales.

The numbers in the next sections are the pack named in `data/processed/goonberg_source.txt`.

## What this file covers

| | |
|---|---|
| Houses | 24 (US and EU × Normal, PvP, Roleplay, Roleplay PvP × Alliance, Horde, Neutral) |
| Items seen | 8,018 unique, 167,640 item-house rows |
| 6-hour grid | 2 Dec 2026 18:00 UTC through the slot that starts 16 Dec 2026 00:00 UTC (US) or 06:00 UTC (EU) |
| Snapshots | US packs 16 Dec 2026 05:32 UTC (00:32 EST). EU packs 16 Dec 2026 06:02 UTC (07:02 CET) |
| Deepest book | US · PvP · Horde, about 1,019,760g listed on the last slot, after dropping unit prices above 50,000g |
| Cycles kept | 3,221 item-house rows, 1,612 unique items, scored on their best house |

Slots at or before 2 Dec 2026 12:00 UTC are the old one-price-per-day collector. They are stored with `resolution=day` and left out of every cycle and seasonal number.

The Goonberg index on US · PvP · Horde opens this file at 100 and finishes at 33. Houses with at least 500,000g listed finished between 32 and 42. Thinner neutral and roleplay houses finished lower, some near 7. Commodity prices fell through the fortnight. Every cycle below is a wiggle on that decline. Buy and sell quotes are scaled to the last 48 hours, which already sits on the lower level.

Onyxia's Lair, Barrow Deeps, and Hyjal Summit released on 9 Dec, inside this same fortnight. Raid consumes and raid crafting materials are read with that in mind.

## Schema

A Goonberg pack (version 2) looks like this:

```lua
GoonbergPack = {
  v = 2,
  market = "US PvP - Horde",
  t = <unix time of the latest Blizzard snapshot>,
  slot = 21600,
  base = <absolute slot index of offset 0; index = unix // 21600>,
  days = "<base36 offsets that exist, space separated>",
  items = {
    [<item id>] = "<nowPrice>,<nowQty>;<offset>,<price>,<qty>;...",
  }
}
```

Every integer inside an item string is base36. The first pair is the latest snapshot (`0,0` when the item is not listed). Each later triple is one slot: `offset` is `slot_index - base`, `price` is that slot's market price, `qty` is the average number of units listed.

The market price is the average unit price of the cheapest 15% of units, and the walk stops if the next unit jumps by more than 1.5×. Quantity is how many were listed, not how many sold. A drop in quantity between two scans counts cancels and expirations along with sales. The playbook treats that drop as a ceiling, not a sale count.

`data/processed/auctions.parquet` is one row per listed slot: `region`, `ruleset`, `faction`, `item_id`, `slot_index`, `ts` (slot start, unix), `price_copper`, `qty`, `resolution` (`day` or `6h`). `item_metrics.parquet` is one row per item per house. `data/reference/items.csv` is the name, class, binding, stack, and vendor sell for items that appeared, from Forever `ItemSparse` / `Item` / `ItemSubClass` build 1.60.1.71427. Linen Cloth (2589) is the sanity check: vendor 13 copper, Trade Goods, stack 20, no binding.

3,281 auction ids have a row in `Item.csv` and none in `ItemSparse`, so their name, binding, and vendor sell are unknown. They are counted and then dropped (`reject=unknown`). Several of those ids are classic dungeon-set pieces. Without a binding they are not flipped.

## How the top 10 is scored

Stats use the 6-hour grid only. A listed price more than 8× away from the median of slots with quantity at least 5 is dropped. Local time is `America/New_York` for US houses and `Europe/Berlin` for EU houses. In December that is EST (UTC−5) and CET (UTC+1). The four daily bins are 01:00–07:00, 07:00–13:00, 13:00–19:00, and 19:00–01:00.

An item-house pair has to clear all of this:

- Not a quest item, not bind on pickup, and not missing from ItemSparse.
- Listed in at least 70% of the 6-hour slots, at least 36 inlier slots, spanning at least 12 days, median quantity at least 20.
- A daily cycle (the 6-hour clock, 7 times a week) or a weekly cycle (weekday, once a week). The cheap phase and the expensive phase must each show up in both halves of the file, at least 2 slots a side, with the expensive phase at least 2% above the cheap one. The two halves' phase profiles need a Spearman correlation of at least 0.50. The detrended log price needs a lag correlation of at least 0.20 at the cycle length. Each of those two phases needs at least 6 samples.
- After the 5% auction cut, the gap is at least 5% and at least 50 copper. You receive 95% of the sale.

Typical low and high are phase medians of the log-linear-detrended price, put back on the sample's center, then scaled so the center matches the last 48 hours. The percent margin does not change when the level does. The quoted buy and sell are the scaled ones, so a two-week slide does not leave you bidding last week's price.

```
score = (net copper after the 5% cut) / 10000
        × max(1, 0.15 × median listed quantity)
        × cycles per week
        × max(0, Spearman) × max(0, lag correlation)
```

The best house wins for each item. The top 10 is that list. Of the 167,640 rows, 70,847 were unknown, 3,824 quest, 84 bind on pickup, 27,605 too sparse, 34,520 too thin, 27,442 unstable, 42 too small a margin, 55 with no cycle shape, and 3,221 kept.

## Top 10

Gold figures are the last-48-hour level. "Net" is what you keep after the 5% cut, per item, before any deposit. Every row was listed in every 6-hour slot of its house.

| # | Item | Id | House | Cycle | Buy | Sell | Net | Margin | Median listed | Score |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Black Lotus | 13468 | EU · PvP · Horde | Saturday → Tuesday | 14g 13s 22c | 17g 68s 11c | 2g 66s 48c | 18.9% | 949 | 290 |
| 2 | Nexus Crystal | 20725 | EU · PvP · Alliance | 01:00–07:00 → 13:00–19:00 | 42g 88s 10c | 48g 61s 92c | 3g 30s 72c | 7.7% | 108 | 222 |
| 3 | Flask of Supreme Power | 13512 | EU · PvP · Horde | Saturday → Thursday | 33g 22s 79c | 40g 60s 44c | 5g 34s 62c | 16.1% | 367 | 120 |
| 4 | Greater Nether Essence | 11175 | EU · PvP · Horde | 07:00–13:00 → 19:00–01:00 | 1g 69s 52c | 1g 92s 99c | 13s 82c | 8.2% | 1,195 | 118 |
| 5 | Potion of Beast Slaying | 250955 | EU · PvP · Horde | 19:00–01:00 → 01:00–07:00 | 52s 54c | 65s 54c | 9s 72c | 18.5% | 2,643 | 118 |
| 6 | Mooncloth | 14342 | EU · PvP · Horde | Thursday → Sunday | 38g 60s 64c | 44g 8s 83c | 3g 27s 75c | 8.5% | 298 | 97 |
| 7 | Libram of Voracity | 11737 | EU · Normal · Alliance | 07:00–13:00 → 13:00–19:00 | 27g 82s 84c | 32g 67s 25c | 3g 21s 4c | 11.5% | 60 | 90 |
| 8 | Greater Mageblood Elixir | 250341 | EU · Normal · Alliance | 07:00–13:00 → 19:00–01:00 | 1g 56s 56c | 1g 82s 19c | 16s 52c | 10.6% | 1,140 | 85 |
| 9 | Black Dragonscale | 15416 | US · Normal · Horde | 01:00–07:00 → 13:00–19:00 | 35s 76c | 47s 13c | 9s 1c | 25.2% | 1,434 | 77 |
| 10 | Libram of Focus | 18333 | EU · PvP · Horde | 01:00–07:00 → 13:00–19:00 | 15g 15s 49c | 18g 34s 70c | 2g 27s 48c | 15.0% | 80 | 77 |

The score assumes you can lift 15% of the median listings. The playbook lots are smaller, because the observed 6-hour quantity drops do not support that size. Black Lotus scores 290g/week at that depth and the suggested lot is 20, which is one stack.

## Trading playbook

You buy in the cheap window, hold the items in your bags (no deposit while they sit there), and post at the start of the expensive window. A daily cycle is an 8-hour auction, because a 2-hour auction does not cover a 6-hour bin this file can see. A weekly cycle is a 24-hour auction posted on the expensive day. Profit below is the lot times (95% of the sell minus the buy) minus the deposit for that duration.

The deposit rate is a community report for WoW Forever: 5% / 20% / 60% of vendor sell for 2h / 8h / 24h, 1 copper minimum per stack. It is not in this price file and it is not a Blizzard note. Where ItemSparse records a vendor sell of 1 copper or 0, the deposit used here is a few copper. If the house charges more than that, those tips overstate the profit. Black Lotus, Flask of Supreme Power, Mooncloth, and Black Dragonscale have a real vendor sell, and their deposits are the ones to trust first.

Confidence is capped. A weekly call is low, because two weeks is two cycles. "Medium" means the same hour-of-day shape showed up in both halves, on a book that stayed listed. It does not mean the shape will survive the next patch. The whole tape fell by about two thirds in this fortnight, and the 9 Dec raids are inside the sample.

At the snapshot, one tip was actually a buy. Libram of Voracity on EU · Normal · Alliance was 27g 42s 29c at 07:02 CET, under the 27g 82s 84c buy, and the clock was inside 07:00–13:00. It is a one-copy book (median 60 listed, suggested lot 1) and the confidence is low. The other nine were between the two prices, already up at the sell, or cheap at the wrong hour.

| Item | Confidence | Lot | Capital | After the 5% cut | Deposit | After deposit | At the snapshot |
|---|---|---|---|---|---|---|---|
| Black Lotus | low | 20 | 282g 64s 44c | 53g 29s 57c | 1g 20s 0c (24h) | 52g 9s 57c | 15g 89s, between. Wednesday, so neither Saturday nor Tuesday. |
| Nexus Crystal | medium | 15 | 643g 21s 56c | 49g 60s 81c | 3c (8h) | 49g 60s 78c | 40g 99s, under the buy, and 07:02 is just after the 01:00–07:00 window. |
| Flask of Supreme Power | low | 20 | 664g 55s 86c | 106g 92s 44c | 6g (24h) | 100g 92s 44c | 39g 67s, between. Not Saturday. |
| Greater Nether Essence | medium | 20 | 33g 90s 34c | 2g 76s 47c | 4c (8h) | 2g 76s 43c | 1g 73s, a few silver over the buy, during the cheap window. |
| Potion of Beast Slaying | medium | 20 | 10g 50s 86c | 1g 94s 42c | 4c (8h) | 1g 94s 38c | 89s 99c, already at the sell. Do not buy it there. A typical 6-hour move on this book is about as large as the cycle gap. |
| Mooncloth | low | 20 | 772g 12s 78c | 65g 54s 99c | 4g 80s (24h) | 60g 74s 99c | 39g 7s, under the buy, and the snapshot is Wednesday. Wait for Thursday. |
| Libram of Voracity | low | 1 | 27g 82s 84c | 3g 21s 4c | 1c (8h) | 3g 21s 3c | 27g 42s, under the buy, inside 07:00–13:00. The only live candidate, on a thin book. |
| Greater Mageblood Elixir | medium | 20 | 31g 31s 20c | 3g 30s 39c | 4s (8h) | 3g 26s 39c | 1g 65s, between, during the cheap window. |
| Black Dragonscale | medium | 20 | 7g 15s 16c | 1g 80s 27c | 40s (8h) | 1g 40s 27c | 37s 65c at 00:32 EST, between the windows. |
| Libram of Focus | medium | 1 | 15g 15s 49c | 2g 27s 48c | 1c (8h) | 2g 27s 47c | 15g 67s, between. Vendor sell is 0, so the deposit is the 1-copper minimum. |

Do not list below the price that covers the buy and one deposit after the 5% cut. Those floors are on the playbook cards. If the auction expires you lose the deposit and you still hold the stock for the next window.

Shared risks: these are shared-ruleset houses, so undercuts land quickly and the post belongs at the open of the sell window. The launch economy is five weeks old in this file. Run one lot before you scale. Quantity drops are an upper bound on sales.

## Seasonal stock-up

Event dates are the WoW Forever client's holiday table (builds 1.60.1.71346 and 1.60.1.71427), in realm time, as read by the public client extracts. US realm time is treated as Pacific (UTC−8 in December). EU realm time is CET (UTC+1). A 6-hour slot counts as "during" when its window overlaps the event. The in-game calendar is the one that can disagree with this, and it should win.

Turn-in counts are the Classic Darkmoon Faire and Winter Veil quests, which those extracts still list. Darkmoon decks are eight bind-on-equip cards turned in for bind-on-pickup trinkets. The card ids were not verified on this client, so decks are not in the list. Reagent counts for holiday crafts whose Wowhead pages did not render (Elixir of Frost Power, Edge of Winter, and the rest of the Smokywood recipes) are not invented here. Wintersbite and Khadgar's Whisker are tracked as the elixir's herbs without a craft count.

A stock-up has to clear a bump, not a slide. The event median has to sit above both the days before the event and the days after it, the gap has to beat the item's own noise and the 5% cut, the deepest book has to show that, and at least 45% of the houses with enough prints have to agree. Raid-week materials (thorium, rugged leather, dense stone, green iron, the black mace) can spike and still stay off the buy list, because 9 Dec is also in the window.

The December Darkmoon Faire and the opening hours of Winter Veil are the only events inside the file. Everything else is a hypothesis with no sell price and no margin.

### Backed by this file

The faire in this file opened Monday 7 Dec 2026 04:00 realm time and closed Monday 14 Dec 04:00 (Mulgore). One community guide says it closed Sunday 13 Dec. Next faire: Monday 4 Jan 2027 in Elwynn Forest, through 11 Jan. "Off-season" here means the shoulder days in the same fortnight (2–6 Dec and after 14 Dec), not a multi-year baseline. Confidence stops at medium for that reason.

| Item | Id | Event | House | Before | During | After | Net | Lot | Houses | Confidence |
|---|---|---|---|---|---|---|---|---|---|---|
| Evil Bat Eye | 11404 | Darkmoon, 10 per ticket | EU · Normal · Horde | 28s 31c | 35s 8c | 22s 20c | 36.2% | 40 (4 slots, stack 10) | 13/20 | medium |
| Glowing Scorpid Blood | 19933 | Darkmoon, 10 per ticket | US · Normal · Horde | 24s | 36s 56c | 14s 50c | 59.5% | 40 (4 slots, stack 10) | 18/24 | medium |
| Dense Grinding Stone | 12644 | Darkmoon, 8 per ticket | EU · PvP · Horde | 34s 81c | 46s 44c | 36s 90c | 23.0% | 32 (2 slots, stack 20) | 16/21 | medium |
| Toughened Leather Armor | 2314 | Darkmoon, 3 per ticket | US · Normal · Horde | 7s 44c | 14s 52c | 7s 43c | 85.3% | 12 (12 slots, stack 1) | 13/21 | medium |
| Small Egg | 6889 | Winter Veil treats, 5 cookies | EU · PvP · Alliance | 3s 69c | 4s 69c | none | 20.7% | 20 (1 slot, stack 20) | 11/12 | low |

Buy the four faire goods while the faire is dark. In this file that was 2–6 Dec and the hours after 14 Dec. The next gap is about 14 Dec through 3 Jan, then sell 4–11 Jan while the carnies are taking turn-ins. The "after" column is what they cost once this faire ended, which is the relevant buy for January. Evil bat eyes and scorp blood were listed in smaller quantity during the faire. Dense grinding stones were listed in larger quantity, so that one was not a shortage. Toughened leather armor round-tripped cleanly: 7s 44c before, 14s 52c during, 7s 43c after. It is also one item per bag slot.

Small eggs jumped on the opening of Winter Veil (15 Dec 06:00 realm time) and the listed quantity went from about 16,600 to about 70,700, so the higher price arrived with a flood of supply. The file ends the morning of 16 Dec, before the feast has an after-price. The 2026 buy window (before 15 Dec) has already closed. The treats quest is once per character in Classic, and this is Forever's first Winter Veil, so December 2027 may be quieter. Gingerbread still needs Holiday Spices, which the holiday vendor sells and which were not on the auction house before the feast. You cannot warehouse the spices.

### Measured, and not a buy

These were in the file and did not clear the rule above.

- Small Furry Paw, Soft Bushy Tail, and Vibrant Plume did not pay. Paws were cheaper during the faire on the deepest book (about −30% after the cut). Plumes drifted down with the rest of the market.
- Torn Bear Pelt, Coarse Weightstone, Heavy Grinding Stone, Copper Modulator, Copper Bar, and Bronze Bar stayed inside the noise. Bronze was up about 15% on the deepest book and the move did not show up as a spike on enough other houses.
- Green Firework (9313) was cheaper during the faire. The Forever duplicate id 288337 was not listed often enough to price.
- Whirring Bronze Gizmo, Embossed Leather Boots, Barbaric Harness, and Turtle Scale Leggings spiked on the deepest book (about 24–40% after the cut) and not on enough other houses. They stay in the measured table and off the buy list.
- Thorium Widget (about 30%), Rugged Armor Kit (about 32%), Dense Stone, Green Iron Bracers, and Big Black Mace also rose. They are raid materials in the same week as the 9 Dec releases, so the move is not booked as the faire.
- Thorium Bar was flat. Rugged Leather was cheaper and followed the downtrend.
- Deeprock Salt was slightly cheaper at the Winter Veil open. Wintersbite was flat (about 2% after the cut). Khadgar's Whisker was cheaper. Ice Cold Milk was cheaper, and innkeepers sell it all year. Holiday Spices were not listed.

### Research hypotheses, no measured margin

The price file does not contain these. December medians below are an off-season reference, not a buy target with a known sell.

| Event | When, realm time | What would trade, and what this file can say |
|---|---|---|
| Lunar Festival | Tue 2 Feb 2027 10:00 – Tue 16 Feb 2027 10:00, Moonglade | Small rockets are bind-on-equip and were not listed in December. Coarse Blasting Powder sat near 1s 5c on US · Normal · Horde (about 1,800 listed). Solid Stone sat near 1s 80c on EU · PvP · Horde (about 9,500 listed) and is also everyday stone, so a February move would be easy to misread. The festival schematics are bind on pickup. |
| Love is in the Air | Thu 11 Feb 2027 06:00 – Tue 16 Feb 2027 06:00 | Cologne Bottle and Perfume Bottle drop while the event is running. They were not listed in December. Love Tokens are bind on pickup. There is nothing to warehouse now. |
| Noblegarden | Opens Mon 29 Mar 2027 10:00. The client extract has no length. | An egg hunt. No repeatable reagent turn-in in the extract. |
| Midsummer Fire Festival | Mon 21 Jun 2027 04:00 – Mon 5 Jul 2027 04:00 | Bonfire tours. No open-market reagent in the quest extract. |
| Harvest Festival | Sat 11 Sep 2027 10:00 – Sat 18 Sep 2027 10:00 | Bounty of the Harvest is bind on pickup. The quest hands you the food. |
| Hallow's End | Mon 18 Oct 2027 04:00 – Tue 2 Nov 2027 04:00 | Treats, pumpkin treats, and the pine-needle quest item are bind on pickup or quest items. Innkeeper candy does not come from the auction house. |

### Not on the WoW Forever calendar

- **Pilgrim's Bounty** is a Wrath of the Lich King holiday. It is not in this client's holiday table. Do not stock spices or pies for it. A retail calendar that still lists it is a different game.
- **Brewfest** is a Burning Crusade holiday and is not scheduled.
- **Children's Week** has client dates for 2023–2025 only. Nothing is scheduled for 2026 or 2027, and the Classic quests are orphan escorts rather than a material sink.

## Caveats

- Listings are not sales. The cheapest-15% price ignores the bait at the top of the book, and a single 10,000,000g Formal Dangui was excluded from the "listed gold" totals by a 50,000g-per-unit cap. It does not enter the index, which requires 20 or more listed.
- Two weeks is one pass through a weekly cycle. Daily cycles have more repetitions and are still one fortnight.
- The deposit model is labeled wherever a profit uses it. Holding stock in bags is free. Posting is not.
- Forever stack sizes come from this client's ItemSparse and can differ from classic Wowhead. Toughened Leather Armor is 1 per stack here, so a lot of 12 is 12 bag slots.
- Realm-time zones (US Pacific, EU CET) are an assumption used to place the holiday windows. The addon itself does not record the realm clock.
