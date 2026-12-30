import test from "node:test";
import assert from "node:assert/strict";
import { mergeProgress, parseCardLines, encodeSet, decodeSet, buildExport, readExport } from "../assets/js/transfer.js";

test("merge keeps the newer review of each card and loses nothing", () => {
  const a = { cards: { x: { fsrs: { last_review: "2026-12-01T00:00:00Z" }, starred: true }, y: { fsrs: { last_review: "2026-12-05T00:00:00Z" } } }, units: { u: { introduced: "2026-12-03" } }, days: { "2026-12-01": 5 } };
  const b = { cards: { x: { fsrs: { last_review: "2026-12-02T00:00:00Z" } }, z: { fsrs: { last_review: "2026-12-04T00:00:00Z" } } }, units: { u: { introduced: "2026-12-01", tiers: 4 } }, days: { "2026-12-01": 3, "2026-12-02": 7 } };
  const m = mergeProgress(a, b);
  assert.equal(m.cards.x.fsrs.last_review, "2026-12-02T00:00:00Z");
  assert.equal(m.cards.x.starred, true);
  assert.ok(m.cards.y && m.cards.z);
  assert.deepEqual(m.units.u, { introduced: "2026-12-01", tiers: 4 });
  assert.deepEqual(m.days, { "2026-12-01": 5, "2026-12-02": 7 });
});

test("card lines: pipes, tabs and CSV with a header row", () => {
  assert.deepEqual(parseCardLines("Who? | Peter\nWhere?\tGalilee"), [{ front: "Who?", back: "Peter", ref: undefined }, { front: "Where?", back: "Galilee", ref: undefined }]);
  assert.deepEqual(parseCardLines('question,answer,reference\n"Who said, ""Follow Me""?",Jesus,Mark 1:17'), [{ front: 'Who said, "Follow Me"?', back: "Jesus", ref: "Mark 1:17" }]);
});

test("a set survives a share link", async () => {
  const set = { id: "abcd1234", name: "Coach set", cards: [{ front: "F", back: "B" }] };
  const text = await encodeSet(set);
  assert.match(text, /^[zj]\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeSet(text), { id: "abcd1234", name: "Coach set", cards: [{ front: "F", back: "B", ref: undefined }] });
});

test("export files round trip and reject other files", () => {
  const data = buildExport({ plans: [{ id: "p1" }], progressByPlan: { p1: {} }, sets: [] });
  assert.equal(readExport(JSON.parse(JSON.stringify(data))).plans.length, 1);
  assert.throws(() => readExport({ hello: 1 }));
});

test("a plan link carries settings but no progress", async () => {
  const { encodePlan, decodePlan } = await import("../assets/js/transfer.js");
  const plan = { id: "p1", name: "Block 2", yearId: "2026-2027", ranges: [{ book: "41-mark", chapter: 3 }], versesPerWeek: 12, secret: 1 };
  const back = await decodePlan(await encodePlan(plan));
  assert.deepEqual(back, { name: "Block 2", yearId: "2026-2027", ranges: [{ book: "41-mark", chapter: 3 }], versesPerWeek: 12 });
});

test("a shared plan carries the steady plan settings", async () => {
  const { encodePlan, decodePlan } = await import("../assets/js/transfer.js");
  const plan = { name: "Steady", yearId: "2026-2027", ranges: [{ book: "41-mark", chapter: 1 }], mode: "steady", bufferDays: 3, validateDays: 5, testDates: ["2027-01-30"], blockIds: ["b1"] };
  const back = await decodePlan(await encodePlan(plan));
  assert.equal(back.mode, "steady");
  assert.equal(back.bufferDays, 3);
  assert.equal(back.validateDays, 5);
  assert.equal(back.blockIds, undefined, "blocks stay on the coach's devices");
});
