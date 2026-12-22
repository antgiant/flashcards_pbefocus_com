import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { buildDeck, versesInScope, inRanges } from "../assets/js/deck.js";
import { verseCounts, bookNames, chapters } from "./fixtures.js";

test("versesInScope covers whole chapters and verse ranges once, in Bible order", () => {
  const verses = versesInScope(
    [{ book: "41-mark", chapter: 2 }, { book: "41-mark", chapter: 1, from: 2, to: 9 }, { book: "41-mark", chapter: 1, from: 3, to: 3 }],
    verseCounts
  );
  assert.deepEqual(verses.map((v) => `${v.chapter}:${v.verse}`), ["1:2", "1:3", "2:1", "2:2"]);
});

test("inRanges", () => {
  assert.ok(inRanges([{ book: "41-mark", chapter: 1 }], "41-mark", 1, 40));
  assert.ok(!inRanges([{ book: "41-mark", chapter: 1, from: 1, to: 2 }], "41-mark", 1, 3));
});

test("verses only: one card per verse", () => {
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }], verseCounts, chapters, bookNames });
  assert.deepEqual(deck.cards.map((c) => c.id), ["v:41-mark:1:1", "v:41-mark:1:2", "v:41-mark:1:3"]);
  assert.equal(deck.cards[0].ref, "Mark 1:1");
  assert.equal(deck.units.length, 3);
});

test("mixed: questions follow their verse, easiest first", () => {
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }], verseCounts, chapters, bookNames, cardTypes: "mixed" });
  assert.deepEqual(deck.units[0].cardIds, ["v:41-mark:1:1", "q:b", "q:c", "q:a"]);
  assert.deepEqual(deck.units[0].cardIds.map((id) => deck.byId.get(id).tier), [0, 1, 2, 3]);
});

test("questions only leaves out verses without questions", () => {
  const deck = buildDeck({ ranges: [{ book: "41-mark", chapter: 1 }], verseCounts, chapters, bookNames, cardTypes: "questions" });
  assert.deepEqual(deck.units.map((u) => u.cardIds), [["q:b", "q:c", "q:a"], ["q:d"]]);
});

test("custom sets add one unit per card", () => {
  const deck = buildDeck({ ranges: [], verseCounts, chapters, customSets: [{ id: "set1", name: "Mine", cards: [{ front: "F", back: "B" }, { front: "", back: "x" }] }] });
  assert.equal(deck.cards.length, 1);
  assert.equal(deck.cards[0].id, "c:set1:0");
});

test("typed ranges", async () => {
  const { parseRanges, formatRanges } = await import("../assets/js/deck.js");
  const names = new Map([["41-mark", "Mark"], ["60-1-peter", "1 Peter"]]);
  const { ranges, unknown } = parseRanges("Mark 1:20-1; 1 peter 2, Mark 3:5\nLuke 4", names);
  assert.deepEqual(ranges, [
    { book: "41-mark", chapter: 1, from: 1, to: 20 },
    { book: "60-1-peter", chapter: 2 },
    { book: "41-mark", chapter: 3, from: 5, to: 5 },
  ]);
  assert.deepEqual(unknown, ["Luke 4"]);
  assert.equal(formatRanges(ranges, names), "Mark 1:1-20; 1 Peter 2; Mark 3:5");
});
