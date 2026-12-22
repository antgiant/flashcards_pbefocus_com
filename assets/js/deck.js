// The cards of a study plan, built from the season's question pack (shared with Quiz) and the
// chapters' verse counts. Pure: no DOM, no storage, so it runs under `node --test`.
//
// A "unit" is one verse with the question cards that belong to it (or one card of a custom set).
// New material is introduced a unit at a time, at the plan's pace in verses per week.

export const CARD_TYPES = ["verses", "mixed", "questions"];
export const DEFAULT_QUESTIONS_PER_VERSE = 2;
const DIFFICULTY_ORDER = { easy: 0, medium: 1, hard: 2 };

export function verseKey(bookId, chapter, verse) {
  return `${bookId}:${chapter}:${verse}`;
}

export function verseCardId(bookId, chapter, verse) {
  return `v:${verseKey(bookId, chapter, verse)}`;
}

export function questionCardId(questionId) {
  return `q:${questionId}`;
}

export function customCardId(setId, index) {
  return `c:${setId}:${index}`;
}

// Book ids start with their order in the Bible ("41-mark"), so they sort by that number
export function bookOrder(bookId) {
  const n = Number(String(bookId).split("-")[0]);
  return Number.isFinite(n) ? n : 999;
}

// A range is { book, chapter } for a whole chapter or { book, chapter, from, to } for verses,
// the same shape the shared team and block settings use.
export function rangeCovers(range, bookId, chapter, verse) {
  if (range.book !== bookId || Number(range.chapter) !== Number(chapter)) return false;
  if (range.from == null && range.to == null) return true;
  const from = Number(range.from ?? 1);
  const to = Number(range.to ?? from);
  return verse >= from && verse <= to;
}

export function inRanges(ranges, bookId, chapter, verse) {
  return (ranges || []).some((range) => rangeCovers(range, bookId, chapter, verse));
}

// Every verse the ranges cover, in Bible order, once each. `verseCounts` maps "book:chapter" to
// the chapter's number of verses.
export function versesInScope(ranges, verseCounts) {
  const seen = new Set();
  const out = [];
  for (const range of ranges || []) {
    const total = Number(verseCounts.get(`${range.book}:${range.chapter}`) || 0);
    if (!total) continue;
    const from = range.from == null ? 1 : Math.max(1, Number(range.from));
    const to = range.to == null ? total : Math.min(total, Number(range.to));
    for (let verse = from; verse <= to; verse += 1) {
      const key = verseKey(range.book, range.chapter, verse);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ bookId: range.book, chapter: Number(range.chapter), verse });
    }
  }
  return out.sort(
    (a, b) => bookOrder(a.bookId) - bookOrder(b.bookId) || a.chapter - b.chapter || a.verse - b.verse
  );
}

export function refLabel(bookName, chapter, from, to = from) {
  return to && to !== from ? `${bookName} ${chapter}:${from}-${to}` : `${bookName} ${chapter}:${from}`;
}

// Questions for one verse, easiest first, then fewest points (shorter answers first)
function sortQuestions(questions) {
  return [...questions].sort(
    (a, b) =>
      (DIFFICULTY_ORDER[a.difficulty] ?? 1) - (DIFFICULTY_ORDER[b.difficulty] ?? 1) ||
      (Number(a.points) || 1) - (Number(b.points) || 1) ||
      String(a.id).localeCompare(String(b.id))
  );
}

