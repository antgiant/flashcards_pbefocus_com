// Blocks and teams from the shared list that every PBEfocus.com site reads and writes (see
// assets/js/teams/, copied from pbefocus.com by scripts/sync-teams.mjs there). A study plan can follow
// one or more blocks: its chapters are then the blocks' chapters, and they follow the blocks when
// someone changes them on any site. A plan with no blocks is picked by hand, as before (quick start).
//
// The rules here are pure (no DOM, no storage) so they run under `node --test`.
import { blocksOf, teamsOf } from "./teams/model.js";

// The shared season for a Flash Cards season (both use Quiz's year ids, such as "2026-current")
export function sharedSeason(state, yearId) {
  return state?.seasons?.find((s) => s.yearId === yearId) || null;
}

export function seasonBlocks(state, yearId) {
  const season = sharedSeason(state, yearId);
  return season ? blocksOf(state, season.id) : [];
}

// Everyone on a team in this season who has blocks, as "Team · name" with their blocks primary first
export function seasonPeople(state, yearId) {
  const season = sharedSeason(state, yearId);
  if (!season) return [];
  const known = new Set(blocksOf(state, season.id).map((b) => b.id));
  const people = [];
  for (const team of teamsOf(state, season.id)) {
    for (const slot of team.slots) {
      const blockIds = slot.blockIds.filter((id) => known.has(id));
      if (!blockIds.length) continue;
      const who = slot.name || `${slot.alternate ? "Alternate" : "Member"} ${slot.number}`;
      people.push({ key: `${team.id}:${slot.alternate ? "a" : "m"}${slot.number}`, label: `${team.name} · ${who}`, blockIds });
    }
  }
  return people;
}

// The chapters and verses of these blocks, in block order, with nothing listed twice. A whole chapter
// covers any verse range of the same chapter. Commentary (chapter 0) has no verses to memorize, so
// Flash Cards leaves it out.
export function rangesForBlocks(state, blockIds) {
  const blocks = blockIds.map((id) => state?.blocks?.find((b) => b.id === id)).filter(Boolean);
  const whole = new Set();
  for (const block of blocks) for (const r of block.ranges) if (r.from == null) whole.add(`${r.book}:${r.chapter}`);
  const out = [];
  const seen = new Set();
  for (const block of blocks) {
    for (const r of block.ranges) {
      const key = `${r.book}:${r.chapter}`;
      if (r.chapter === 0 || (r.from != null && whole.has(key))) continue;
      const id = r.from == null ? key : `${key}:${r.from}-${r.to}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(r.from == null ? { book: r.book, chapter: r.chapter } : { book: r.book, chapter: r.chapter, from: r.from, to: r.to });
    }
  }
  return out;
}

export function sameRanges(a, b) {
  const key = (list) => (list || []).map((r) => `${r.book}:${r.chapter}:${r.from ?? ""}-${r.to ?? ""}`).sort().join("|");
  return key(a) === key(b);
}

export function blockNames(state, blockIds) {
  return blockIds.map((id) => state?.blocks?.find((b) => b.id === id)?.name).filter(Boolean);
}

// When the shared blocks change, a plan that follows blocks gets their new chapters. Nothing changes
// while the list is still loading, when a block the plan follows is gone (the plan keeps the chapters
// it had), or when the blocks would leave the plan with no chapters. Returns the new plan or null.
export function refreshPlan(plan, state, { settled = true } = {}) {
  if (!settled || !plan?.blockIds?.length || !state) return null;
  if (!plan.blockIds.every((id) => state.blocks.some((b) => b.id === id))) return null;
  const ranges = rangesForBlocks(state, plan.blockIds);
  if (!ranges.length || sameRanges(ranges, plan.ranges)) return null;
  return { ...plan, ranges };
}

// What a saved plan keeps: its blocks only while its chapters are still exactly theirs, so a plan
// changed by hand afterwards stops following the blocks and keeps the hand-picked chapters.
export function blocksToKeep(state, blockIds, ranges) {
  if (!blockIds?.length || !state) return [];
  return sameRanges(rangesForBlocks(state, blockIds), ranges) ? [...blockIds] : [];
}

// Seasons in the form the builders take, the plan's season first
export function builderSeasons(seasons, yearId) {
  return [...seasons].sort((a, b) => (b.yearId === yearId) - (a.yearId === yearId));
}

