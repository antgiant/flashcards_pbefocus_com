import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { buildDeck } from "../assets/js/deck.js";
import {
  Rating, reviewCard, isDue, levelOf, buildSession, newUnitsToday, nextTestDate, retentionFor,
  unlockSteadyUnits, dayKey, addDays, summarize,
} from "../assets/js/scheduler.js";
import { verseCounts, bookNames, chapters } from "./fixtures.js";

const now = new Date(2026, 11, 22, 18, 0);

test("a new card recalled comes back in a day or more, a missed one tomorrow", () => {
  const good = reviewCard(undefined, Rating.Good, now, { fuzz: false });
  const again = reviewCard(undefined, Rating.Again, now, { fuzz: false });
  assert.ok(!isDue(good, now));
  assert.ok(isDue(good, addDays(now, 2)));
  assert.ok(isDue(again, addDays(now, 1)));
  assert.equal(levelOf(again), 1);
  assert.ok(levelOf(good) >= 1);
});

test("gaps grow with each recall and the level climbs to 5", () => {
  let entry;
  let when = now;
  const gaps = [];
  // Five recalls: about 2, 11, 46, 163 and 365 days (the longest gap allowed)
  for (let i = 0; i < 5; i += 1) {
    entry = reviewCard(entry, Rating.Good, when, { fuzz: false });
    const due = new Date(entry.fsrs.due);
    gaps.push(Math.round((due - when) / 86400000));
    when = due;
  }
  for (let i = 1; i < gaps.length; i += 1) assert.ok(gaps[i] > gaps[i - 1], `gaps ${gaps}`);
  assert.equal(levelOf(entry), 5);
});

test("no review lands after the next test; target recall rises in the last two weeks", () => {
  const testDate = nextTestDate(["2026-12-01", "2027-01-05", "2027-03-01"], now);
  assert.equal(dayKey(testDate), "2027-01-05");
  assert.equal(retentionFor(now, testDate), 0.95);
  assert.equal(retentionFor(addDays(now, -30), testDate), 0.9);
  let entry;
  let when = now;
  for (let i = 0; i < 5; i += 1) {
    entry = reviewCard(entry, Rating.Easy, when, { testDate, fuzz: false });
    assert.ok(new Date(entry.fsrs.due) < testDate, `due ${entry.fsrs.due}`);
    when = new Date(entry.fsrs.due);
    if (dayKey(when) >= "2027-01-04") break;
  }
});

test("pace: a day's share of the week, never more than the week", () => {
  const plan = { versesPerWeek: 10 };
  assert.equal(newUnitsToday(plan, { units: {} }, now), 2);
  const units = {};
  for (let i = 0; i < 9; i += 1) units[`u${i}`] = { introduced: dayKey(addDays(now, -(i % 5) - 1)) };
  assert.equal(newUnitsToday(plan, { units }, now), 1);
  assert.equal(newUnitsToday(plan, { units, extraNew: { day: dayKey(now), units: 3 } }, now), 4);
});

test("a session takes due cards weakest first, then new verses at the pace", () => {
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2 }], verseCounts, chapters, bookNames });
  const plan = { cardTypes: "verses", versesPerWeek: 14, sessionMinutes: 15 };
  const yesterday = addDays(now, -1);
  const progress = {
    units: { "u:41-mark:1:1": { introduced: dayKey(yesterday) }, "u:41-mark:1:2": { introduced: dayKey(yesterday) } },
    cards: {
      "v:41-mark:1:1": reviewCard(undefined, Rating.Again, yesterday, { fuzz: false }),
      "v:41-mark:1:2": reviewCard(undefined, Rating.Hard, addDays(now, -3), { fuzz: false }),
    },
  };
  const session = buildSession(deck, progress, plan, now);
  assert.equal(session.dueCount, 2);
  assert.deepEqual(session.queue.slice(0, 2).sort(), ["v:41-mark:1:1", "v:41-mark:1:2"]);
  assert.deepEqual(session.newUnits, ["u:41-mark:1:3", "u:41-mark:2:1"]);
});

test("a short session leaves overdue cards for tomorrow and adds no new ones", () => {
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }], verseCounts, chapters, bookNames });
  const old = addDays(now, -20);
  const progress = { units: {}, cards: {} };
  for (const unit of deck.units) {
    progress.units[unit.key] = { introduced: dayKey(old) };
    progress.cards[unit.cardIds[0]] = reviewCard(undefined, Rating.Good, old, { fuzz: false });
  }
  const session = buildSession(deck, progress, { cardTypes: "verses", versesPerWeek: 7 }, now, { minutes: 1 });
  assert.equal(session.queue.length, 2);
  assert.equal(session.dueLeft, 1);
  assert.equal(session.newUnits.length, 0);
});

