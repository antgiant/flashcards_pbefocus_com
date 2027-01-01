// Checking typed or spoken answers. PBE doesn't mark an answer wrong for spelling unless the slip
// makes it unclear which answer was meant, so words are compared with Quiz's forgiving matcher
// (sounds alike and spelled alike, but Jude is never Judah) and word forms (make/making) count.
// Speech recognition gives words without punctuation or capitals, which this ignores too.
// Pure: no DOM, no storage.
import { gradeWritten } from "./quiz/answer-grader.js";
import { matchesWithSlips } from "./quiz/answer-match.js";
import { normalizeAnswer, normalizeText } from "./quiz/utils.js";
import { mergeNumberWords } from "./quiz/number-words.js";
import { stemmer } from "../vendor/spelling.js";
import { Rating } from "./scheduler.js";

const THRESHOLD_GOOD = 0.95;
const THRESHOLD_HARD = 0.8;

// Words as compared: lower case, no punctuation, and numbers as digits whether they were said or
// typed in words or digits ("three", "3", "twenty-one", "21" all match), which speech recognition mixes
export function words(text) {
  return normalizeAnswer(text).split(" ").filter(Boolean);
}

export function sameWord(said, expected) {
  if (said === expected) return true;
  if (stemmer(said) === stemmer(expected)) return true;
  return matchesWithSlips(said, expected);
}

// Longest common subsequence of the two word lists, with forgiving word matches. Returns a flag
// per expected word: was it said, in order?
export function alignWords(expected, said) {
  const n = expected.length;
  const m = said.length;
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = sameWord(said[j], expected[i])
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const found = new Array(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (sameWord(said[j], expected[i]) && table[i][j] === table[i + 1][j + 1] + 1) {
      found[i] = true;
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return found;
}

function ratingForShare(share, good = THRESHOLD_GOOD, hard = THRESHOLD_HARD) {
  if (share >= good) return Rating.Good;
  if (share >= hard) return Rating.Hard;
  return Rating.Again;
}

// A whole verse said or typed from memory. Extra words said are not counted against it; every
// verse word missed is. Returns { share, rating, marks: [{ word, ok }] } with the verse's own words.
export function gradeVerse(verseText, saidText) {
  const display = String(verseText || "").split(/\s+/).filter(Boolean);
  // A display word can hold more than one spoken word ("well-pleased"), and punctuation none. A number
  // can take several display words ("five thousand"): it is one word to match, and marks them all
  const spoken = display.flatMap((token, index) => normalizeText(token).split(" ").filter(Boolean).map((word) => ({ word, index })));
  const keep = [];
  let at = 0;
  for (const group of mergeNumberWords(spoken.map((entry) => entry.word))) {
    keep.push({ word: group.text, indexes: spoken.slice(at, at + group.count).map((entry) => entry.index) });
    at += group.count;
  }
  const said = words(saidText);
  const found = alignWords(
    keep.map((entry) => entry.word),
    said
  );
  const ok = new Array(display.length).fill(true);
  keep.forEach((entry, k) => {
    if (!found[k]) entry.indexes.forEach((index) => { ok[index] = false; });
  });
  const share = keep.length ? found.filter(Boolean).length / keep.length : 0;
  return { share, rating: ratingForShare(share), marks: display.map((word, index) => ({ word, ok: ok[index] })) };
}

// A blanked verse: only the blanked words count, said in any order and with or without the rest
// of the verse around them
export function gradeBlanks(blankWords, saidText) {
  const said = words(saidText);
  const remaining = [...said];
  const marks = (blankWords || []).map((blank) => {
    const target = words(blank).join(" ");
    const at = remaining.findIndex((word) => sameWord(word, target));
    if (at >= 0) remaining.splice(at, 1);
    return { word: blank, ok: at >= 0 };
  });
  const share = marks.length ? marks.filter((mark) => mark.ok).length / marks.length : 0;
  return { share, rating: ratingForShare(share, 1, 0.66), marks };
}

// A question's answer, with partial credit by key words (Quiz's grader)
export function gradeAnswer(answer, saidText, points = 1) {
  const result = gradeWritten(answer, saidText, points);
  const share = points ? result.awarded / points : 0;
  const rating = share >= 1 ? Rating.Good : result.awarded > 0 ? Rating.Hard : Rating.Again;
  return { ...result, share, rating };
}

// The grade buttons a learner sees. Two buttons map to Again and Good.
export function gradeButtons(count) {
  return count === 4
    ? [
        { rating: Rating.Again, label: "Again" },
        { rating: Rating.Hard, label: "Hard" },
        { rating: Rating.Good, label: "Good" },
        { rating: Rating.Easy, label: "Easy" },
      ]
    : [
        { rating: Rating.Again, label: "Missed it" },
        { rating: Rating.Good, label: "Got it" },
      ];
}

// With two buttons, Hard counts as Got it
export function suggestedButton(rating, count) {
  if (count === 4) return rating;
  return rating === Rating.Again ? Rating.Again : Rating.Good;
}
