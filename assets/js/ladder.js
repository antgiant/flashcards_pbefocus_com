// The verse ladder: each time a verse is recalled, its prompt shows less of it (diminishing cues).
//   rung 0: about a third of the meaningful words blanked
//   rung 1: about two thirds blanked
//   rung 2: first letters only
//   rung 3: the reference alone
// A miss steps back one rung. Blanks come from Quiz's blank engine, seeded so the same verse
// blanks the same way within a day. Pure: no DOM, no storage.
import { blankableWordCount, buildBlankedVerse, hashString, makeRng } from "./quiz/blank-engine.js";
import { cleanVerseText } from "./quiz/question-formatters.js";
import { Rating } from "./scheduler.js";

export const TOP_RUNG = 3;
export const RUNG_NAMES = ["Fill the blanks", "Fill more blanks", "First letters", "From memory"];
const BLANK_SHARE = [0.33, 0.66];

export function clampRung(rung) {
  const n = Math.floor(Number(rung) || 0);
  return Math.max(0, Math.min(TOP_RUNG, n));
}

export function nextRung(rung, rating) {
  if (rating === Rating.Again) return clampRung(rung - 1);
  if (rating === Rating.Hard) return clampRung(rung);
  return clampRung(rung + 1);
}

// "In the beginning was the Word," -> "I t b w t W,"
export function firstLetters(text) {
  return cleanVerseText(text)
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const match = word.match(/^([^A-Za-z0-9]*)([A-Za-z0-9])[A-Za-z0-9'’-]*(.*)$/);
      return match ? `${match[1]}${match[2]}${match[3]}` : word;
    })
    .join(" ");
}

// The prompt for a rung: { kind: "blanks", segments, words } | { kind: "letters", text } | { kind: "ref" }
export function cueFor(verseText, rung, seedText = "") {
  const plain = cleanVerseText(verseText);
  const level = clampRung(rung);
  if (!plain || level >= TOP_RUNG) return { kind: "ref" };
  if (level === 2) return { kind: "letters", text: firstLetters(plain) };
  const count = Math.max(1, Math.round(blankableWordCount(plain) * BLANK_SHARE[level]));
  const rng = makeRng(hashString(`${seedText}|${level}|${plain}`));
  const { segments, words } = buildBlankedVerse({ text: plain, count, rng });
  if (!words.length) return { kind: "letters", text: firstLetters(plain) };
  return { kind: "blanks", segments, words };
}
