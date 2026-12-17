import { money } from "./format.js";

export function clockInWindow(cycle, windowLabel, weekday, hour) {
  if (!windowLabel) return false;
  if (cycle === "weekly") return windowLabel === weekday;
  if (!String(windowLabel).includes(":")) return false;
  const start = Number(String(windowLabel).split(":")[0]);
  return ((Number(hour) - start) % 24 + 24) % 24 < 6;
}

export function listingFor(scan, itemId) {
  if (!scan?.prices) return null;
  return scan.prices[String(itemId)] || null;
}

export function scanAdvice(play, scan) {
  if (!scan || play.market_key !== scan.house) return null;
  const hit = listingFor(scan, play.item_id);
  const buy = play.buy_price;
  const sell = play.sell_price;
  const cheap = clockInWindow(play.cycle, play.buy_window, scan.weekday, scan.hour);
  const expensive = clockInWindow(play.cycle, play.sell_window, scan.weekday, scan.hour);
  const clock = cheap
    ? "The browse clock is inside the cheap window."
    : expensive
      ? "The browse clock is inside the sell window."
      : "The browse clock is between the two windows.";
  const when = scan.label;
  const note = "Cheapest listing is not the book's 15% median.";
  if (!hit || hit.min <= 0 || hit.qty <= 0) {
    return {
      verdict: "missing",
      text: `Your browse (${when}) does not have this item listed. ${clock} Wait for the buy window rather than chasing a missing price. ${note}`,
    };
  }
  if (hit.min <= buy * 1.02 && cheap) {
    return {
      verdict: "buy",
      text: `Your browse (${when}) is ${money(hit.min)}, at or under ${money(buy)}, and ${clock[0].toLowerCase()}${clock.slice(1)} That is a buy candidate. ${note}`,
    };
  }
  if (hit.min <= buy * 1.02) {
    return {
      verdict: "wait",
      text: `Your browse (${when}) is ${money(hit.min)}, at or under the buy, but ${clock[0].toLowerCase()}${clock.slice(1)} Wait for ${play.buy_window}. ${note}`,
    };
  }
  if (hit.min >= sell * 0.98) {
    return {
      verdict: "at_sell",
      text: `Your browse (${when}) is ${money(hit.min)}, already at the sell. Do not buy it here. ${clock} ${note}`,
    };
  }
  return {
    verdict: "between",
    text: `Your browse (${when}) is ${money(hit.min)}, between the buy and the sell. ${clock} No trade at that print. ${note}`,
  };
}

export function scanAlertVariant(verdict) {
  if (verdict === "buy") return "positive";
  if (verdict === "wait") return "notice";
  if (verdict === "at_sell" || verdict === "missing") return "negative";
  return "informative";
}
