import { useMemo, useState } from "react";
import { BarChart, LineChart, PriceChart } from "./charts.jsx";
import { money, pct } from "./format.js";
import { listingFor, scanAdvice } from "./scan.js";
import {
  Alert,
  Details,
  Metrics,
  Pill,
  Pulse,
  actionVerb,
  confidenceTone,
  raidTone,
} from "./ui.jsx";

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

function PlayAction({ play, scan }) {
  const lot = `${play.size} (${play.bag_slots} ${play.bag_slots === 1 ? "stack" : "stacks"})`;
  const live = scanAdvice(play, scan);
  const listing = live ? listingFor(scan, play.item_id) : null;
  const verb = actionVerb(play, live);
  return (
    <article className="action">
      <div className={`action-verb ${verb.cls}`}>{verb.label}</div>
      <div className="action-body">
        <h3 className="action-title">
          <span className="action-name">{play.name}</span>
          <Pill tone={confidenceTone(play.confidence)}>{play.confidence}</Pill>
          <Pill tone={play.actionable ? "ok" : "bad"}>{play.actionable ? "do this" : "skip"}</Pill>
        </h3>
        <p className="action-line">{tipAction(play, scan)}</p>
        <p className="action-meta">
          {play.market_label} · {play.cycle} · {play.buy_window} → {play.sell_window}
        </p>
        <Metrics pairs={[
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
        <Details summary="Risks">
          {play.risks.map((line) => <span key={line}>{line}</span>)}
        </Details>
        {play.series ? (
          <div className="chart-slot">
            <PriceChart series={play.series} />
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function Playbook({ book, market, scan }) {
  const plays = book.plays.filter((play) => play.market_key === market);
  const also = (book.also_actionable || []).filter((play) => play.market_key === market);
  const scanForHouse = scan && scan.house === market ? scan : null;
  return (
    <div className="view">
      <header className="view-head">
        <h1 className="view-title">Playbook</h1>
        <p className="view-lede">Cycles that clear deposit on this house. Act on the verb.</p>
      </header>
      {scanForHouse ? (
        <Alert tone={scanForHouse.partial ? "warn" : "ok"} title="Addon browse">
          {scanForHouse.n.toLocaleString()} listings · {scanForHouse.label}
          {scanForHouse.partial ? " (partial)" : ""}. Cheapest listing ≠ book 15% median.
        </Alert>
      ) : scan ? (
        <Alert tone="info" title="Addon browse is another house">
          Loaded {scan.house}. Switch House for live buy signals.
        </Alert>
      ) : null}
      <section className="section">
        <h2 className="section-title">Cycles</h2>
        {plays.length === 0 ? (
          <p className="empty">No cycles for this house.</p>
        ) : (
          <div className="stack">
            {plays.map((play) => (
              <PlayAction key={play.item_id} play={play} scan={scanForHouse} />
            ))}
          </div>
        )}
      </section>
      {also.length ? (
        <section className="section">
          <h2 className="section-title">Also clears deposit</h2>
          <div className="stack">
            {also.map((play) => (
              <PlayAction key={`extra-${play.item_id}`} play={play} scan={scanForHouse} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** Map a Top 10 row onto the play shape scanAdvice / actionVerb expect. */
function flipAsPlay(row) {
  return {
    ...row,
    actionable: true,
    buy_price: row.buy_now,
    sell_price: row.sell_now,
    buy_window: row.cheap_label,
    sell_window: row.expensive_label,
  };
}

/** Same live browse verbs as Playbook, with Top 10 copy. */
function flipAction(row, scan) {
  const plan = `BUY ≤ ${money(row.buy_now)} during ${row.cheap_label}. LIST at ${money(row.sell_now)} during ${row.expensive_label}.`;
  const live = scanAdvice(flipAsPlay(row), scan);
  if (live?.verdict === "buy") {
    return `Best choice now: BUY ≤ ${money(row.buy_now)}. Then LIST at ${money(row.sell_now)} during ${row.expensive_label}.`;
  }
  if (live?.verdict === "at_sell") {
    return `Best choice now: DO NOT BUY. Wait for ${row.cheap_label}, then ${plan}`;
  }
  if (live?.verdict === "wait") {
    return `Best choice: WAIT for ${row.cheap_label}, then ${plan}`;
  }
  return `Best choice: ${plan}`;
}

export function Flips({ rows, market, scan }) {
  const houseRows = rows.filter((row) => row.market_key === market);
  const scanForHouse = scan && scan.house === market ? scan : null;
  return (
    <div className="view">
      <header className="view-head">
        <h1 className="view-title">Top 10</h1>
        <p className="view-lede">Highest-scoring flips for this house. Verb follows browse when loaded.</p>
      </header>
      {scanForHouse ? (
        <Alert tone={scanForHouse.partial ? "warn" : "ok"} title="Addon browse">
          {scanForHouse.n.toLocaleString()} listings · {scanForHouse.label}
          {scanForHouse.partial ? " (partial)" : ""}. Cheapest listing ≠ book 15% median.
        </Alert>
      ) : scan ? (
        <Alert tone="info" title="Addon browse is another house">
          Loaded {scan.house}. Switch House for live buy signals.
        </Alert>
      ) : null}
      {houseRows.length === 0 ? (
        <p className="empty">No flips for this house.</p>
      ) : (
        <div className="stack">
          {houseRows.map((row) => {
            const labels = row.cycle === "weekly"
              ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
              : ["01–07", "07–13", "13–19", "19–01"];
            const phase = (row.cycle === "weekly" ? row.profile_week : row.profile_day).map((value) =>
              value == null ? null : value / 10000
            );
            const play = flipAsPlay(row);
            const live = scanAdvice(play, scanForHouse);
            const listing = live ? listingFor(scanForHouse, row.item_id) : null;
            const verb = actionVerb(play, live);
            return (
              <article className="action" key={row.item_id}>
                <div className={`action-verb ${verb.cls}`}>{verb.label}</div>
                <div className="action-body">
                  <h3 className="action-title"><span className="action-name">#{row.rank} {row.name}</span></h3>
                  <p className="action-line">{flipAction(row, scanForHouse)}</p>
                  <p className="action-meta">{row.market_label} · {row.class_name}</p>
                  <Metrics pairs={[
                    ["Buy ≤", `${row.cheap_label} · ${money(row.buy_now)}`],
                    ["List at", `${row.expensive_label} · ${money(row.sell_now)}`],
                    ["Net margin", pct(row.net_margin_pct)],
                    ["Per item", money(row.net_copper)],
                    ["Score", `${row.score.toFixed(1)} g/wk`],
                    ["Cycle", row.cycle === "daily" ? "daily" : "weekly"],
                    ...(listing ? [["Browse cheapest", money(listing.min)], ["Browse qty", listing.qty]] : []),
                  ]} />
                  <div className="split">
                    {row.series ? <PriceChart series={row.series} height={200} /> : null}
                    <BarChart labels={labels} data={phase} height={200} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Seasonal({ report, coverage, market }) {
  const stockUp = report.stock_up.filter((row) => row.market_key === market);
  const measured = report.measured.filter((row) => row.market_key === market);
  return (
    <div className="view">
      <header className="view-head">
        <h1 className="view-title">Seasonal</h1>
        <p className="view-lede">
          File {coverage.first_label} → {coverage.last_label}. Buy/sell below follow this house.
        </p>
      </header>
      <section className="section">
        <h2 className="section-title">Stock-up</h2>
        {stockUp.length === 0 ? (
          <p className="empty">No holiday bump for this house.</p>
        ) : (
          <div className="stack">
            {stockUp.map((row) => (
              <article className="action" key={row.item_id}>
                <div className="action-verb buy">Stock</div>
                <div className="action-body">
                  <h3 className="action-title">
                    <span className="action-name">{row.name}</span>
                    <Pill tone={confidenceTone(row.confidence)}>{row.confidence}</Pill>
                  </h3>
                  <p className="action-line">
                    Best choice: BUY off-window at ≤ {money(row.buy_price)}. SELL during the event at {money(row.sell_price)}.
                  </p>
                  <p className="action-meta">
                    {row.event} · {row.market_label}{row.use ? ` · ${row.use}` : ""}
                  </p>
                  <Metrics pairs={[
                    ["Buy ≤", money(row.buy_price)],
                    ["Sell at", money(row.sell_price)],
                    ["Net after 5%", pct(row.net_margin_pct)],
                    ["Lot", row.lot],
                  ]} />
                  <p className="action-meta">When to buy: {row.buy_when}</p>
                  <p className="action-meta">When to sell: {row.sell_when}</p>
                  {row.series ? (
                    <div className="chart-slot">
                      <PriceChart series={row.series} />
                    </div>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="section">
        <h2 className="section-title">Measured</h2>
        {measured.length === 0 ? (
          <p className="empty">No measured materials for this house.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Event</th>
                  <th>Read</th>
                  <th>Buy</th>
                  <th>Sell</th>
                  <th>Net</th>
                  <th>Houses</th>
                </tr>
              </thead>
              <tbody>
                {measured.map((row) => (
                  <tr key={`${row.event_id}-${row.item_id}`}>
                    <td className="name">{row.name}</td>
                    <td>{row.event}</td>
                    <td>{row.status}{row.recommend ? " · stock" : ""}</td>
                    <td>{money(row.buy_price)}</td>
                    <td>{money(row.sell_price)}</td>
                    <td>{pct(row.net_margin_pct)}</td>
                    <td>{row.markets_spiked}/{row.markets_compared}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Details summary="Caveats">
        <span>{report.caveat}</span>
        <span>Outside this file: hypothesis only, no margin.</span>
      </Details>
    </div>
  );
}

const FUNNEL = ["ok", "unstable", "margin", "illiquid", "sparse", "no_cycle", "bop", "quest", "unknown"];

export function Overview({ summary, coverage }) {
  const funnel = summary.funnel;
  return (
    <div className="view">
      <header className="view-head">
        <h1 className="view-title">Overview</h1>
        <p className="view-lede">
          House pulse for {summary.label}: listed gold, the price index, and how many items clear flip gates.
        </p>
      </header>
      <p className="muted">
        Book covers {coverage.markets} houses · {coverage.unique_items.toLocaleString()} items · {coverage.first_label} → {coverage.last_label}
      </p>
      <Pulse pairs={[
        ["Listed gold", `${Math.round(summary.listed_gold_last).toLocaleString()}g`],
        ["Median listed gold", `${Math.round(summary.listed_gold_median).toLocaleString()}g`],
        ["Index", summary.index ? summary.index.value : "n/a"],
        ["Index, 24h", summary.index?.change_24h_pct == null ? "n/a" : `${summary.index.change_24h_pct}%`],
        ["Items on this house", summary.n_items.toLocaleString()],
        ["Cycles kept", funnel.ok ?? 0],
      ]} />
      <div className="split">
        <section className="pane">
          <h3 className="pane-title">Price index</h3>
          {summary.index ? (
            <LineChart
              labels={summary.index.series.map((point) => point[0] ? new Date(point[0] * 1000).toISOString().slice(5, 16).replace("T", " ") : "")}
              data={summary.index.series.map((point) => point[1])}
              label="Index"
            />
          ) : <p className="empty">No index for this house.</p>}
        </section>
        <section className="pane">
          <h3 className="pane-title">Listed gold by weekday</h3>
          <BarChart
            labels={summary.weekday_gold.map((row) => row.weekday.slice(0, 3))}
            data={summary.weekday_gold.map((row) => row.median_gold)}
            color="var(--chart-bar)"
          />
        </section>
      </div>
      <section className="section">
        <h2 className="section-title">Flip funnel</h2>
        <p className="view-lede">
          Where items fall out before a cycle is kept — sparse listings, thin margin, unstable prices, and the rest.
        </p>
        <div className="pane">
          <BarChart
            labels={FUNNEL}
            data={FUNNEL.map((key) => funnel[key] || 0)}
            color="var(--chart-funnel)"
            height={200}
          />
        </div>
      </section>
    </div>
  );
}

const PLAY_KIND_ORDER = ["craft", "bundle", "scarcity", "timing", "trap"];

function playVerbClass(verb) {
  if (verb === "skip") return "skip";
  if (verb === "hold" || verb === "wait") return "wait";
  if (verb === "craft" || verb === "flip") return "buy";
  return "buy";
}

function playVerbLabel(play) {
  if (play.verb === "craft") return "Craft";
  if (play.verb === "flip") return "Flip";
  if (play.verb === "hold") return "Hold";
  if (play.verb === "skip") return "Skip";
  return "Buy";
}

export function MoneyPlays({ report, market }) {
  const rows = (report?.plays || []).filter((play) => play.market_key === market);
  const byKind = PLAY_KIND_ORDER.map((kind) => ({
    kind,
    plays: rows.filter((play) => play.kind === kind),
  })).filter((group) => group.plays.length);
  const labels = {
    craft: "Craft transform",
    bundle: "Bundled demand",
    scarcity: "Scarcity window",
    timing: "Sleep vs flip",
    trap: "Oversupply traps",
  };
  const ledes = {
    craft: "Buy reagents on the AH, craft, list the finished consumable.",
    bundle: "One thin shared mat unlocks several crafts. Spend it on the best edge first.",
    scarcity: "Raid reagents whose book looks thin versus craft demand.",
    timing: "Same cycle windows as the Playbook, sized by listing depth.",
    trap: "Recent listings look flooded and already crushed. Do not buy the fake discount.",
  };
  return (
    <div className="view">
      <header className="view-head">
        <h1 className="view-title">Plays</h1>
        <p className="view-lede">
          Creative gold routes for this house: craft transforms, scarcity, timing, and traps to skip.
        </p>
      </header>
      {byKind.length === 0 ? (
        <p className="empty">No creative plays for this house in the current book.</p>
      ) : (
        byKind.map((group) => (
          <section className="section" key={group.kind}>
            <h2 className="section-title">{labels[group.kind] || group.kind}</h2>
            <p className="view-lede">{ledes[group.kind]}</p>
            <div className="stack">
              {group.plays.map((play) => (
                <article className="action" key={`${play.kind}-${play.item_id}-${play.rank}`}>
                  <div className={`action-verb ${playVerbClass(play.verb)}`}>{playVerbLabel(play)}</div>
                  <div className="action-body">
                    <h3 className="action-title">
                      <span className="action-name">{play.title || play.name}</span>
                      <Pill tone={confidenceTone(play.confidence)}>{play.confidence}</Pill>
                      <Pill tone={play.actionable ? "ok" : "bad"}>{play.actionable ? "do this" : "skip"}</Pill>
                    </h3>
                    <p className="action-line">{play.action}</p>
                    <p className="action-meta">{play.why}</p>
                    <Metrics pairs={[
                      ...(play.buy_price != null ? [["Buy ≤", money(play.buy_price)]] : []),
                      ...(play.sell_price != null ? [["List at", money(play.sell_price)]] : []),
                      ...(play.profit != null ? [["Edge", money(play.profit)]] : []),
                      ...(play.capital != null ? [["Capital", money(play.capital)]] : []),
                      ...(play.lot != null ? [["Lot", play.lot]] : []),
                      ...(play.median_qty != null ? [["Listed qty", Math.round(play.median_qty)]] : []),
                      ...(play.recent_qty != null ? [["Recent qty", Math.round(play.recent_qty)]] : []),
                      ...(play.timing ? [["Timing", play.timing === "flip_tonight" ? "flip tonight" : "sleep on it"]] : []),
                      ...(play.feeds?.length ? [["Feeds", play.feeds.length]] : []),
                    ]} />
                    {play.reagents?.length ? (
                      <p className="action-meta">
                        Mats: {play.reagents.map((mat) => `${mat.qty}× ${mat.name}`).join(", ")}
                      </p>
                    ) : null}
                    {play.feeds?.length ? (
                      <p className="action-meta">Crafts: {play.feeds.join(", ")}</p>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
      {report?.caveat ? (
        <Details summary="Caveats">
          <span>{report.caveat}</span>
        </Details>
      ) : null}
    </div>
  );
}

export function RaidDemand({ report, market, scan }) {
  const ingredients = report.ingredients.filter((row) => row.market_key === market);
  const thin = ingredients.filter((row) => row.signal === "thin_vs_demand");
  const cycles = ingredients.filter((row) => row.signal === "cycle_ok");
  const watched = ingredients.filter((row) => row.signal === "watched");
  const tips = (report.suggestions || []).filter((row) => row.play.market_key === market);
  const actionable = tips.filter((row) => row.play.actionable);
  const scanForHouse = scan && scan.house === market ? scan : null;
  return (
    <div className="view">
      <header className="view-head">
        <h1 className="view-title">Raid</h1>
        <p className="view-lede">
          {report.profession} · {report.recipe_count} crafts · {actionable.length}/{tips.length} tips clear deposit on this house.
        </p>
      </header>
      <section className="section">
        <h2 className="section-title">Buy / sell tips</h2>
        {tips.length === 0 ? (
          <p className="empty">No raid flip tips for this house.</p>
        ) : (
          <div className="stack">
            {tips.map((row) => (
              <div key={`${row.role}-${row.play.item_id}`} className="stack">
                <p className="action-meta">
                  <Pill tone={row.role === "ingredient" ? "info" : "warn"}>{row.role}</Pill>
                  {" "}
                  {row.role === "ingredient" ? `feeds ${row.recipe_count}` : "finished"}
                  {row.signal ? ` · ${row.signal}` : ""}
                </p>
                <PlayAction play={row.play} scan={scanForHouse} />
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="section">
        <h2 className="section-title">Thin vs demand</h2>
        {thin.length === 0 ? (
          <p className="empty">No thin reagents on this house.</p>
        ) : (
          <div className="stack">
            {thin.map((row) => (
              <article className="action" key={row.item_id}>
                <div className="action-verb wait">Thin</div>
                <div className="action-body">
                  <h3 className="action-title">
                    <span className="action-name">{row.name}</span>
                    <Pill tone={raidTone(row.signal)}>{row.signal}</Pill>
                  </h3>
                  <p className="action-meta">
                    {row.market_label} · feeds {row.recipe_count} · demand {row.demand_units}
                  </p>
                  <Metrics pairs={[
                    ["Median", money(row.median_price)],
                    ["Listed qty", row.median_qty == null ? "n/a" : Math.round(row.median_qty)],
                    ["Coverage", row.coverage_ratio == null ? "n/a" : row.coverage_ratio],
                    ["Cycle", row.eligible && row.cycle ? `${row.cheap} → ${row.expensive}` : (row.reject || "—")],
                    ["Net margin", pct(row.net_margin_pct)],
                  ]} />
                  <p className="action-meta">Feeds: {row.feeds.join(", ")}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="section">
        <h2 className="section-title">Already a cycle</h2>
        {cycles.length === 0 ? (
          <p className="empty">No demand reagents clear flip gates here.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Crafts</th>
                  <th>Qty</th>
                  <th>Cycle</th>
                  <th>Net</th>
                </tr>
              </thead>
              <tbody>
                {cycles.map((row) => (
                  <tr key={row.item_id}>
                    <td className="name">{row.name}</td>
                    <td>{row.recipe_count}</td>
                    <td>{row.median_qty == null ? "—" : Math.round(row.median_qty)}</td>
                    <td>{row.cycle}</td>
                    <td>{pct(row.net_margin_pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="section">
        <h2 className="section-title">All reagents</h2>
        {ingredients.length === 0 ? (
          <p className="empty">No raid-demand reagents for this house.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Signal</th>
                  <th>Crafts</th>
                  <th>Median</th>
                  <th>Qty</th>
                  <th>Book</th>
                </tr>
              </thead>
              <tbody>
                {ingredients.map((row) => (
                  <tr key={row.item_id}>
                    <td className="name">{row.name}</td>
                    <td>{row.signal}</td>
                    <td>{row.recipe_count}</td>
                    <td>{money(row.median_price)}</td>
                    <td>{row.median_qty == null ? "—" : Math.round(row.median_qty)}</td>
                    <td>{row.eligible ? row.cycle : (row.reject || "—")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Details summary={`Recipes (${report.recipes.length})`}>
        {report.recipes.map((recipe) => (
          <span key={recipe.spell_id}>
            <strong>{recipe.name}</strong> ({recipe.tier}): {recipe.reagents.map((mat) => `${mat.qty}× ${mat.name}`).join(", ")}
          </span>
        ))}
        {watched.length ? (
          <span>Watched (deep book): {watched.map((row) => row.name).join(", ")}.</span>
        ) : null}
        <span>{report.caveat}</span>
      </Details>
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
      .slice(0, 80);
  }, [bundle, query]);
  const item = rows.find((row) => String(row.id) === selected) || bundle.items.find((row) => String(row.id) === selected);
  const series = selected ? bundle.series[selected] : null;
  return (
    <div className="view">
      <header className="view-head">
        <h1 className="view-title">Explorer</h1>
        <p className="view-lede">{bundle.summary.label} · {rows.length} shown</p>
      </header>
      <label className="rail-label" htmlFor="explorer-search">Search</label>
      <input
        id="explorer-search"
        className="search-input"
        type="search"
        placeholder="linen, lotus, runecloth"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        style={{ maxWidth: 360, marginBottom: "1rem" }}
      />
      <div className="explorer">
        <div className="table-wrap" style={{ maxHeight: 480 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Median</th>
                <th>Qty</th>
                <th>Cycle</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  data-selectable
                  aria-selected={selected === String(row.id)}
                  onClick={() => setSelected(String(row.id))}
                >
                  <td className="name">{row.name}</td>
                  <td>{money(row.median_price)}</td>
                  <td>{row.median_qty == null ? "—" : Math.round(row.median_qty)}</td>
                  <td>{row.eligible ? row.cycle : row.reject}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <aside className="explorer-detail">
          {item ? (
            <>
              <h3 className="action-title"><span className="action-name">{item.name}</span></h3>
              <p className="action-meta">
                {item.class} · {item.subclass} · id {item.id} · stack {item.stack} · vendor {money(item.vendor)}
              </p>
              <Metrics pairs={[
                ["Median", money(item.median_price)],
                ["Listed", item.median_qty == null ? "n/a" : Math.round(item.median_qty)],
                ["Share of slots", pct(item.listing_freq)],
                ["6h volatility", item.volatility == null ? "n/a" : item.volatility],
                ["Cycle", item.cycle ? `${item.cheap} → ${item.expensive}` : item.reject],
                ["Net margin", pct(item.net_margin_pct)],
                ["Score", item.score ? item.score.toFixed(2) : "—"],
              ]} />
              {series ? (
                <div className="chart-slot">
                  <PriceChart series={series} />
                </div>
              ) : (
                <p className="empty">No chart sample for this item. The median above still comes from the 6-hour slots.</p>
              )}
            </>
          ) : (
            <p className="empty">Pick an item.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
