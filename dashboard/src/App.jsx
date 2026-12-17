import { useEffect, useState } from "react";
import {
  Content,
  Heading,
  InlineAlert,
  Picker,
  PickerItem,
  ProgressCircle,
  Provider,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
} from "@react-spectrum/s2";
import "@react-spectrum/s2/page.css";
import { style } from "@react-spectrum/s2/style" with { type: "macro" };
import { loadJson, loadMarket } from "./data.js";
import { Explorer, Flips, Overview, Playbook, RaidDemand, Seasonal } from "./views.jsx";

const VIEWS = [
  ["playbook", "Playbook"],
  ["flips", "Top 10"],
  ["seasonal", "Seasonal"],
  ["raid", "Raid"],
  ["overview", "Overview"],
  ["explorer", "Explorer"],
];

const page = style({
  display: "flex",
  flexDirection: "column",
  gap: 16,
  padding: 24,
  minHeight: "100vh",
  // Provider paints a dark/light surface but does not set text color. Without a
  // theme token, Heading/Text inherit the browser default (near-black) and go
  // unreadable on the dark header/page.
  color: "body",
});
const bar = style({
  display: "flex",
  flexWrap: "wrap",
  gap: 16,
  alignItems: "end",
  justifyContent: "space-between",
});
const brand = style({
  display: "flex",
  flexDirection: "column",
  gap: 4,
});

/** EU PvE (Normal) Alliance — always the default house. */
const DEFAULT_MARKET = "eu-normal-alliance";

function readView() {
  const name = (location.hash.replace("#/", "") || "playbook").split("?")[0];
  return VIEWS.some(([id]) => id === name) ? name : "playbook";
}

export default function App() {
  const [book, setBook] = useState(null);
  const [error, setError] = useState(null);
  const [view, setView] = useState(readView);
  const [market, setMarket] = useState(DEFAULT_MARKET);
  const [bundle, setBundle] = useState(null);
  const [marketError, setMarketError] = useState(null);
  const [scan, setScan] = useState(null);

  useEffect(() => {
    let cancel = false;
    Promise.all([
      loadJson("./data/meta.json"),
      loadJson("./data/playbook.json"),
      loadJson("./data/seasonal.json"),
      loadJson("./data/top10.json"),
      loadJson("./data/raid_demand.json"),
    ]).then(([meta, playbook, seasonal, top10, raid]) => {
      if (cancel) return;
      const ranked = [...meta.markets].sort((a, b) => b.listed_gold_last - a.listed_gold_last);
      setBook({ meta, playbook, seasonal, top10, raid, markets: ranked });
      // Keep EU PvE Alliance unless that key is missing from the book.
      const hasDefault = meta.markets.some((item) => item.key === DEFAULT_MARKET);
      setMarket(hasDefault ? DEFAULT_MARKET : ranked[0]?.key || DEFAULT_MARKET);
    }).catch((err) => {
      if (!cancel) setError(err.message);
    });
    // Optional local addon browse (npm run import-scan). Missing file is fine.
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
    <Provider colorScheme="dark" background="base" locale="en-US">
      <div className={page}>
        {error ? (
          <InlineAlert variant="negative">
            <Heading>Could not read the book</Heading>
            <Content>{error}</Content>
          </InlineAlert>
        ) : null}
        {!book && !error ? <ProgressCircle aria-label="Loading" isIndeterminate /> : null}
        {book ? (
          <>
            <div className={bar}>
              <div className={brand}>
                <Heading level={2}>Goonberg</Heading>
                <Text>WoW Forever auction book</Text>
              </div>
              <Picker
                label="House"
                items={book.markets.map((item) => ({ id: item.key, name: item.label }))}
                selectedKey={market}
                onSelectionChange={(key) => setMarket(String(key))}
              >
                {(item) => <PickerItem>{item.name}</PickerItem>}
              </Picker>
            </div>
            <Tabs aria-label="Auction book" selectedKey={view} onSelectionChange={choose} density="compact">
              <TabList aria-label="Views">
                {VIEWS.map(([id, label]) => <Tab key={id} id={id}>{label}</Tab>)}
              </TabList>
              <TabPanel id="playbook">
                <Playbook book={book.playbook} market={market} scan={scan} />
              </TabPanel>
              <TabPanel id="flips">
                <Flips rows={book.top10} score={book.meta.coverage.score} market={market} />
              </TabPanel>
              <TabPanel id="seasonal">
                <Seasonal report={book.seasonal} coverage={book.meta.coverage} market={market} />
              </TabPanel>
              <TabPanel id="raid">
                <RaidDemand report={book.raid} market={market} scan={scan} />
              </TabPanel>
              <TabPanel id="overview">
                {marketError ? <InlineAlert variant="negative"><Heading>House</Heading><Content>{marketError}</Content></InlineAlert> : null}
                {bundle ? <Overview summary={bundle.summary} coverage={book.meta.coverage} /> : marketError ? null : <ProgressCircle aria-label="Loading house" isIndeterminate />}
              </TabPanel>
              <TabPanel id="explorer">
                {marketError ? <InlineAlert variant="negative"><Heading>House</Heading><Content>{marketError}</Content></InlineAlert> : null}
                {bundle ? <Explorer bundle={bundle} /> : marketError ? null : <ProgressCircle aria-label="Loading house" isIndeterminate />}
              </TabPanel>
            </Tabs>
          </>
        ) : null}
      </div>
    </Provider>
  );
}
