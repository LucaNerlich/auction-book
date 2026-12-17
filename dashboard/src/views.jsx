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
  StatusLight,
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
import { listingFor, scanAdvice, scanAlertVariant } from "./scan.js";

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

function PlayCard({ play, scan }) {
  const lot = `${play.size} (${play.bag_slots} ${play.bag_slots === 1 ? "stack" : "stacks"})`;
  const live = scanAdvice(play, scan);
  const listing = live ? listingFor(scan, play.item_id) : null;
  return (
    <section className={panel}>
      <div className={titleRow}>
        <Heading level={3}>{play.name}</Heading>
        <Badge variant={confidenceVariant(play.confidence)} fillStyle="subtle">{play.confidence}</Badge>
      </div>
      <Text>{play.market_label} · {play.cycle} · rank {play.rank}</Text>
      <Text>{play.text}</Text>
      <Facts pairs={[
        ["Buy at or below", money(play.buy_price)],
        ["List at", money(play.sell_price)],
        ["You receive", money(play.receive_price)],
        ["Window", `${play.buy_window} → ${play.sell_window}`],
        ["Lot", lot],
        ["Capital", money(play.capital)],
        ["After cut, before deposit", money(play.profit_cut_only)],
        [`After ${play.deposit_duration} deposit`, money(play.profit_after_deposit)],
        ["Do not list below", money(play.do_not_list_below)],
        ["Net margin", pct(play.net_margin_pct)],
        ["Reliability", play.reliability ?? "—"],
        ...(listing ? [["Your browse cheapest", money(listing.min)], ["Browse qty", listing.qty]] : []),
      ]} />
      {live ? (
        <InlineAlert variant={scanAlertVariant(live.verdict)}>
          <Heading>Your browse</Heading>
          <Content>{live.text}</Content>
        </InlineAlert>
      ) : null}
      <InlineAlert variant={play.actionable ? "notice" : "negative"}>
        <Heading>Goonberg snapshot</Heading>
        <Content>{play.snapshot_advice}</Content>
      </InlineAlert>
      <Text>{play.confidence_why}</Text>
      <Text>{play.storage}</Text>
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
      <Heading level={1}>Trading playbook</Heading>
      <Text>{book.intro}</Text>
      {scanForHouse ? (
        <InlineAlert variant={scanForHouse.partial ? "notice" : "positive"}>
          <Heading>Addon browse loaded</Heading>
          <Content>
            {scanForHouse.n.toLocaleString()} listings on {scanForHouse.house}
            {scanForHouse.partial ? " (partial)" : ""} · {scanForHouse.label}. Cheapest listing is not the book{"'"}s 15% median.
          </Content>
        </InlineAlert>
      ) : scan ? (
        <InlineAlert variant="informative">
          <Heading>Addon browse is for another house</Heading>
          <Content>
            Loaded {scan.house} ({scan.n.toLocaleString()} listings · {scan.label}). Switch the house picker to see live buy signals on matching tips.
          </Content>
        </InlineAlert>
      ) : null}
      <Disclosure>
        <DisclosureTitle>Assumptions behind every tip</DisclosureTitle>
        <DisclosurePanel>
          <div className={stack}>
            {book.assumptions.map((line) => <Text key={line}>{line}</Text>)}
          </div>
        </DisclosurePanel>
      </Disclosure>
      <div className={split}>
        {book.structural.map((line) => (
          <div key={line} className={panel} style={{ flex: "1 1 280px" }}>
            <Text>{line}</Text>
          </div>
        ))}
      </div>
      <Heading level={2}>Cycles on this house</Heading>
      {plays.length === 0 ? (
        <Text>No playbook cycles were kept for the house selected above.</Text>
      ) : plays.map((play) => <PlayCard key={play.item_id} play={play} scan={scanForHouse} />)}
      {also.length ? (
        <>
          <Heading level={2}>More cycles that survive the deposit</Heading>
          {also.map((play) => <PlayCard key={`extra-${play.item_id}`} play={play} scan={scanForHouse} />)}
        </>
      ) : null}
    </div>
  );
}

