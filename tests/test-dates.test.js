import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonMatches, suggestedDates, groupedByLocation, locationGroup } from "../assets/js/test-dates.js";

const data = {
  season: "2027",
  events: [
    { level: "area", host: "Kentucky-Tennessee Conference", date: "2027-01-23" },
    { level: "division", host: "North American Division (NAD) Finals", short: "NAD Finals", date: "2027-04-23", endDate: "2027-04-24" },
    { level: "area", host: "Old Conference", date: "2026-11-01" },
    { level: "area", host: "Bad Date Conference", date: "soon" },
    { level: "area", host: "Kentucky-Tennessee Conference", date: "2027-01-23" },
  ],
};

test("a season matches the file by the year it ends", () => {
  assert.ok(seasonMatches(data, "2026-2027"));
  assert.ok(!seasonMatches(data, "2025-2026"));
  assert.ok(!seasonMatches(null, "2026-2027"));
  assert.ok(!seasonMatches(data, "2027"));
});

test("suggested dates are the season's upcoming ones, soonest first, without repeats", () => {
  const list = suggestedDates(data, "2026-2027", new Date(2026, 11, 22));
  assert.deepEqual(list.map((e) => [e.date, e.host]), [["2027-01-23", "Kentucky-Tennessee Conference"], ["2027-04-23", "NAD Finals"]]);
  assert.deepEqual(list.map((e) => e.group), ["", "Division finals"], "a conference with no union in the file has no group");
  assert.deepEqual(suggestedDates(data, "2025-2026", new Date(2026, 11, 22)), [], "another season has none");
  assert.equal(suggestedDates(data, "2026-2027", new Date(2027, 0, 23)).length, 2, "a date today still counts");
  assert.equal(suggestedDates(data, "2026-2027", new Date(2027, 0, 24)).length, 1);
});

const places = {
  season: "2027",
  events: [
    { level: "conference", host: "Oregon Conference", union: "North Pacific Union", date: "2027-03-06" },
    { level: "area", host: "Oregon Conference", union: "North Pacific Union", date: "2027-01-09" },
    { level: "area", host: "Arizona Conference", union: "Pacific Union", date: "2027-02-06" },
    { level: "division", host: "North American Division (NAD) Finals", short: "NAD Finals", date: "2027-04-23" },
    { level: "union", host: "North Pacific Union", date: "2027-03-13" },
    { level: "area", host: "Alaska Conference", union: "North Pacific Union", date: "2027-01-16" },
    { level: "union", host: "Pacific Union", date: "2027-03-20" },
  ],
};

test("posted dates are sorted by location: union, then the union's own test, then place, then date", () => {
  const list = suggestedDates(places, "2026-2027", new Date(2026, 11, 22));
  assert.deepEqual(
    list.map((e) => `${e.group} | ${e.host} | ${e.level} | ${e.date}`),
    [
      "North Pacific Union | North Pacific Union | union | 2027-03-13",
      "North Pacific Union | Alaska Conference | area | 2027-01-16",
      "North Pacific Union | Oregon Conference | area | 2027-01-09",
      "North Pacific Union | Oregon Conference | conference | 2027-03-06",
      "Pacific Union | Pacific Union | union | 2027-03-20",
      "Pacific Union | Arizona Conference | area | 2027-02-06",
      "Division finals | NAD Finals | division | 2027-04-23",
    ]
  );
});

test("the groups follow the union a place belongs to, and the division finals are last", () => {
  const groups = groupedByLocation(suggestedDates(places, "2026-2027", new Date(2026, 11, 22)));
  assert.deepEqual(groups.map((g) => [g.group, g.items.length]), [["North Pacific Union", 4], ["Pacific Union", 2], ["Division finals", 1]]);
  assert.equal(locationGroup({ level: "union", host: "Columbia Union" }), "Columbia Union");
  assert.equal(locationGroup({ level: "area", host: "Potomac Conference", union: "Columbia Union" }), "Columbia Union");
});
