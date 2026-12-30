// Posted PBE competition dates (pbefocus.com/data/competitions.json), to suggest a first testing date.
// Pure: the page fetches the file and keeps its own copy. Dates are public and nothing about the
// learner is sent to get them.

export const DATES_URL = "https://pbefocus.com/data/competitions.json";

// A season is named like "2026-2027"; the file names it by the year it ends ("2027")
export function seasonMatches(data, yearId) {
  const end = String(yearId || "").split("-")[1];
  return Boolean(data?.season) && Boolean(end) && String(data.season) === end;
}

// The season's posted dates that haven't passed, soonest first: [{ date, host, level }]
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
    list.push({ date: event.date, host, level: String(event.level || "") });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.host.localeCompare(b.host));
}
