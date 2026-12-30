// Posted PBE competition dates (pbefocus.com/data/competitions.json), to fill in a plan's testing
// dates. Pure: the page fetches the file and keeps its own copy. Dates are public and nothing about
// the learner is sent to get them.

export const DATES_URL = "https://pbefocus.com/data/competitions.json";

// A season is named like "2026-2027"; the file names it by the year it ends ("2027")
export function seasonMatches(data, yearId) {
  const end = String(yearId || "").split("-")[1];
  return Boolean(data?.season) && Boolean(end) && String(data.season) === end;
}

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value));
const todayOf = (now) => {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};
const upcoming = (data, now) => (data.events || []).filter((e) => isDate(e?.date) && e.date >= todayOf(now));
const unionOf = (event) => String(event.union || "").trim();

// The places to choose from, by union: [{ union, places: [conference names] }], both in alphabetical
// order. A place is listed while it has a test still to come.
export function placeChoices(data, yearId, now = new Date()) {
  if (!seasonMatches(data, yearId)) return [];
  const byUnion = new Map();
  for (const e of upcoming(data, now)) {
    if (e.level !== "area" && e.level !== "conference") continue;
    const union = unionOf(e);
    const host = String(e.host || "").trim();
    if (!union || !host) continue;
    if (!byUnion.has(union)) byUnion.set(union, new Set());
    byUnion.get(union).add(host);
  }
  return [...byUnion.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((union) => ({ union, places: [...byUnion.get(union)].sort((a, b) => a.localeCompare(b)) }));
}

// The (up to four) tests that lead from a place: its area test, its conference test, its union's
// test and its division's finals, soonest first, each [{ level, date }]. Tests that have passed or
// aren't posted are left out. If the file doesn't name the place's division, the finals are used
// only when there is just one.
export function datesForPlace(data, yearId, place, now = new Date()) {
  if (!seasonMatches(data, yearId)) return [];
  const events = upcoming(data, now);
  const first = (list) => list.map((e) => e.date).sort()[0];
  const mine = events.filter((e) => String(e.host || "").trim() === place && (e.level === "area" || e.level === "conference"));
  if (!mine.length) return [];
  const union = mine.map(unionOf).find(Boolean);
  // The conference list says which division a place is in; without it, a lone division finals is used
  const listed = (data.conferences || []).find((c) => c.name === place && (!union || c.union === union));
  const divisions = events.filter((e) => e.level === "division" && (!listed?.division || e.division === listed.division));
  const picks = [
    ["area", first(mine.filter((e) => e.level === "area"))],
    ["conference", first(mine.filter((e) => e.level === "conference"))],
    ["union", union ? first(events.filter((e) => e.level === "union" && String(e.host || "").trim() === union)) : undefined],
    ["division", divisions.length === 1 ? divisions[0].date : undefined],
  ];
  return picks.filter(([, date]) => date).map(([level, date]) => ({ level, date })).sort((a, b) => a.date.localeCompare(b.date));
}
