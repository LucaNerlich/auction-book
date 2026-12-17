import { useEffect, useState } from "react";
import { loadJson, loadMarket } from "./data.js";
import { Alert, Loader, ThemeContext } from "./ui.jsx";
import { Explorer, Flips, MoneyPlays, Overview, Playbook, RaidDemand, Seasonal } from "./views.jsx";
import "./theme.css";

const VIEWS = [
  ["playbook", "Playbook", "tips"],
  ["plays", "Plays", "creative"],
  ["flips", "Top 10", "score"],
  ["seasonal", "Seasonal", "events"],
  ["raid", "Raid", "crafts"],
  ["overview", "Overview", "pulse"],
  ["explorer", "Explorer", "items"],
];

/** EU PvE (Normal) Alliance — always the default house. */
const DEFAULT_MARKET = "eu-normal-alliance";

function readView() {
  const name = (location.hash.replace("#/", "") || "playbook").split("?")[0];
  return VIEWS.some(([id]) => id === name) ? name : "playbook";
}

function readTheme() {
  const stored = localStorage.getItem("auctionbook-theme");
  if (stored === "light" || stored === "dark") return stored;
  // Desk defaults dark; light remains a first-class toggle.
  return "dark";
}

export default function App() {
  const [book, setBook] = useState(null);
  const [error, setError] = useState(null);
  const [view, setView] = useState(readView);
  const [market, setMarket] = useState(DEFAULT_MARKET);
  const [bundle, setBundle] = useState(null);
  const [marketError, setMarketError] = useState(null);
  const [scan, setScan] = useState(null);
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("auctionbook-theme", theme);
  }, [theme]);

  useEffect(() => {
    let cancel = false;
    Promise.all([
      loadJson("./data/meta.json"),
      loadJson("./data/playbook.json"),
      loadJson("./data/seasonal.json"),
      loadJson("./data/top10.json"),
      loadJson("./data/raid_demand.json"),
      loadJson("./data/plays.json"),
    ]).then(([meta, playbook, seasonal, top10, raid, plays]) => {
      if (cancel) return;
      const ranked = [...meta.markets].sort((a, b) => b.listed_gold_last - a.listed_gold_last);
      setBook({ meta, playbook, seasonal, top10, raid, plays, markets: ranked });
      const hasDefault = meta.markets.some((item) => item.key === DEFAULT_MARKET);
      setMarket(hasDefault ? DEFAULT_MARKET : ranked[0]?.key || DEFAULT_MARKET);
    }).catch((err) => {
      if (!cancel) setError(err.message);
    });
    loadJson("./data/scan.json").then((next) => {
      if (!cancel) setScan(next);
    }).catch(() => {
      if (!cancel) setScan(null);
    });
    return () => { cancel = true; };
  }, []);

  useEffect(() => {
    const onHash = () => setView(readView());
    window.addEventListener("hashchange", onHash);
    if (!location.hash) location.hash = "#/playbook";
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!market) return undefined;
    let cancel = false;
    setBundle(null);
    setMarketError(null);
    loadMarket(market).then((next) => {
      if (!cancel) setBundle(next);
    }).catch((err) => {
      if (!cancel) setMarketError(err.message);
    });
    return () => { cancel = true; };
  }, [market]);

  const choose = (key) => {
    const next = String(key);
    if (location.hash !== `#/${next}`) location.hash = `#/${next}`;
    setView(next);
  };

  return (
    <ThemeContext.Provider value={theme}>
    <div className="shell" data-theme={theme}>
      <div className="layout">
        <aside className="rail" aria-label="AuctionBook navigation">
          <div className="brand">
            <p className="brand-mark">
              <span className="brand-auction">Auction</span>
              <span className="brand-book">Book</span>
            </p>
            <p className="brand-sub">Flip desk</p>
          </div>

          <div className="rail-block">
            <label className="rail-label" htmlFor="house">House</label>
            <select
              id="house"
              className="house-select"
              value={market}
              onChange={(event) => setMarket(event.target.value)}
              disabled={!book}
            >
              {(book?.markets || [{ key: DEFAULT_MARKET, label: "EU · Normal · Alliance" }]).map((item) => (
                <option key={item.key} value={item.key}>{item.label}</option>
              ))}
            </select>
          </div>

          <nav className="nav" aria-label="Views">
            {VIEWS.map(([id, label, hint]) => (
              <button
                key={id}
                type="button"
                className="nav-btn"
                aria-current={view === id ? "page" : undefined}
                onClick={() => choose(id)}
              >
                {label}
                <small>{hint}</small>
              </button>
            ))}
          </nav>

          <div className="rail-foot">
            <button
              type="button"
              className="theme-toggle"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? "Light desk" : "Dark desk"}
            </button>
          </div>
        </aside>

        <main className="main">
          {error ? (
            <Alert tone="bad" title="Could not read the book">{error}</Alert>
          ) : null}
          {!book && !error ? <Loader label="Opening the book…" /> : null}
          {book ? (
            <>
              {view === "playbook" ? <Playbook book={book.playbook} market={market} scan={scan} /> : null}
              {view === "plays" ? <MoneyPlays report={book.plays} market={market} /> : null}
              {view === "flips" ? <Flips rows={book.top10} market={market} scan={scan} /> : null}
              {view === "seasonal" ? (
                <Seasonal report={book.seasonal} coverage={book.meta.coverage} market={market} />
              ) : null}
              {view === "raid" ? <RaidDemand report={book.raid} market={market} scan={scan} /> : null}
              {view === "overview" ? (
                marketError ? (
                  <Alert tone="bad" title="House">{marketError}</Alert>
                ) : bundle ? (
                  <Overview summary={bundle.summary} coverage={book.meta.coverage} />
                ) : (
                  <Loader label="Loading house…" />
                )
              ) : null}
              {view === "explorer" ? (
                marketError ? (
                  <Alert tone="bad" title="House">{marketError}</Alert>
                ) : bundle ? (
                  <Explorer bundle={bundle} />
                ) : (
                  <Loader label="Loading house…" />
                )
              ) : null}
            </>
          ) : null}
        </main>
      </div>
    </div>
    </ThemeContext.Provider>
  );
}
