export async function loadJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} ${response.status}`);
  return response.json();
}

const cache = new Map();

export function loadMarket(key) {
  if (!cache.has(key)) {
    cache.set(
      key,
      Promise.all([
        loadJson(`./data/m/${key}/summary.json`),
        loadJson(`./data/m/${key}/items.json`),
        loadJson(`./data/m/${key}/series.json`),
      ]).then(([summary, items, series]) => ({ summary, items, series })),
    );
  }
  return cache.get(key);
}
