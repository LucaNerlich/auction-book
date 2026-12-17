import { useMemo, useState } from "react";
import {
  Badge,
  Content,
  Disclosure,
  DisclosurePanel,
  DisclosureTitle,
  Heading,
  InlineAlert,
  LabeledValue,
  SearchField,
  TableView,
  TableHeader,
  Column,
  TableBody,
  Row,
  Cell,
  Text,
} from "@react-spectrum/s2";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { BarChart, LineChart, PriceChart } from "./charts.jsx";
import { confidenceVariant, money, pct, raidSignalVariant } from "./format.js";
import { listingFor, scanAdvice } from "./scan.js";

const stack = style({ display: "flex", flexDirection: "column", gap: 16 });
const wrap = style({ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "end" });
const split = style({ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "start" });
const grow = style({ flexGrow: 1, flexBasis: 280, minWidth: 0 });
const panel = style({
  backgroundColor: "elevated",
  padding: 16,
  borderRadius: "lg",
  display: "flex",
  flexDirection: "column",
  gap: 12,
});
const titleRow = style({ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" });

function Facts({ pairs }) {
  return (
    <div className={wrap}>
      {pairs.map(([label, value]) => (
        <LabeledValue key={label} label={label} value={value == null ? "n/a" : String(value)} size="S" />
      ))}
    </div>
  );
}

/** One imperative line: what to do, not a soft summary. */
function tipAction(play, scan) {
  const lot = `${play.size} (${play.bag_slots} ${play.bag_slots === 1 ? "stack" : "stacks"})`;
  const plan = `Buy ≤ ${money(play.buy_price)} during ${play.buy_window}. List at ${money(play.sell_price)} during ${play.sell_window} (${play.deposit_duration}). Post ${lot}.`;
  if (!play.actionable) {
    return `Skip: deposit wipes the edge. Do not run this cycle.`;
  }
  const live = scanAdvice(play, scan);
  if (live?.verdict === "buy") {
    return `Best choice now: BUY ≤ ${money(play.buy_price)}. Then LIST at ${money(play.sell_price)} during ${play.sell_window}.`;
  }
  if (live?.verdict === "at_sell") {
    return `Best choice now: DO NOT BUY. Wait for ${play.buy_window}, then ${plan}`;
  }
  if (live?.verdict === "wait") {
    return `Best choice: WAIT for ${play.buy_window}, then ${plan}`;
  }
  return `Best choice: ${plan}`;
}

function PlayCard({ play, scan }) {
  const lot = `${play.size} (${play.bag_slots} ${play.bag_slots === 1 ? "stack" : "stacks"})`;
  const live = scanAdvice(play, scan);
  const listing = live ? listingFor(scan, play.item_id) : null;
  return (
    <section className={panel}>
      <div className={titleRow}>
        <Heading level={3}>{play.name}</Heading>
        <Badge variant={confidenceVariant(play.confidence)} fillStyle="subtle">{play.confidence}</Badge>
        <Badge variant={play.actionable ? "positive" : "negative"} fillStyle="subtle">
          {play.actionable ? "do this" : "skip"}
        </Badge>
      </div>
      <Heading level={4}>{tipAction(play, scan)}</Heading>
      <Text>{play.market_label} · {play.cycle} · {play.buy_window} → {play.sell_window}</Text>
      <Facts pairs={[
        ["Buy ≤", money(play.buy_price)],
        ["List at", money(play.sell_price)],
        ["You receive", money(play.receive_price)],
        ["Lot", lot],
        ["Capital", money(play.capital)],
        [`After ${play.deposit_duration} deposit`, money(play.profit_after_deposit)],
        ["Floor", money(play.do_not_list_below)],
        ["Net margin", pct(play.net_margin_pct)],
        ...(listing ? [["Browse cheapest", money(listing.min)], ["Browse qty", listing.qty]] : []),
      ]} />
      <Disclosure>
        <DisclosureTitle>Risks</DisclosureTitle>
        <DisclosurePanel>
          <div className={stack}>
            {play.risks.map((line) => <Text key={line}>{line}</Text>)}
          </div>
        </DisclosurePanel>
      </Disclosure>
      {play.series ? <PriceChart series={play.series} /> : null}
    </section>
  );
}

export function Playbook({ book, market, scan }) {
  const plays = book.plays.filter((play) => play.market_key === market);
  const also = (book.also_actionable || []).filter((play) => play.market_key === market);
  const scanForHouse = scan && scan.house === market ? scan : null;
  return (
    <div className={stack}>
      <Heading level={1}>Playbook</Heading>
      {scanForHouse ? (
        <InlineAlert variant={scanForHouse.partial ? "notice" : "positive"}>
          <Heading>Addon browse</Heading>
          <Content>
            {scanForHouse.n.toLocaleString()} listings · {scanForHouse.label}
            {scanForHouse.partial ? " (partial)" : ""}. Cheapest listing ≠ book 15% median.
          </Content>
        </InlineAlert>
      ) : scan ? (
        <InlineAlert variant="informative">
          <Heading>Addon browse is another house</Heading>
          <Content>
            Loaded {scan.house}. Switch House above for live buy signals.
          </Content>
        </InlineAlert>
      ) : null}
      <Heading level={2}>Cycles</Heading>
      {plays.length === 0 ? (
        <Text>No cycles for this house.</Text>
      ) : plays.map((play) => <PlayCard key={play.item_id} play={play} scan={scanForHouse} />)}
      {also.length ? (
        <>
          <Heading level={2}>Also clears deposit</Heading>
          {also.map((play) => <PlayCard key={`extra-${play.item_id}`} play={play} scan={scanForHouse} />)}
        </>
      ) : null}
    </div>
  );
}

export function Flips({ rows, market }) {
  const houseRows = rows.filter((row) => row.market_key === market);
  return (
    <div className={stack}>
      <Heading level={1}>Top 10</Heading>
      {houseRows.length === 0 ? (
        <Text>No flips for this house.</Text>
      ) : houseRows.map((row) => {
        const labels = row.cycle === "weekly"
          ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
          : ["01–07", "07–13", "13–19", "19–01"];
        const phase = (row.cycle === "weekly" ? row.profile_week : row.profile_day).map((value) =>
          value == null ? null : value / 10000
        );
        return (
          <section key={row.item_id} className={panel}>
            <Heading level={3}>#{row.rank} {row.name}</Heading>
            <Heading level={4}>
              Best choice: BUY ≤ {money(row.buy_now)} during {row.cheap_label}. LIST at {money(row.sell_now)} during {row.expensive_label}.
            </Heading>
            <Text>{row.market_label} · {row.class_name}</Text>
            <Facts pairs={[
              ["Buy ≤", `${row.cheap_label} · ${money(row.buy_now)}`],
              ["List at", `${row.expensive_label} · ${money(row.sell_now)}`],
              ["Net margin", pct(row.net_margin_pct)],
              ["Per item", money(row.net_copper)],
              ["Score", `${row.score.toFixed(1)} g/wk`],
              ["Cycle", row.cycle === "daily" ? "daily" : "weekly"],
            ]} />
            <div className={split}>
              <div className={grow}>{row.series ? <PriceChart series={row.series} height={200} /> : null}</div>
              <div className={grow}><BarChart labels={labels} data={phase} height={200} /></div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function Seasonal({ report, coverage, market }) {
  const stockUp = report.stock_up.filter((row) => row.market_key === market);
  const measured = report.measured
    .filter((row) => row.market_key === market)
    .map((row) => ({ ...row, id: `${row.event_id}-${row.item_id}` }));
  return (
    <div className={stack}>
      <Heading level={1}>Seasonal</Heading>
      <Text>
        File {coverage.first_label} → {coverage.last_label}. Buy/sell below follow this house.
      </Text>
      <Heading level={2}>Stock-up</Heading>
      {stockUp.length === 0 ? (
        <Text>No holiday bump for this house.</Text>
      ) : stockUp.map((row) => (
        <section key={row.item_id} className={panel}>
          <div className={titleRow}>
            <Heading level={3}>{row.name}</Heading>
            <Badge variant={confidenceVariant(row.confidence)} fillStyle="subtle">{row.confidence}</Badge>
          </div>
          <Text>{row.event} · {row.market_label}{row.use ? ` · ${row.use}` : ""}</Text>
          <Heading level={4}>
            Best choice: BUY off-window at ≤ {money(row.buy_price)}. SELL during the event at {money(row.sell_price)}.
          </Heading>
          <Facts pairs={[
            ["Buy ≤", money(row.buy_price)],
            ["Sell at", money(row.sell_price)],
            ["Net after 5%", pct(row.net_margin_pct)],
            ["Lot", row.lot],
          ]} />
          <Text>When to buy: {row.buy_when}</Text>
          <Text>When to sell: {row.sell_when}</Text>
          {row.series ? <PriceChart series={row.series} /> : null}
        </section>
      ))}
      <Heading level={2}>Measured</Heading>
      {measured.length === 0 ? (
        <Text>No measured materials for this house.</Text>
      ) : (
      <TableView aria-label="Measured holiday materials" styles={style({ width: "full" })}>
        <TableHeader>
          <Column id="name" isRowHeader>Item</Column>
          <Column id="event">Event</Column>
          <Column id="status">Read</Column>
          <Column id="buy">Buy</Column>
          <Column id="sell">Sell</Column>
          <Column id="net">Net</Column>
          <Column id="houses">Houses</Column>
        </TableHeader>
        <TableBody items={measured}>
          {(row) => (
            <Row>
              <Cell>{row.name}</Cell>
              <Cell>{row.event}</Cell>
              <Cell>{row.status}{row.recommend ? " · stock" : ""}</Cell>
              <Cell>{money(row.buy_price)}</Cell>
              <Cell>{money(row.sell_price)}</Cell>
              <Cell>{pct(row.net_margin_pct)}</Cell>
              <Cell>{row.markets_spiked}/{row.markets_compared}</Cell>
            </Row>
          )}
        </TableBody>
      </TableView>
      )}
      <Disclosure>
        <DisclosureTitle>Caveats</DisclosureTitle>
        <DisclosurePanel>
          <div className={stack}>
            <Text>{report.caveat}</Text>
            <Text>Outside this file: hypothesis only, no margin.</Text>
          </div>
        </DisclosurePanel>
      </Disclosure>
    </div>
  );
}

const FUNNEL = ["ok", "unstable", "margin", "illiquid", "sparse", "no_cycle", "bop", "quest", "unknown"];

export function Overview({ summary, coverage }) {
  const funnel = summary.funnel;
  return (
    <div className={stack}>
      <Heading level={1}>Overview</Heading>
      <Text>
        House pulse for {summary.label}: listed gold, the price index, and how many items clear flip gates.
      </Text>
      <Text>
        Book covers {coverage.markets} houses · {coverage.unique_items.toLocaleString()} items · {coverage.first_label} → {coverage.last_label}
      </Text>
      <Facts pairs={[
        ["Listed gold", `${Math.round(summary.listed_gold_last).toLocaleString()}g`],
        ["Median listed gold", `${Math.round(summary.listed_gold_median).toLocaleString()}g`],
        ["Index", summary.index ? summary.index.value : "n/a"],
        ["Index, 24h", summary.index?.change_24h_pct == null ? "n/a" : `${summary.index.change_24h_pct}%`],
        ["Items on this house", summary.n_items.toLocaleString()],
        ["Cycles kept", funnel.ok ?? 0],
      ]} />
      <div className={split}>
        <section className={panel} style={{ flex: "1 1 360px" }}>
          <Heading level={3}>Price index</Heading>
          {summary.index ? (
            <LineChart
              labels={summary.index.series.map((point) => point[0] ? new Date(point[0] * 1000).toISOString().slice(5, 16).replace("T", " ") : "")}
              data={summary.index.series.map((point) => point[1])}
              label="Index"
            />
          ) : <Text>No index for this house.</Text>}
        </section>
        <section className={panel} style={{ flex: "1 1 360px" }}>
          <Heading level={3}>Listed gold by weekday</Heading>
          <BarChart
            labels={summary.weekday_gold.map((row) => row.weekday.slice(0, 3))}
            data={summary.weekday_gold.map((row) => row.median_gold)}
            color="#7dcea0"
          />
        </section>
      </div>
      <Heading level={2}>Flip funnel</Heading>
      <Text>Where items fall out before a cycle is kept — sparse listings, thin margin, unstable prices, and the rest.</Text>
      <section className={panel}>
        <BarChart
          labels={FUNNEL}
          data={FUNNEL.map((key) => funnel[key] || 0)}
          color="#6eb0d4"
          height={200}
        />
      </section>
    </div>
  );
}

export function RaidDemand({ report, market, scan }) {
  const ingredients = report.ingredients.filter((row) => row.market_key === market);
  const thin = ingredients.filter((row) => row.signal === "thin_vs_demand");
  const cycles = ingredients.filter((row) => row.signal === "cycle_ok");
  const watched = ingredients.filter((row) => row.signal === "watched");
  const tableRows = ingredients.map((row) => ({ ...row, id: String(row.item_id) }));
  const tips = (report.suggestions || []).filter((row) => row.play.market_key === market);
  const actionable = tips.filter((row) => row.play.actionable);
  const scanForHouse = scan && scan.house === market ? scan : null;
  return (
    <div className={stack}>
      <Heading level={1}>Raid</Heading>
      <Text>
        {report.profession} · {report.recipe_count} crafts · {actionable.length}/{tips.length} tips clear deposit on this house.
      </Text>
      <Heading level={2}>Buy / sell tips</Heading>
      {tips.length === 0 ? (
        <Text>No raid flip tips for this house.</Text>
      ) : tips.map((row) => (
        <div key={`${row.role}-${row.play.item_id}`} className={stack}>
          <Text>
            <Badge variant={row.role === "ingredient" ? "informative" : "notice"} fillStyle="subtle">{row.role}</Badge>
            {row.role === "ingredient" ? ` · feeds ${row.recipe_count}` : " · finished"}
            {row.signal ? ` · ${row.signal}` : ""}
          </Text>
          <PlayCard play={row.play} scan={scanForHouse} />
        </div>
      ))}
      <Heading level={2}>Thin vs demand</Heading>
      {thin.length === 0 ? (
        <Text>No thin reagents on this house.</Text>
      ) : thin.map((row) => (
        <section key={row.item_id} className={panel}>
          <div className={titleRow}>
            <Heading level={3}>{row.name}</Heading>
            <Badge variant={raidSignalVariant(row.signal)} fillStyle="subtle">{row.signal}</Badge>
          </div>
          <Text>{row.market_label} · feeds {row.recipe_count} · demand {row.demand_units}</Text>
          <Facts pairs={[
            ["Median", money(row.median_price)],
            ["Listed qty", row.median_qty == null ? "n/a" : Math.round(row.median_qty)],
            ["Coverage", row.coverage_ratio == null ? "n/a" : row.coverage_ratio],
            ["Cycle", row.eligible && row.cycle ? `${row.cheap} → ${row.expensive}` : (row.reject || "—")],
            ["Net margin", pct(row.net_margin_pct)],
          ]} />
          <Text>Feeds: {row.feeds.join(", ")}</Text>
        </section>
      ))}
      <Heading level={2}>Already a cycle</Heading>
      {cycles.length === 0 ? (
        <Text>No demand reagents clear flip gates here.</Text>
      ) : (
        <TableView aria-label="Cycle reagents with raid demand" styles={style({ width: "full" })}>
          <TableHeader>
            <Column id="name" isRowHeader>Item</Column>
            <Column id="feeds">Crafts</Column>
            <Column id="qty">Qty</Column>
            <Column id="cycle">Cycle</Column>
            <Column id="net">Net</Column>
          </TableHeader>
          <TableBody items={cycles.map((row) => ({ ...row, id: String(row.item_id) }))}>
            {(row) => (
              <Row>
                <Cell>{row.name}</Cell>
                <Cell>{row.recipe_count}</Cell>
                <Cell>{row.median_qty == null ? "—" : Math.round(row.median_qty)}</Cell>
                <Cell>{row.cycle}</Cell>
                <Cell>{pct(row.net_margin_pct)}</Cell>
              </Row>
            )}
          </TableBody>
        </TableView>
      )}
      <Heading level={2}>All reagents</Heading>
      {tableRows.length === 0 ? (
        <Text>No raid-demand reagents for this house.</Text>
      ) : (
        <TableView aria-label="Raid demand reagents" styles={style({ width: "full" })}>
          <TableHeader>
            <Column id="name" isRowHeader>Item</Column>
            <Column id="signal">Signal</Column>
            <Column id="feeds">Crafts</Column>
            <Column id="price">Median</Column>
            <Column id="qty">Qty</Column>
            <Column id="reject">Book</Column>
          </TableHeader>
          <TableBody items={tableRows}>
            {(row) => (
              <Row>
                <Cell>{row.name}</Cell>
                <Cell>{row.signal}</Cell>
                <Cell>{row.recipe_count}</Cell>
                <Cell>{money(row.median_price)}</Cell>
                <Cell>{row.median_qty == null ? "—" : Math.round(row.median_qty)}</Cell>
                <Cell>{row.eligible ? row.cycle : (row.reject || "—")}</Cell>
              </Row>
            )}
          </TableBody>
        </TableView>
      )}
      <Disclosure>
        <DisclosureTitle>Recipes ({report.recipes.length})</DisclosureTitle>
        <DisclosurePanel>
          <div className={stack}>
            {report.recipes.map((recipe) => (
              <Text key={recipe.spell_id}>
                <strong>{recipe.name}</strong> ({recipe.tier}): {recipe.reagents.map((mat) => `${mat.qty}× ${mat.name}`).join(", ")}
              </Text>
            ))}
            {watched.length ? (
              <Text>Watched (deep book): {watched.map((row) => row.name).join(", ")}.</Text>
            ) : null}
            <Text>{report.caveat}</Text>
          </div>
        </DisclosurePanel>
      </Disclosure>
    </div>
  );
}

export function Explorer({ bundle }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bundle.items
      .filter((item) => !q || item.name.toLowerCase().includes(q) || String(item.id) === q)
      .sort((a, b) => (b.score || 0) - (a.score || 0) || (b.median_qty || 0) - (a.median_qty || 0))
      .slice(0, 80)
      .map((item) => ({ ...item, id: String(item.id) }));
  }, [bundle, query]);
  const item = rows.find((row) => row.id === selected) || bundle.items.find((row) => String(row.id) === selected);
  const series = selected ? bundle.series[selected] : null;
  return (
    <div className={stack}>
      <Heading level={1}>Explorer</Heading>
      <SearchField label="Search" placeholder="linen, lotus, runecloth" value={query} onChange={setQuery} />
      <Text>{bundle.summary.label} · {rows.length} shown</Text>
      <div className={split}>
        <div className={grow}>
          <TableView
            aria-label="Items"
            selectionMode="single"
            selectionStyle="highlight"
            selectedKeys={selected ? [selected] : []}
            onSelectionChange={(keys) => setSelected([...keys][0] ? String([...keys][0]) : null)}
            styles={style({ width: "full", height: 480 })}
          >
            <TableHeader>
              <Column id="name" isRowHeader>Item</Column>
              <Column id="price">Median</Column>
              <Column id="qty">Qty</Column>
              <Column id="cycle">Cycle</Column>
            </TableHeader>
            <TableBody items={rows}>
              {(row) => (
                <Row>
                  <Cell>{row.name}</Cell>
                  <Cell>{money(row.median_price)}</Cell>
                  <Cell>{row.median_qty == null ? "—" : Math.round(row.median_qty)}</Cell>
                  <Cell>{row.eligible ? row.cycle : row.reject}</Cell>
                </Row>
              )}
            </TableBody>
          </TableView>
        </div>
        <section className={panel} style={{ flex: "1 1 320px" }}>
          {item ? (
            <>
              <Heading level={3}>{item.name}</Heading>
              <Text>{item.class} · {item.subclass} · id {item.id} · stack {item.stack} · vendor {money(item.vendor)}</Text>
              <Facts pairs={[
                ["Median", money(item.median_price)],
                ["Listed", item.median_qty == null ? "n/a" : Math.round(item.median_qty)],
                ["Share of slots", pct(item.listing_freq)],
                ["6h volatility", item.volatility == null ? "n/a" : item.volatility],
                ["Cycle", item.cycle ? `${item.cheap} → ${item.expensive}` : item.reject],
                ["Net margin", pct(item.net_margin_pct)],
                ["Score", item.score ? item.score.toFixed(2) : "—"],
              ]} />
              {series ? <PriceChart series={series} /> : <Text>No chart sample for this item. The median above still comes from the 6-hour slots.</Text>}
            </>
          ) : <Text>Pick an item.</Text>}
        </section>
      </div>
    </div>
  );
}