// `chapters` maps "book:chapter" to the pack's chapter object ({ book, questions: [...] }).
// Returns { cards, units }: cards by id order of study, units in the order they are introduced.
export function buildDeck({
  ranges,
  verseCounts,
  chapters,
  bookNames = new Map(),
  cardTypes = "verses",
  customSets = [],
}) {
  const withVerses = cardTypes !== "questions";
  const withQuestions = cardTypes !== "verses";
  const cards = [];
  const units = [];

  // Questions grouped by the verse they start at
  const questionsByVerse = new Map();
  if (withQuestions) {
    for (const [key, chapterJson] of chapters || []) {
      const [bookId, chapterText] = key.split(":");
      const chapter = Number(chapterText);
      for (const question of chapterJson?.questions || []) {
        const start = Number(question?.ref?.startVerse);
        if (!question?.id || !Number.isInteger(start) || !question.question || !question.answer) continue;
        const vKey = verseKey(bookId, chapter, start);
        if (!questionsByVerse.has(vKey)) questionsByVerse.set(vKey, []);
        questionsByVerse.get(vKey).push(question);
      }
    }
  }

  for (const { bookId, chapter, verse } of versesInScope(ranges, verseCounts)) {
    const vKey = verseKey(bookId, chapter, verse);
    const bookName = bookNames.get(bookId) || bookId;
    const unit = { key: `u:${vKey}`, verse: { bookId, chapter, verse }, cardIds: [] };
    if (withVerses) {
      const card = {
        id: verseCardId(bookId, chapter, verse),
        kind: "verse",
        unitKey: unit.key,
        tier: 0,
        bookId,
        chapter,
        verse,
        ref: refLabel(bookName, chapter, verse),
      };
      cards.push(card);
      unit.cardIds.push(card.id);
    }
    sortQuestions(questionsByVerse.get(vKey) || []).forEach((question, index) => {
      const end = Number(question.ref?.endVerse) || verse;
      const card = {
        id: questionCardId(question.id),
        kind: "question",
        unitKey: unit.key,
        // Tier 1 is the first question of the verse; tiers unlock a few at a time
        tier: index + 1,
        bookId,
        chapter,
        verse,
        endVerse: end,
        ref: refLabel(bookName, chapter, verse, end),
        question: question.question,
        answer: question.answer,
        points: Number(question.points) || 1,
        difficulty: question.difficulty || "medium",
      };
      cards.push(card);
      unit.cardIds.push(card.id);
    });
    if (unit.cardIds.length) units.push(unit);
  }

  for (const set of customSets || []) {
    (set.cards || []).forEach((entry, index) => {
      if (!entry?.front || !entry?.back) return;
      const card = {
        id: customCardId(set.id, index),
        kind: "custom",
        unitKey: `u:c:${set.id}:${index}`,
        tier: 0,
        setName: set.name,
        ref: entry.ref || set.name,
        question: entry.front,
        answer: entry.back,
        points: Number(entry.points) || 1,
      };
      cards.push(card);
      units.push({ key: card.unitKey, cardIds: [card.id] });
    });
  }

  return { cards, units, byId: new Map(cards.map((card) => [card.id, card])) };
}

// "Mark 1:1-20; 1 Peter 2, Mark 3:5" -> ranges. Book names come from the season (`bookNames`
// maps id -> name). Returns { ranges, unknown: [parts it couldn't read] }.
export function parseRanges(text, bookNames) {
  const byName = new Map([...bookNames].map(([id, name]) => [name.toLowerCase().replace(/\s+/g, " "), id]));
  const ranges = [];
  const unknown = [];
  for (const raw of String(text || "").split(/[;,\n]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const match = part.match(/^(.*?)\s*(\d+)(?::(\d+)(?:\s*-\s*(\d+))?)?$/);
    const bookId = match && byName.get(match[1].trim().toLowerCase().replace(/\s+/g, " "));
    if (!bookId) {
      unknown.push(part);
      continue;
    }
    const range = { book: bookId, chapter: Number(match[2]) };
    if (match[3]) {
      range.from = Number(match[3]);
      range.to = Number(match[4] || match[3]);
      if (range.to < range.from) [range.from, range.to] = [range.to, range.from];
    }
    ranges.push(range);
  }
  return { ranges, unknown };
}

export function formatRanges(ranges, bookNames) {
  return (ranges || [])
    .map((r) => {
      const name = bookNames.get(r.book) || r.book;
      if (r.from == null) return `${name} ${r.chapter}`;
      return r.to && r.to !== r.from ? `${name} ${r.chapter}:${r.from}-${r.to}` : `${name} ${r.chapter}:${r.from}`;
    })
    .join("; ");
}
