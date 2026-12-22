import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonBlocks, seasonPeople, rangesForBlocks, refreshPlan, blocksToKeep, sameRanges, builderSeasons } from "../assets/js/shared-blocks.js";
import { emptyState, putSeason, putBlock, putTeam, remove } from "../assets/js/teams/model.js";

function sample() {
  let s = emptyState();
  s = putSeason(s, { id: "s1", name: "2026-2027", yearId: "2026-current" }, 1);
  s = putBlock(s, { id: "b1", seasonId: "s1", name: "Block 1", order: 0, ranges: [{ book: "41-mark", chapter: 0 }, { book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2 }] }, 1);
  s = putBlock(s, { id: "b2", seasonId: "s1", name: "Block 2", order: 1, ranges: [{ book: "41-mark", chapter: 2, from: 1, to: 12 }, { book: "41-mark", chapter: 3 }] }, 1);
  s = putTeam(s, { id: "t1", seasonId: "s1", name: "Eagles", slots: [{ number: 1, name: "Sam", blockIds: ["b2", "b1"] }, { number: 2, blockIds: [] }, { number: 1, alternate: true, blockIds: ["b1"] }] }, 1);
  return s;
}

test("blocks and people come from the season with the same year id", () => {
  const s = sample();
  assert.deepEqual(seasonBlocks(s, "2026-current").map((b) => b.id), ["b1", "b2"]);
  assert.deepEqual(seasonBlocks(s, "2025-current"), []);
  assert.deepEqual(seasonBlocks(null, "2026-current"), []);
  const people = seasonPeople(s, "2026-current");
  assert.deepEqual(people.map((p) => p.label), ["Eagles · Sam", "Eagles · Alternate 1"]);
  assert.deepEqual(people[0].blockIds, ["b2", "b1"]);
});

test("block ranges leave out commentary and verses already covered by a whole chapter", () => {
  const s = sample();
  assert.deepEqual(rangesForBlocks(s, ["b1", "b2"]), [
    { book: "41-mark", chapter: 1 },
    { book: "41-mark", chapter: 2 },
    { book: "41-mark", chapter: 3 },
  ]);
  assert.deepEqual(rangesForBlocks(s, ["b2"]), [{ book: "41-mark", chapter: 2, from: 1, to: 12 }, { book: "41-mark", chapter: 3 }]);
  assert.ok(sameRanges(rangesForBlocks(s, ["b2", "b1"]), rangesForBlocks(s, ["b1", "b2"])));
});

test("a plan that follows blocks takes their new chapters", () => {
  let s = sample();
  const plan = { id: "p", blockIds: ["b1"], ranges: rangesForBlocks(s, ["b1"]) };
  assert.equal(refreshPlan(plan, s), null);
  s = putBlock(s, { ...s.blocks.find((b) => b.id === "b1"), ranges: [{ book: "41-mark", chapter: 4 }] }, 2);
  assert.deepEqual(refreshPlan(plan, s).ranges, [{ book: "41-mark", chapter: 4 }]);
});

test("a plan never loses chapters while loading, when a block is gone or when blocks would leave nothing", () => {
  let s = sample();
  const plan = { id: "p", blockIds: ["b1"], ranges: [{ book: "41-mark", chapter: 9 }] };
  assert.equal(refreshPlan(plan, s, { settled: false }), null);
  assert.equal(refreshPlan(plan, remove(s, "b1", 2)), null);
  const empty = putBlock(s, { ...s.blocks.find((b) => b.id === "b1"), ranges: [{ book: "41-mark", chapter: 0 }] }, 2);
  assert.equal(refreshPlan(plan, empty), null);
  assert.equal(refreshPlan({ id: "q", ranges: [] }, s), null);
  assert.equal(refreshPlan({ id: "q", blockIds: [], ranges: [] }, s), null);
});

test("a plan keeps its blocks only while its chapters are exactly theirs", () => {
  const s = sample();
  const ranges = rangesForBlocks(s, ["b2", "b1"]);
  assert.deepEqual(blocksToKeep(s, ["b2", "b1"], ranges), ["b2", "b1"]);
  assert.deepEqual(blocksToKeep(s, ["b2", "b1"], [...ranges, { book: "41-mark", chapter: 9 }]), []);
  assert.deepEqual(blocksToKeep(null, ["b1"], ranges), []);
  assert.deepEqual(blocksToKeep(s, [], ranges), []);
});

test("the builders open on the plan's season", () => {
  const seasons = [{ yearId: "2025-current" }, { yearId: "2026-current" }];
  assert.equal(builderSeasons(seasons, "2026-current")[0].yearId, "2026-current");
});
