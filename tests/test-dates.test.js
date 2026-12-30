import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonMatches, suggestedDates } from "../assets/js/test-dates.js";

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
  assert.deepEqual(suggestedDates(data, "2025-2026", new Date(2026, 11, 22)), [], "another season has none");
  assert.equal(suggestedDates(data, "2026-2027", new Date(2027, 0, 23)).length, 2, "a date today still counts");
  assert.equal(suggestedDates(data, "2026-2027", new Date(2027, 0, 24)).length, 1);
});
