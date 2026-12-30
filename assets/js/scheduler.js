// When each card comes back. FSRS (ts-fsrs, see licenses/) predicts how likely a card is to be
// remembered and picks the next day; the PBE rules here sit on top of it:
//   - new verses are introduced at the plan's pace (verses per week),
//   - no review is put off past the next testing date, and the target recall rises from 90% to
//     95% in the last two weeks before a test,
//   - overdue cards come weakest first and a session stops at its time limit, so missed days
//     spread out instead of piling up,
//   - a "steady" plan (plan.mode === "steady") learns the same share of the verses every weekday so
//     all are learned a week before the first test (plus any buffer), and rechecks every learned
//     verse within `validateDays` days.
// Pure: no DOM, no storage.
import { fsrs, generatorParameters, createEmptyCard, Rating, State } from "../vendor/ts-fsrs.min.js";

export { Rating, State };

export const BASE_RETENTION = 0.9;
export const TEST_RETENTION = 0.95;
export const TEST_WINDOW_DAYS = 14;
const DAY_MS = 86400000;
// Rough seconds a card takes, for sizing a session
export const SECONDS = { verse: 45, question: 15, custom: 15, newExtra: 20 };

// --- Days (the learner's local calendar) ---

export function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseDay(key) {
  const [y, m, d] = String(key).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function startOfDay(date) {
  const d = new Date(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(date, days) {
  const d = new Date(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes());
}

export function daysBetween(fromDate, toDate) {
  return Math.round((startOfDay(toDate) - startOfDay(fromDate)) / DAY_MS);
}

// The next testing date that hasn't passed (a test today still counts)
export function nextTestDate(testDates, now) {
  const today = startOfDay(now);
  const upcoming = (testDates || [])
    .filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(String(key)))
    .map(parseDay)
    .filter((date) => date >= today)
    .sort((a, b) => a - b);
  return upcoming[0] || null;
}

export function retentionFor(now, testDate) {
  if (!testDate) return BASE_RETENTION;
  const days = daysBetween(now, testDate);
  return days >= 0 && days <= TEST_WINDOW_DAYS ? TEST_RETENTION : BASE_RETENTION;
}

// --- FSRS ---

const schedulers = new Map();
function schedulerFor(retention, fuzz, maxDays = null) {
  const key = `${retention}:${fuzz}:${maxDays || ""}`;
  if (!schedulers.has(key)) {
    schedulers.set(
      key,
      fsrs(
        generatorParameters({
          request_retention: retention,
          enable_fuzz: fuzz,
          maximum_interval: maxDays || 365,
          // Steps inside a session are handled by the study queue (a missed card comes back a few
          // cards later until it is recalled), so FSRS only schedules whole days
          learning_steps: [],
          relearning_steps: [],
        })
      )
    );
  }
  return schedulers.get(key);
}

function reviveCard(saved, now) {
  if (!saved) return createEmptyCard(now);
  return {
    ...saved,
    due: new Date(saved.due),
    last_review: saved.last_review ? new Date(saved.last_review) : undefined,
  };
}

function saveCard(card) {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    learning_steps: card.learning_steps || 0,
    state: card.state,
    last_review: card.last_review ? new Date(card.last_review).toISOString() : null,
  };
}

// Records one answer. `entry` is the card's saved progress (or undefined for a new card);
// returns the new entry. A review that would land after the next test is pulled in to the day
// before it (or tomorrow when the test is that close).
export function reviewCard(entry, rating, now, { testDate = null, fuzz = true, maxDays = null } = {}) {
  const f = schedulerFor(retentionFor(now, testDate), fuzz, maxDays);
  let next = f.next(reviveCard(entry?.fsrs, now), now, rating).card;
  if (testDate && startOfDay(testDate) > startOfDay(now)) {
    const dayBefore = addDays(startOfDay(testDate), -1);
    const tomorrow = addDays(startOfDay(now), 1);
    const latest = dayBefore > tomorrow ? dayBefore : tomorrow;
    if (next.due > latest) {
      next = { ...next, due: latest, scheduled_days: daysBetween(now, latest) };
    }
  }
  // FSRS leaves a new card's first long interval uncapped, so a steady plan's recheck days are held here
  if (maxDays && next.due > addDays(now, maxDays)) {
    next = { ...next, due: addDays(now, maxDays), scheduled_days: maxDays };
  }
  return { ...(entry || {}), fsrs: saveCard(next), last: rating };
}

// Starred cards come back sooner: once their chance of recall drops below this
export const STARRED_RECALL = 0.95;

export function isDue(entry, now) {
  if (!entry?.fsrs) return false;
  if (new Date(entry.fsrs.due) < addDays(startOfDay(now), 1)) return true;
  return Boolean(entry.starred) && recallChance(entry, now) < STARRED_RECALL;
}

// Chance (0 to 1) the card is remembered at `when`; 0 for a card never studied
export function recallChance(entry, when) {
  if (!entry?.fsrs) return 0;
  const card = reviveCard(entry.fsrs, when);
  if (card.state === State.New) return 0;
  return schedulerFor(BASE_RETENTION, false).retrievability(card, when);
}

// The level shown to learners: 0 new, 1 just learned or missed, then 2 to 5 as the memory gets
// stronger (stability: days until recall drops to 90%)
export function levelOf(entry) {
  const saved = entry?.fsrs;
  if (!saved || saved.state === State.New) return 0;
  if (saved.state !== State.Review || (entry.last === Rating.Again && saved.stability < 3)) return 1;
  if (saved.stability < 3) return 2;
  if (saved.stability < 10) return 3;
  if (saved.stability < 30) return 4;
  return 5;
}

export const LEVEL_NAMES = ["New", "Level 1", "Level 2", "Level 3", "Level 4", "Level 5"];

// --- Units and the daily plan ---

// How many tiers of a unit are open: tier 0 is the verse card, tiers 1 and up its questions.
// `perVerse` 0 means every question at once.
export function openTiers(unitProgress, plan) {
  const per = Number(plan.questionsPerVerse) || 0;
  if (plan.cardTypes === "verses") return 0;
  if (!per) return Infinity;
  return Number(unitProgress?.tiers) || per;
}

function unitCards(unit, deck, progress, plan) {
  const tiers = openTiers(progress.units?.[unit.key], plan);
  return unit.cardIds.map((id) => deck.byId.get(id)).filter((card) => card && card.tier <= tiers);
}

// Opens more questions in a unit once everything open in it is at level 3 or higher.
// Returns the units whose tier count changed (to save), as { key: tiers }.
export function unlockSteadyUnits(deck, progress, plan) {
  const per = Number(plan.questionsPerVerse) || 0;
  const changed = {};
  if (plan.cardTypes === "verses" || !per) return changed;
  for (const unit of deck.units) {
    const unitProgress = progress.units?.[unit.key];
    if (!unitProgress?.introduced) continue;
    const tiers = openTiers(unitProgress, plan);
    const maxTier = Math.max(...unit.cardIds.map((id) => deck.byId.get(id)?.tier ?? 0));
    if (tiers >= maxTier) continue;
    const open = unitCards(unit, deck, progress, plan);
    if (open.length && open.every((card) => levelOf(progress.cards?.[card.id]) >= 3)) {
      changed[unit.key] = tiers + per;
    }
  }
  return changed;
}

// Verses a learner already knew (marked or checked as known) don't use up the week's new verses
export function unitsIntroducedSince(progress, sinceDate) {
  const since = dayKey(sinceDate);
  return Object.values(progress.units || {}).filter((u) => u.introduced && !u.known && u.introduced >= since).length;
}

// --- The steady plan: a fixed share of the verses each weekday, every verse rechecked on a rhythm ---

export const VALIDATE_DAYS_DEFAULT = 7;
export const VALIDATE_DAYS_MAX = 30;
export const BUFFER_DAYS_MAX = 28;
// Learning ends this many days before the first test, plus the plan's buffer
export const FINISH_BEFORE_TEST_DAYS = 7;

export function isSteady(plan) {
  return plan?.mode === "steady";
}

function clampDays(value, fallback, min, max) {
  const days = Math.round(Number(value));
  return Number.isFinite(days) ? Math.max(min, Math.min(max, days)) : fallback;
}

// Every learned verse is checked at least this often (1 to 30 days, 7 unless the plan says otherwise)
export function validateDaysFor(plan) {
  return clampDays(plan?.validateDays, VALIDATE_DAYS_DEFAULT, 1, VALIDATE_DAYS_MAX);
}

// Spare days left before the finish date (0 to 28)
export function bufferDaysFor(plan) {
  return clampDays(plan?.bufferDays, 0, 0, BUFFER_DAYS_MAX);
}

export function isWeekday(date) {
  const day = new Date(date).getDay();
  return day >= 1 && day <= 5;
}

// Monday-to-Friday days from `from` to `to`, both counted; 0 when `to` is before `from`
export function weekdaysBetween(from, to) {
  const end = startOfDay(to);
  let count = 0;
  for (let d = startOfDay(from); d <= end; d = addDays(d, 1)) if (isWeekday(d)) count += 1;
  return count;
}

// The last day to learn new verses: a week before the test, less any buffer
export function finishDay(testDate, bufferDays = 0) {
  return addDays(startOfDay(testDate), -(FINISH_BEFORE_TEST_DAYS + Math.max(0, Number(bufferDays) || 0)));
}

// What a first test date means for `totalVerses` starting today. perDay is the verses to learn each
// weekday (all of them at once when there is no time left, `late`), perWeek the same over five
// weekdays, for plans that set a weekly pace.
export function planPace({ totalVerses, now, testDate, bufferDays = 0 }) {
  const total = Math.max(0, Number(totalVerses) || 0);
  if (!testDate) return null;
  const finish = finishDay(testDate, bufferDays);
  const learnDays = weekdaysBetween(now, finish);
  const late = learnDays <= 0;
  const perDay = late ? total : Math.ceil(total / learnDays);
  return {
    finish,
    learnDays,
    late,
    daysToTest: daysBetween(now, testDate),
    perDay,
    perWeek: Math.max(1, late ? total : Math.ceil((total * 5) / learnDays)),
  };
}

// New verses allowed today on a steady plan: what is left, over the weekdays left through the finish
// day. A day's share doesn't change as the day goes on, a missed day is spread over the days left,
// and weekends are free of new verses until the finish day has passed.
function steadyUnitsToday(plan, progress, now, remaining) {
  const today = dayKey(now);
  const introducedToday = Object.values(progress.units || {}).filter((u) => u.introduced === today && !u.known).length;
  const extra = progress.extraNew?.day === today ? Number(progress.extraNew.units) || 0 : 0;
  const test = nextTestDate(plan.testDates, now);
  let quota;
  if (!test) {
    quota = isWeekday(now) ? Math.max(0, Number(plan.versesPerDay) || 0) : 0;
  } else {
    const left = weekdaysBetween(now, finishDay(test, bufferDaysFor(plan)));
    if (left <= 0) quota = remaining + introducedToday;
    else quota = isWeekday(now) ? Math.ceil((remaining + introducedToday) / left) : 0;
  }
  return Math.max(0, quota - introducedToday) + extra;
}

// New verses allowed today: a day's share of the weekly pace, never more than the week allows.
// `remaining` is how many verses are still to start (the steady plan needs it).
export function newUnitsToday(plan, progress, now, remaining = 0) {
  if (isSteady(plan)) return steadyUnitsToday(plan, progress, now, remaining);
  const perWeek = Math.max(0, Number(plan.versesPerWeek) || 0);
  if (!perWeek) return 0;
  const today = dayKey(now);
  const introducedToday = Object.values(progress.units || {}).filter((u) => u.introduced === today && !u.known).length;
  const lastWeek = unitsIntroducedSince(progress, addDays(now, -6));
  const daily = Math.ceil(perWeek / 7);
  const extra = progress.extraNew?.day === today ? Number(progress.extraNew.units) || 0 : 0;
  return Math.max(0, Math.min(daily - introducedToday, perWeek - lastWeek) + extra);
}

function secondsFor(card, isNew) {
  return (SECONDS[card.kind] || 15) + (isNew ? SECONDS.newExtra : 0);
}

// Today's session: due cards weakest first, then cards newly opened in units already started,
// then new units at the plan's pace, all within the time limit.
// Returns { queue: [cardId], newUnits: [unitKey], dueCount, dueLeft, newCount, minutes }.
export function buildSession(deck, progress, plan, now, { minutes = plan.sessionMinutes || 15, rng = Math.random } = {}) {
  const limit = minutes * 60;
  const cardsProgress = progress.cards || {};
  const due = [];
  const opened = [];
  for (const unit of deck.units) {
    if (!progress.units?.[unit.key]?.introduced) continue;
    for (const card of unitCards(unit, deck, progress, plan)) {
      const entry = cardsProgress[card.id];
      if (!entry?.fsrs) opened.push(card);
      else if (isDue(entry, now)) due.push(card);
    }
  }
  due.sort((a, b) => recallChance(cardsProgress[a.id], now) - recallChance(cardsProgress[b.id], now));

  const queue = [];
  let used = 0;
  let dueTaken = 0;
  for (const card of due) {
    if (used >= limit) break;
    queue.push(card.id);
    used += secondsFor(card, false);
    dueTaken += 1;
  }
  // Which review cards make today's session is still decided by how likely they are to be forgotten;
  // the shuffle only mixes the order they come in, so known and newly learned verses are mixed up.
  if (plan.shuffle) shuffleInPlace(queue, rng);
  let newCount = 0;
  for (const card of opened) {
    if (used >= limit) break;
    queue.push(card.id);
    used += secondsFor(card, true);
    newCount += 1;
  }
  const newUnits = [];
  const remaining = deck.units.filter((u) => !progress.units?.[u.key]?.introduced && unitCards(u, deck, progress, plan).length).length;
  let budget = newUnitsToday(plan, progress, now, remaining);
  for (const unit of deck.units) {
    if (budget <= 0 || used >= limit) break;
    if (progress.units?.[unit.key]?.introduced) continue;
    const cards = unitCards(unit, deck, progress, plan);
    if (!cards.length) continue;
    newUnits.push(unit.key);
    for (const card of cards) {
      queue.push(card.id);
      used += secondsFor(card, true);
      newCount += 1;
    }
    budget -= 1;
  }
  return {
    queue,
    newUnits,
    dueCount: due.length,
    dueLeft: due.length - dueTaken,
    newCount,
    minutes: Math.max(1, Math.round(used / 60)),
  };
}

// --- Verses learned away from Flash Cards ---

// Marked-known cards come back for their first check spread over these days, a few a day. The last
// day is the plan's `knownDays` (16 unless the learner chose another), at least 3 and at most 60.
export const KNOWN_FIRST_CHECK_START = 3;
export const KNOWN_DAYS_DEFAULT = 16;
export const KNOWN_DAYS_MAX = 60;
export function knownDaysFor(plan) {
  const days = Math.round(Number(plan?.knownDays));
  if (!Number.isFinite(days)) return KNOWN_DAYS_DEFAULT;
  return Math.max(KNOWN_FIRST_CHECK_START, Math.min(KNOWN_DAYS_MAX, days));
}

// Fisher-Yates, in place. `rng` returns a number in [0, 1), so tests can pass a fixed one.
export function shuffleInPlace(list, rng = Math.random) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
const TOP_RUNG = 3;

// The units (verses) that cover any of `ranges`, in study order
export function unitsInRanges(deck, ranges, rangeCovers) {
  return deck.units.filter(
    (unit) => unit.verse && ranges.some((range) => rangeCovers(range, unit.verse.bookId, unit.verse.chapter, unit.verse.verse))
  );
}

// "I already know these": each open card of these units that hasn't been studied gets a first
// review as recalled (Good, not Easy, since nobody checked yet), with its first check spread over
// the next days (the plan's `knownDays`, 16 by default) instead of all on one day, and never after the next test. Verse cards start at
// the top of the ladder (from memory). A miss at that check sends the card back to learning.
// Returns { cards, units, count } to merge into progress; studied cards are left as they are.
export function markKnown(deck, progress, plan, unitKeys, now, { testDate = null } = {}) {
  const wanted = new Set(unitKeys);
  // A steady plan rechecks everything within its recheck days, so the first check comes by then too
  const cap = isSteady(plan) ? validateDaysFor(plan) : null;
  const last = Math.min(knownDaysFor(plan), cap || Infinity);
  const first = Math.min(KNOWN_FIRST_CHECK_START, last);
  const span = last - first + 1;
  const today = startOfDay(now);
  const cards = {};
  const units = {};
  let count = 0;
  for (const unit of deck.units) {
    if (!wanted.has(unit.key)) continue;
    for (const card of unitCards(unit, deck, progress, plan)) {
      const existing = progress.cards?.[card.id];
      if (existing?.fsrs) continue;
      const entry = reviewCard(existing, Rating.Good, now, { testDate, fuzz: false, maxDays: cap });
      let due = addDays(today, first + (count % span));
      if (testDate && startOfDay(testDate) > today) {
        const dayBefore = addDays(startOfDay(testDate), -1);
        if (due > dayBefore) due = dayBefore > today ? dayBefore : addDays(today, 1);
      }
      entry.fsrs = { ...entry.fsrs, due: due.toISOString(), scheduled_days: daysBetween(now, due) };
      entry.known = "marked";
      if (card.kind === "verse") entry.rung = TOP_RUNG;
      cards[card.id] = entry;
      count += 1;
    }
    const unitProgress = progress.units?.[unit.key];
    if (!unitProgress?.introduced) units[unit.key] = { ...unitProgress, introduced: dayKey(now), known: true };
  }
  return { cards, units, count };
}

// A check of a verse the learner says they know: recalled well counts as a strong first review
// (Easy), recalled with slips as an ordinary one (Good), and a miss records nothing, so the verse
// is simply learned later at the plan's pace. Returns { card, unit } or null for a miss.
export function recordPlacement(entry, unitProgress, rating, now, { testDate = null, isVerse = true, maxDays = null } = {}) {
  if (rating === Rating.Again) return null;
  const strong = rating === Rating.Good || rating === Rating.Easy;
  const card = reviewCard(entry, strong ? Rating.Easy : Rating.Good, now, { testDate, maxDays });
  card.known = "checked";
  if (isVerse) card.rung = strong ? TOP_RUNG : TOP_RUNG - 1;
  const unit = unitProgress?.introduced ? null : { ...unitProgress, introduced: dayKey(now), known: true };
  return { card, unit };
}

// Where a missed card goes back in the queue: a few cards later, so it is recalled again
// before the session ends (successive relearning)
export function requeuePosition(queueLength, gap = 3) {
  return Math.min(queueLength, gap);
}

// Level counts and a test-readiness estimate for a set of cards
export function summarize(cards, progress, testDate) {
  const levels = [0, 0, 0, 0, 0, 0];
  let chanceSum = 0;
  for (const card of cards) {
    const entry = progress.cards?.[card.id];
    levels[levelOf(entry)] += 1;
    if (testDate) chanceSum += recallChance(entry, testDate);
  }
  return {
    levels,
    total: cards.length,
    ready: testDate && cards.length ? Math.round((chanceSum / cards.length) * 100) : null,
  };
}

// The options for scoring an answer on this plan: the next test, and a steady plan's recheck cap
export function reviewOptions(plan, now) {
  return { testDate: nextTestDate(plan.testDates, now), maxDays: isSteady(plan) ? validateDaysFor(plan) : null };
}
