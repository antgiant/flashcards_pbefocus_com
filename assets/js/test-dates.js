// Posted PBE competition dates (pbefocus.com/data/competitions.json), to suggest a first testing date.
// Pure: the page fetches the file and keeps its own copy. Dates are public and nothing about the
// learner is sent to get them.

export const DATES_URL = "https://pbefocus.com/data/competitions.json";

// A season is named like "2026-2027"; the file names it by the year it ends ("2027")
export function seasonMatches(data, yearId) {
  const end = String(yearId || "").split("-")[1];
  return Boolean(data?.season) && Boolean(end) && String(data.season) === end;
}

// Where an event belongs, for sorting by location: a union's own test sits with that union's
// conferences, a division's finals have a group of their own, and a conference or area test goes
// under the union the file names for it.
export const DIVISION_GROUP = "Division finals";
export function locationGroup(event) {
  if (event.level === "division") return DIVISION_GROUP;
  if (event.level === "union") return String(event.host || "").trim();
  return String(event.union || "").trim();
}

// The season's posted dates that haven't passed, by location (union, then place, then soonest):
// [{ date, host, level, group }]. The first of a union's places is the union's own test.
export function suggestedDates(data, yearId, now = new Date()) {
  if (!seasonMatches(data, yearId)) return [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const seen = new Set();
  const list = [];
  for (const event of data.events || []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(event?.date))) continue;
    const [y, m, d] = event.date.split("-").map(Number);
    if (new Date(y, m - 1, d) < today) continue;
    const host = String(event.short || event.host || "").trim();
    const key = `${event.date}|${host}`;
    if (!host || seen.has(key)) continue;
    seen.add(key);
    list.push({ date: event.date, host, level: String(event.level || ""), group: locationGroup(event) });
  }
  return list.sort(
    (a, b) =>
      groupRank(a.group) - groupRank(b.group) ||
      a.group.localeCompare(b.group) ||
      Number(b.level === "union" && b.host === b.group) - Number(a.level === "union" && a.host === a.group) ||
      a.host.localeCompare(b.host) ||
      a.date.localeCompare(b.date)
  );
}

// Division finals come last; every other group is in alphabetical order
function groupRank(group) {
  return group === DIVISION_GROUP ? 1 : 0;
}

// The list split into its groups, in order: [{ group, items }]
export function groupedByLocation(list) {
  const groups = [];
  for (const item of list) {
    const last = groups[groups.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else groups.push({ group: item.group || "Other", items: [item] });
  }
  return groups;
}