test("mixed: two questions open per verse, more once they are steady", () => {
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1, from: 1, to: 1 }], verseCounts, chapters, bookNames, cardTypes: "mixed" });
  const plan = { cardTypes: "mixed", questionsPerVerse: 2, versesPerWeek: 7 };
  const first = buildSession(deck, { units: {}, cards: {} }, plan, now);
  assert.deepEqual(first.queue, ["v:41-mark:1:1", "q:b", "q:c"]);
  const strong = { fsrs: { due: addDays(now, 20).toISOString(), stability: 20, difficulty: 3, state: 2, reps: 4, lapses: 0, scheduled_days: 20, learning_steps: 0, last_review: now.toISOString() } };
  const progress = { units: { "u:41-mark:1:1": { introduced: dayKey(now) } }, cards: { "v:41-mark:1:1": strong, "q:b": strong, "q:c": strong } };
  assert.deepEqual(unlockSteadyUnits(deck, progress, plan), { "u:41-mark:1:1": 4 });
});

test("summarize counts levels and estimates test-day recall", () => {
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }], verseCounts, chapters, bookNames });
  const progress = { cards: { "v:41-mark:1:1": reviewCard(undefined, Rating.Good, now, { fuzz: false }) } };
  const result = summarize(deck.cards, progress, addDays(now, 3));
  assert.equal(result.levels[0], 2);
  assert.ok(result.ready > 0 && result.ready < 34);
});

test("marking verses known: spread first checks, no pace used, studied cards untouched", async () => {
  const { markKnown, unitsInRanges, recordPlacement } = await import("../assets/js/scheduler.js");
  const { rangeCovers } = await import("../assets/js/deck.js");
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2 }], verseCounts, chapters, bookNames });
  const plan = { cardTypes: "verses", versesPerWeek: 7, testDates: [] };
  const studied = reviewCard(undefined, Rating.Again, addDays(now, -1), { fuzz: false });
  const progress = { units: { "u:41-mark:1:1": { introduced: dayKey(addDays(now, -1)) } }, cards: { "v:41-mark:1:1": studied } };
  const units = unitsInRanges(deck, [{ book: "41-mark", chapter: 1 }], rangeCovers).map((u) => u.key);
  assert.equal(units.length, 3);
  const result = markKnown(deck, progress, plan, units, now);
  assert.equal(result.count, 2);
  assert.ok(!result.cards["v:41-mark:1:1"]);
  const dues = Object.values(result.cards).map((c) => dayKey(c.fsrs.due));
  assert.deepEqual(dues, [dayKey(addDays(now, 3)), dayKey(addDays(now, 4))]);
  assert.equal(result.cards["v:41-mark:1:2"].rung, 3);
  assert.equal(levelOf(result.cards["v:41-mark:1:2"]), 2);
  const merged = { units: { ...progress.units, ...result.units }, cards: { ...progress.cards, ...result.cards } };
  assert.equal(newUnitsToday(plan, merged, now), 1);
  assert.equal(buildSession(deck, merged, plan, now).queue.includes("v:41-mark:1:2"), false);
  // A check: a miss records nothing, a recall counts as a strong review
  assert.equal(recordPlacement(undefined, undefined, Rating.Again, now), null);
  const checked = recordPlacement(undefined, undefined, Rating.Good, now, { isVerse: true });
  assert.equal(checked.card.rung, 3);
  assert.ok(checked.unit.known);
  assert.ok(levelOf(checked.card) >= 3);
});

test("marked-known first checks stay before the next test", async () => {
  const { markKnown } = await import("../assets/js/scheduler.js");
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2 }], verseCounts, chapters, bookNames });
  const testDate = addDays(now, 5);
  const result = markKnown(deck, { units: {}, cards: {} }, { cardTypes: "verses" }, deck.units.map((u) => u.key), now, { testDate });
  for (const card of Object.values(result.cards)) assert.ok(new Date(card.fsrs.due) < startOfDayLocal(testDate));
});

