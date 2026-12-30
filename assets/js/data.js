// Questions and verse text. Questions come from Quiz's published season packs, so both sites use
// the same reviewed questions and a fix in Quiz reaches Flash Cards too. Verse text is NKJV from
// bolls.life, as in Quiz. Both are kept in IndexedDB, so a season works offline once loaded.
import * as db from "./db.js";
import { cleanVerseText } from "./quiz/question-formatters.js";
import { DATES_URL } from "./test-dates.js";

export const QUIZ_DATA_BASE = "https://quiz.pbefocus.com/questions/v1/";
const NKJV_CHAPTER_API = "https://bolls.life/get-text/NKJV";

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${response.status} loading ${url}`);
  return response.json();
}

// Fresh copy when online, the saved one when not
async function cachedJson(key, url) {
  try {
    const data = await fetchJson(url);
    db.set(key, data).catch(() => {});
    return data;
  } catch (error) {
    const saved = await db.get(key);
    if (saved) return saved;
    throw error;
  }
}

// The posted competition dates, fresh when online and the saved copy when not; null when neither
export async function loadCompetitionDates() {
  try {
    return await cachedJson("data:competitions", DATES_URL);
  } catch {
    return null;
  }
}

export async function loadCatalog() {
  const [index, manifest] = await Promise.all([
    cachedJson("data:pack-index", `${QUIZ_DATA_BASE}packs/index.json`),
    cachedJson("data:manifest", `${QUIZ_DATA_BASE}manifest.json`),
  ]);
  const bookNames = new Map();
  const verseCounts = new Map();
  for (const book of manifest.books || []) {
    bookNames.set(book.id, book.name);
    for (const chapter of book.chapters || []) {
      if (chapter.number > 0 && chapter.verses) verseCounts.set(`${book.id}:${chapter.number}`, chapter.verses);
    }
  }
  const years = Object.keys(index.years || {}).sort().reverse();
  return { index, years, bookNames, verseCounts };
}

// The season's questions by "book:chapter", from the pack named in the index (saved by its hash)
export async function loadSeason(catalog, yearId) {
  const entry = catalog.index.years?.[yearId];
  if (!entry) throw new Error(`No questions for ${yearId}`);
  const key = `data:pack:${yearId}`;
  const saved = await db.get(key);
  let pack = saved?.hash === entry.hash ? saved.pack : null;
  if (!pack) {
    try {
      pack = await fetchJson(`${QUIZ_DATA_BASE}${entry.path}`);
      db.set(key, { hash: entry.hash, pack }).catch(() => {});
    } catch (error) {
      if (!saved?.pack) throw error;
      pack = saved.pack;
    }
  }
  const chapters = new Map(Object.entries(pack.chapters || {}));
  // Chapters of the season in Bible order, for the chapter picker
  const seasonChapters = [...chapters.keys()]
    .map((k) => {
      const [bookId, chapter] = k.split(":");
      return { bookId, chapter: Number(chapter), verses: catalog.verseCounts.get(k) || 0 };
    })
    .filter((c) => c.chapter > 0 && c.verses > 0)
    .sort((a, b) => Number(a.bookId.split("-")[0]) - Number(b.bookId.split("-")[0]) || a.chapter - b.chapter);
  return { yearId, chapters, seasonChapters };
}

function parseVerses(data) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.verses) ? data.verses : [];
  const out = new Map();
  for (const entry of list) {
    const verse = Number(entry?.verse ?? entry?.verse_nr ?? entry?.nr);
    const text = cleanVerseText(entry?.text ?? entry?.text_nr ?? "");
    if (Number.isFinite(verse) && text) out.set(verse, text);
  }
  return out;
}

const chapterRequests = new Map();

// A chapter's NKJV verses as Map(verse -> text)
export function loadChapterText(bookId, chapter) {
  const key = `nkjv:${bookId}:${chapter}`;
  if (!chapterRequests.has(key)) {
    const request = (async () => {
      const saved = await db.get(key);
      if (saved) return new Map(saved);
      const numeric = Number(String(bookId).split("-")[0]);
      let lastError;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const verses = parseVerses(await fetchJson(`${NKJV_CHAPTER_API}/${numeric}/${chapter}/`));
          if (verses.size) {
            db.set(key, [...verses]).catch(() => {});
            return verses;
          }
        } catch (error) {
          lastError = error;
        }
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
      throw lastError || new Error("Verse text unavailable");
    })();
    request.catch(() => chapterRequests.delete(key));
    chapterRequests.set(key, request);
  }
  return chapterRequests.get(key);
}

export async function verseText(bookId, chapter, verse, endVerse = verse) {
  const verses = await loadChapterText(bookId, chapter);
  const parts = [];
  for (let v = verse; v <= endVerse; v += 1) if (verses.get(v)) parts.push(verses.get(v));
  return parts.join(" ");
}
