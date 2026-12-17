const WEEKDAY: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const TZ_NAME: Record<string, string> = { US: "America/New_York", EU: "Europe/Berlin" };

export function localClock(timestamps: number[], timeZone: string): { weekdays: number[]; hours: number[]; offsetMin: number } {
  const weekdays: number[] = [];
  const hours: number[] = [];
  let offsetMin = 0;
  for (let i = 0; i < timestamps.length; i++) {
    const date = new Date(timestamps[i] * 1000);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      hourCycle: "h23",
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const bag: Record<string, string> = {};
    for (const part of parts) bag[part.type] = part.value;
    weekdays.push(WEEKDAY[bag.weekday]);
    hours.push(Number(bag.hour));
    if (i === 0) offsetMin = offsetMinutes(bag.timeZoneName);
  }
  return { weekdays, hours, offsetMin };
}

function offsetMinutes(label: string): number {
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(label);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3] || 0));
}

export function zoneAbbrev(timeZone: string, offsetMin: number): string {
  if (timeZone === "America/New_York") return offsetMin === -240 ? "EDT" : "EST";
  if (timeZone === "Europe/Berlin") return offsetMin === 120 ? "CEST" : "CET";
  return offsetMin === 0 ? "UTC" : `GMT${offsetMin > 0 ? "+" : ""}${offsetMin / 60}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatLocal(ts: number, timeZone: string): { label: string; hour: number; weekday: string } {
  const date = new Date(ts * 1000);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);
  const bag: Record<string, string> = {};
  for (const part of parts) bag[part.type] = part.value;
  const clock = localClock([ts], timeZone);
  const abbr = zoneAbbrev(timeZone, clock.offsetMin);
  return {
    label: `${bag.day} ${bag.month ?? MONTHS[0]} ${bag.year} ${bag.hour}:${bag.minute} ${abbr}`,
    hour: Number(bag.hour),
    weekday: WEEKDAYS[WEEKDAY[bag.weekday]],
  };
}