function startOfDayLocal(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

test("the known-verse window is the plan's days, 16 by default, kept between 3 and 60", async () => {
  const { markKnown, knownDaysFor } = await import("../assets/js/scheduler.js");
  assert.equal(knownDaysFor({}), 16);
  assert.equal(knownDaysFor({ knownDays: "7" }), 7);
  assert.equal(knownDaysFor({ knownDays: 1 }), 3);
  assert.equal(knownDaysFor({ knownDays: 500 }), 60);
  assert.equal(knownDaysFor({ knownDays: "abc" }), 16);
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }], verseCounts, chapters, bookNames });
  const keys = deck.units.filter((u) => u.verse).map((u) => u.key);
  const dueDays = (knownDays) => {
    const { cards } = markKnown(deck, { units: {}, cards: {} }, { cardTypes: "verses", knownDays }, keys, now);
    return Object.values(cards).map((c) => Math.round((new Date(dayKey(c.fsrs.due)) - new Date(dayKey(now))) / 86400000));
  };
  assert.ok(dueDays(5).every((d) => d >= 3 && d <= 5), "a short window keeps every first check within it");
  assert.ok(dueDays(30).every((d) => d >= 3 && d <= 30));
  assert.ok(Math.max(...dueDays(40)) > 16 || deck.units.length < 14, "a longer window reaches later days");
  assert.ok(dueDays(3).every((d) => d === 3), "3 days puts them all on day 3");
});

test("shuffle mixes the order of review cards but not which ones are chosen", async () => {
  const { shuffleInPlace } = await import("../assets/js/scheduler.js");
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2 }], verseCounts, chapters, bookNames });
  const verseUnits = deck.units.filter((u) => u.verse);
  const progress = {
    units: Object.fromEntries(verseUnits.map((u) => [u.key, { introduced: dayKey(addDays(now, -10)) }])),
    cards: Object.fromEntries(verseUnits.map((u) => [`v:${u.verse.bookId}:${u.verse.chapter}:${u.verse.verse}`, reviewCard(undefined, Rating.Good, addDays(now, -10), { fuzz: false })])),
  };
  const plain = buildSession(deck, progress, { cardTypes: "verses", versesPerWeek: 7 }, now);
  assert.ok(plain.queue.length >= 5, "there are enough due verses to tell an order from a shuffle");
  const reversed = () => 0; // always picks the first slot: a fixed, different order
  const mixed = buildSession(deck, progress, { cardTypes: "verses", versesPerWeek: 7, shuffle: true }, now, { rng: reversed });
  assert.deepEqual([...mixed.queue].sort(), [...plain.queue].sort(), "the same cards");
  assert.notDeepEqual(mixed.queue, plain.queue, "in another order");
  assert.deepEqual(buildSession(deck, progress, { cardTypes: "verses", versesPerWeek: 7 }, now).queue, plain.queue, "no shuffle keeps the same order every time");
  const list = [1, 2, 3, 4, 5];
  shuffleInPlace(list, () => 0.99);
  assert.deepEqual(list, [1, 2, 3, 4, 5], "a high roll leaves each card where it is");
});

// --- The steady plan ---

test("weekdays are counted Monday to Friday, both ends included", async () => {
  const { weekdaysBetween, isWeekday, finishDay } = await import("../assets/js/scheduler.js");
  assert.equal(isWeekday(new Date(2026, 11, 26)), false); // Saturday
  assert.equal(isWeekday(new Date(2026, 11, 28)), true); // Monday
  assert.equal(weekdaysBetween(new Date(2026, 11, 28), new Date(2027, 0, 1)), 5);
  assert.equal(weekdaysBetween(new Date(2026, 11, 26), new Date(2026, 11, 27)), 0, "a weekend has none");
  assert.equal(weekdaysBetween(new Date(2026, 11, 28), new Date(2026, 11, 27)), 0, "backwards has none");
  assert.equal(dayKey(finishDay(new Date(2027, 0, 30))), "2027-01-23");
  assert.equal(dayKey(finishDay(new Date(2027, 0, 30), 3)), "2027-01-20");
});

test("a test date turns the verse total into a weekday pace, with a week to spare and any buffer", async () => {
  const { planPace } = await import("../assets/js/scheduler.js");
  const monday = new Date(2026, 11, 28, 9, 0);
  // Test on Saturday 30 Jan: finish Saturday 23 Jan; weekdays Dec 28 - Jan 22 = 20
  const pace = planPace({ totalVerses: 200, now: monday, testDate: new Date(2027, 0, 30), bufferDays: 0 });
  assert.equal(pace.learnDays, 20);
  assert.equal(pace.perDay, 10);
  assert.equal(pace.perWeek, 50);
  assert.equal(pace.late, false);
  assert.equal(pace.daysToTest, 33);
  const withBuffer = planPace({ totalVerses: 200, now: monday, testDate: new Date(2027, 0, 30), bufferDays: 7 });
  assert.equal(withBuffer.learnDays, 15);
  assert.equal(withBuffer.perDay, 14, "200 / 15 rounded up");
  const late = planPace({ totalVerses: 40, now: monday, testDate: new Date(2027, 0, 2) });
  assert.equal(late.late, true);
  assert.equal(late.perDay, 40, "no time left: all of them now");
  assert.equal(planPace({ totalVerses: 40, now: monday, testDate: null }), null);
});

