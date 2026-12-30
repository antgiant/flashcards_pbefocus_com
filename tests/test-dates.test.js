import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonMatches, placeChoices, datesForPlace } from "../assets/js/test-dates.js";

const data = {
  season: "2027",
  events: [
    { level: "area", host: "Oregon Conference", union: "North Pacific Union", date: "2027-01-09" },
    { level: "conference", host: "Oregon Conference", union: "North Pacific Union", date: "2027-03-06" },
    { level: "area", host: "Alaska Conference", union: "North Pacific Union", date: "2027-01-16" },
    { level: "area", host: "Arizona Conference", union: "Pacific Union", date: "2027-02-06" },
    { level: "area", host: "Old Conference", union: "Pacific Union", date: "2026-11-01" },
    { level: "union", host: "North Pacific Union", date: "2027-03-13" },
    { level: "union", host: "Pacific Union", date: "2027-03-20" },
    { level: "division", host: "North American Division (NAD) Finals", short: "NAD Finals", date: "2027-04-23" },
    { level: "area", host: "Bad Date Conference", union: "Pacific Union", date: "soon" },
  ],
};
const today = new Date(2026, 11, 22);

test("a season matches the file by the year it ends", () => {
  assert.ok(seasonMatches(data, "2026-2027"));
  assert.ok(!seasonMatches(data, "2025-2026"));
  assert.ok(!seasonMatches(null, "2026-2027"));
  assert.ok(!seasonMatches(data, "2027"));
});

test("places are listed by union, each in order, while they have a test to come", () => {
  assert.deepEqual(placeChoices(data, "2026-2027", today), [
    { union: "North Pacific Union", places: ["Alaska Conference", "Oregon Conference"] },
    { union: "Pacific Union", places: ["Arizona Conference"] },
  ]);
  assert.deepEqual(placeChoices(data, "2025-2026", today), [], "another season has none");
});

test("a place fills in all four tests that lead from it, soonest first", () => {
  assert.deepEqual(datesForPlace(data, "2026-2027", "Oregon Conference", today), [
    { level: "area", date: "2027-01-09" },
    { level: "conference", date: "2027-03-06" },
    { level: "union", date: "2027-03-13" },
    { level: "division", date: "2027-04-23" },
  ]);
});

test("tests that have passed or aren't posted are left out, and two divisions are not guessed between", () => {
  assert.deepEqual(datesForPlace(data, "2026-2027", "Oregon Conference", new Date(2027, 0, 10)).map((d) => d.level), ["conference", "union", "division"]);
  assert.deepEqual(datesForPlace(data, "2026-2027", "Alaska Conference", today).map((d) => d.level), ["area", "union", "division"], "no conference test posted");
  const two = { ...data, events: [...data.events, { level: "division", host: "TED Finals", date: "2027-04-10" }] };
  assert.deepEqual(datesForPlace(two, "2026-2027", "Oregon Conference", today).map((d) => d.level), ["area", "conference", "union"]);
  assert.deepEqual(datesForPlace(data, "2026-2027", "Nowhere Conference", today), []);
  // With the division named in the conference list, each place gets its own division's finals
  const named = {
    ...two,
    conferences: [{ name: "Oregon Conference", union: "North Pacific Union", division: "NAD" }, { name: "Paris Conference", union: "Franco-Belgian Union", division: "TED" }],
    events: [
      ...two.events.map((e) => (e.level === "division" && e.host.startsWith("North") ? { ...e, division: "NAD" } : e)).map((e) => (e.host === "TED Finals" ? { ...e, division: "TED" } : e)),
      { level: "area", host: "Paris Conference", union: "Franco-Belgian Union", date: "2027-02-01" },
    ],
  };
  assert.deepEqual(datesForPlace(named, "2026-2027", "Oregon Conference", today).at(-1), { level: "division", date: "2027-04-23" });
  assert.deepEqual(datesForPlace(named, "2026-2027", "Paris Conference", today).at(-1), { level: "division", date: "2027-04-10" });
});