export function Flips({ rows, score, market }) {
  const houseRows = rows.filter((row) => row.market_key === market);
  return (
    <div className={stack}>
      <Heading level={1}>Top flips</Heading>
      <Text>
        Items whose best score landed on the house selected above. The score is expected gold per week after the 5% cut, scaled by how well the same shape showed up again. {score}
      </Text>
      {houseRows.length === 0 ? (
        <Text>No top flips were kept for the house selected above.</Text>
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
            <Text>{row.market_label} · {row.class_name} · id {row.item_id}</Text>
            <Facts pairs={[
              ["Cheap", `${row.cheap_label} · ${money(row.buy_now)}`],
              ["Expensive", `${row.expensive_label} · ${money(row.sell_now)}`],
              ["Net margin", pct(row.net_margin_pct)],
              ["Per item", money(row.net_copper)],
              ["Median listed", Math.round(row.median_qty)],
              ["Listed share of slots", pct(row.listing_freq)],
              ["Score", `${row.score.toFixed(1)} g/wk`],
              ["Reliability", row.reliability],
              ["Cycle", row.cycle === "daily" ? "every day" : "weekly"],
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
  const absent = report.events.filter((event) => !event.in_calendar);
  const quiet = report.events.filter((event) => event.in_calendar && !["darkmoon", "winter-veil", "lunar", "love"].includes(event.id));
  const stockUp = report.stock_up.filter((row) => row.market_key === market);
  const measuredRows = report.measured.filter((row) => row.market_key === market);
  const measured = measuredRows.map((row) => ({ ...row, id: `${row.event_id}-${row.item_id}` }));
  return (
    <div className={stack}>
      <Heading level={1}>Seasonal stock-up</Heading>
      <Text>
        {report.caveat} The price file runs {coverage.first_label} to {coverage.last_label}. Anything outside that is a hypothesis, and a hypothesis has no margin. Stock-up and measured rows below follow the house selected above.
      </Text>
      <Heading level={2}>Backed by this file</Heading>
      {stockUp.length === 0 ? (
        <Text>No holiday material cleared a bump for the house selected above.</Text>
      ) : stockUp.map((row) => (
        <section key={row.item_id} className={panel}>
          <div className={titleRow}>
            <Heading level={3}>{row.name}</Heading>
            <Badge variant={confidenceVariant(row.confidence)} fillStyle="subtle">{row.confidence}</Badge>
          </div>
          <Text>{row.event} · {row.market_label} · {row.role}</Text>
          <Text>{row.use}</Text>
          <Facts pairs={[
            ["Off-window", money(row.buy_price)],
            ["During the event", money(row.sell_price)],
            ["Before", money(row.early_price)],
            ["After", money(row.late_price)],
            ["Net after 5%", pct(row.net_margin_pct)],
            ["Lot", row.lot],
          ]} />
          <Text><strong>Buy.</strong> {row.buy_when}</Text>
          <Text><strong>Sell.</strong> {row.sell_when}</Text>
          <Text>{row.storage} {row.hold}</Text>
          <Text>{row.text}</Text>
          {row.series ? <PriceChart series={row.series} /> : null}
        </section>
      ))}
      <Heading level={2}>Measured materials on this house</Heading>
      {measured.length === 0 ? (
        <Text>No measured holiday materials for the house selected above.</Text>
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
        <DisclosureTitle>Notes on each measured item</DisclosureTitle>
        <DisclosurePanel>
          <div className={stack}>
            {measuredRows.map((row) => (
              <Text key={`${row.event_id}-${row.item_id}`}>
                <strong>{row.name}.</strong> {row.text} {row.storage || ""} {row.hold || ""}
              </Text>
            ))}
          </div>
        </DisclosurePanel>
      </Disclosure>
      <Heading level={2}>Outside this file</Heading>
      <div className={split}>
        {report.hypotheses.map((row) => (
          <section key={row.item_id} className={panel} style={{ flex: "1 1 280px" }}>
            <div className={titleRow}>
              <Heading level={3}>{row.name}</Heading>
              <Badge variant="informative" fillStyle="subtle">hypothesis</Badge>
            </div>
            <Text>{row.event}</Text>
            <Text>{row.text}</Text>
            <StatusLight variant="informative">
              {row.off_season_price
                ? `December reference ${money(row.off_season_price)} on ${row.off_season_market}`
                : "Not listed in this file."}
            </StatusLight>
          </section>
        ))}
      </div>
      <Heading level={2}>On the calendar, with nothing to warehouse</Heading>
      <div className={split}>
        {quiet.map((event) => (
          <section key={event.id} className={panel} style={{ flex: "1 1 280px" }}>
            <Heading level={3}>{event.name}</Heading>
            <Text>{event.when}</Text>
            <Text>{event.note}</Text>
          </section>
        ))}
      </div>
      <Heading level={2}>Not on the WoW Forever calendar</Heading>
      <div className={split}>
        {absent.map((event) => (
          <section key={event.id} className={panel} style={{ flex: "1 1 280px" }}>
            <Heading level={3}>{event.name}</Heading>
            <Text>{event.when}</Text>
            <Text>{event.note}</Text>
          </section>
        ))}
      </div>
    </div>
  );
}

const FUNNEL = ["ok", "unstable", "margin", "illiquid", "sparse", "no_cycle", "bop", "quest", "unknown"];

export function Overview({ summary, coverage }) {
  const funnel = summary.funnel;
  return (
    <div className={stack}>
      <Heading level={1}>{summary.label}</Heading>
      <Text>
        {coverage.markets} houses, {coverage.unique_items.toLocaleString()} items, 6-hour slots from {coverage.first_label} to {coverage.last_label}. Snapshot {coverage.snapshot_utc}. Daily points on or before 2 Dec 12:00 UTC are stored and kept out of the cycles.
      </Text>
      <InlineAlert variant="notice">
        <Heading>The whole file</Heading>
        <Content>House stats below follow the header selector. Across every house in the file: {coverage.index_note}</Content>
      </InlineAlert>
      <Facts pairs={[
        ["Listed gold", `${Math.round(summary.listed_gold_last).toLocaleString()}g`],
        ["Median listed gold", `${Math.round(summary.listed_gold_median).toLocaleString()}g`],
        ["Index", summary.index ? summary.index.value : "n/a"],
        ["Index, 24h", summary.index?.change_24h_pct == null ? "n/a" : `${summary.index.change_24h_pct}%`],
        ["Items", summary.n_items.toLocaleString()],
        ["6-hour slots", summary.n_slots],
        ["Cycles kept", funnel.ok ?? 0],
      ]} />
      <div className={split}>
        <section className={panel} style={{ flex: "1 1 360px" }}>
          <Heading level={3}>Goonberg index</Heading>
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
      <Heading level={2}>Why items dropped out</Heading>
      <section className={panel}>
        <BarChart
          labels={FUNNEL}
          data={FUNNEL.map((key) => funnel[key] || 0)}
          color="#6eb0d4"
          height={200}
        />
        <Text>
          Quest items, bind-on-pickup, and items with no Forever item-table row never enter the score. Sparse means the item was not listed often enough across the 13 days. Illiquid means the median stack on the house was under 20. Unstable means the cheap hour and the expensive hour did not agree in both halves of the file.
        </Text>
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
      <Heading level={1}>Raid craft demand</Heading>
      <Text>
        {report.caveat} Recipes are {report.profession} crafts from Forever wago build {report.build} ({report.recipe_count} curated). Tips and rows below follow the house selected above.
      </Text>
      <Heading level={2}>Buy and sell tips</Heading>
      <Text>
        Same Playbook language: buy in the cheap window, list in the expensive window, 5% cut and deposit for the auction length that covers the sell bin. {actionable.length} of {tips.length} tip{tips.length === 1 ? "" : "s"} on this house still show a profit after deposit.
      </Text>
      {tips.length === 0 ? (
        <Text>No raid reagent or finished craft cleared the flip gates on this house.</Text>
      ) : tips.map((row) => (
        <div key={`${row.role}-${row.play.item_id}`} className={stack}>
          <Text>
            <Badge variant={row.role === "ingredient" ? "informative" : "notice"} fillStyle="subtle">{row.role}</Badge>
            {row.role === "ingredient" ? ` · feeds ${row.recipe_count} craft${row.recipe_count === 1 ? "" : "s"}` : " · finished consumable"}
            {row.signal ? ` · ${row.signal}` : ""}
          </Text>
          <PlayCard play={row.play} scan={scanForHouse} />
        </div>
      ))}
      <Heading level={2}>Thin versus recipe demand</Heading>
      {thin.length === 0 ? (
        <Text>No reagent on this house cleared the thin-book gate.</Text>
      ) : thin.map((row) => (
        <section key={row.item_id} className={panel}>
          <div className={titleRow}>
            <Heading level={3}>{row.name}</Heading>
            <Badge variant={raidSignalVariant(row.signal)} fillStyle="subtle">{row.signal}</Badge>
          </div>
          <Text>{row.market_label} · feeds {row.recipe_count} craft{row.recipe_count === 1 ? "" : "s"} · {row.demand_units} units if you craft one of each</Text>
          <Text>{row.why}</Text>
          <Facts pairs={[
            ["Median list", money(row.median_price)],
            ["Listed qty", row.median_qty == null ? "n/a" : Math.round(row.median_qty)],
            ["Coverage (qty / demand)", row.coverage_ratio == null ? "n/a" : row.coverage_ratio],
            ["Cycle", row.eligible && row.cycle ? `${row.cheap} → ${row.expensive}` : (row.reject || "—")],
            ["Net margin", pct(row.net_margin_pct)],
          ]} />
          <Text>Feeds: {row.feeds.join(", ")}</Text>
        </section>
      ))}
      <Heading level={2}>Already a cycle on this house</Heading>
      {cycles.length === 0 ? (
        <Text>No demand reagent also clears the flip gates here.</Text>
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
      <Heading level={2}>All demand reagents on this house</Heading>
      {tableRows.length === 0 ? (
        <Text>No raid-demand reagents for the house selected above.</Text>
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
        <DisclosureTitle>Curated recipes ({report.recipes.length})</DisclosureTitle>
        <DisclosurePanel>
          <div className={stack}>
            {report.recipes.map((recipe) => (
              <Text key={recipe.spell_id}>
                <strong>{recipe.name}</strong> ({recipe.tier}): {recipe.reagents.map((mat) => `${mat.qty}× ${mat.name}`).join(", ")}
              </Text>
            ))}
            {watched.length ? (
              <Text>
                Deep-book watched reagents on this house: {watched.map((row) => row.name).join(", ")}.
              </Text>
            ) : null}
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
      <Heading level={1}>Item explorer</Heading>
      <Text>{bundle.summary.label}. Search the items that posted at least once. Charts are kept for items that stayed listed and for the cycles.</Text>
      <SearchField label="Search" placeholder="linen, lotus, runecloth" value={query} onChange={setQuery} />
      <Text>{rows.length} shown</Text>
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