test("a steady plan allows the same new verses each weekday, none on weekends, and spreads a missed day", async () => {
  const { newUnitsToday } = await import("../assets/js/scheduler.js");
  const plan = { mode: "steady", testDates: ["2027-01-30"], bufferDays: 0 };
  const monday = new Date(2026, 11, 28, 9, 0);
  assert.equal(newUnitsToday(plan, { units: {} }, monday, 200), 10);
  // After starting 4 today, the rest of today's share is left, and it doesn't change through the day
  const started = { units: Object.fromEntries([1, 2, 3, 4].map((n) => [`u${n}`, { introduced: dayKey(monday) }])) };
  assert.equal(newUnitsToday(plan, started, monday, 196), 6);
  // Saturday: nothing new; the next Monday catches up what the weekend didn't change
  assert.equal(newUnitsToday(plan, { units: {} }, new Date(2027, 0, 2, 9, 0), 190), 0);
  // A day missed: 190 left over 19 weekdays is still 10
  assert.equal(newUnitsToday(plan, { units: {} }, new Date(2026, 11, 29, 9, 0), 190), 10);
  // 20 days of slipping later, the share has grown
  assert.equal(newUnitsToday(plan, { units: {} }, new Date(2027, 0, 11, 9, 0), 190), 19);
  // Past the finish day: everything left is open
  assert.equal(newUnitsToday(plan, { units: {} }, new Date(2027, 0, 26, 9, 0), 30), 30);
  // Extra verses learned on request still count on top
  assert.equal(newUnitsToday(plan, { units: {}, extraNew: { day: dayKey(monday), units: 2 } }, monday, 200), 12);
  // No test date: the plan's own per-day number, on weekdays
  assert.equal(newUnitsToday({ mode: "steady", versesPerDay: 3 }, { units: {} }, monday, 50), 3);
});

test("a steady plan rechecks every verse within its days, 7 unless it says otherwise", async () => {
  const { validateDaysFor, reviewOptions } = await import("../assets/js/scheduler.js");
  assert.equal(validateDaysFor({}), 7);
  assert.equal(validateDaysFor({ validateDays: "3" }), 3);
  assert.equal(validateDaysFor({ validateDays: 0 }), 1);
  assert.equal(validateDaysFor({ validateDays: 90 }), 30);
  assert.equal(reviewOptions({ mode: "steady", validateDays: 5, testDates: [] }, now).maxDays, 5);
  assert.equal(reviewOptions({ testDates: [] }, now).maxDays, null, "the flexible plan is not capped");
  // Run a card through many recalls: the gap never passes the cap, and the flexible plan's does
  let steady;
  let when = now;
  for (let i = 0; i < 8; i += 1) {
    steady = reviewCard(steady, Rating.Easy, when, { fuzz: false, maxDays: 7 });
    assert.ok(daysBetweenDates(when, new Date(steady.fsrs.due)) <= 7, "never more than 7 days between checks");
    when = new Date(steady.fsrs.due);
  }
  let flexible;
  let gap = 0;
  when = now;
  for (let i = 0; i < 8; i += 1) {
    flexible = reviewCard(flexible, Rating.Easy, when, { fuzz: false });
    gap = daysBetweenDates(when, new Date(flexible.fsrs.due));
    when = new Date(flexible.fsrs.due);
  }
  assert.ok(gap > 7, "without the cap the gaps grow past a week");
});

function daysBetweenDates(a, b) {
  return Math.round((b - a) / 86400000);
}

test("known verses on a steady plan have their first check inside the recheck days", async () => {
  const { markKnown } = await import("../assets/js/scheduler.js");
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2 }], verseCounts, chapters, bookNames });
  const keys = deck.units.filter((u) => u.verse).map((u) => u.key);
  const days = (plan) => Object.values(markKnown(deck, { units: {}, cards: {} }, plan, keys, now).cards).map((c) => daysBetweenDates(now, new Date(c.fsrs.due)));
  assert.ok(Math.max(...days({ mode: "steady", validateDays: 7, knownDays: 16 })) <= 7);
  assert.ok(Math.max(...days({ mode: "steady", validateDays: 2, knownDays: 16 })) <= 2);
  assert.ok(Math.max(...days({ knownDays: 16 })) > 7 || keys.length < 14, "the flexible plan keeps its own window");
});
