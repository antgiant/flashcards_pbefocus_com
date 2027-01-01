import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { gradeVerse, gradeBlanks, gradeAnswer, alignWords, words } from "../assets/js/grading.js";
import { Rating } from "../assets/js/scheduler.js";
import { cueFor, firstLetters, nextRung } from "../assets/js/ladder.js";

const verse = "The beginning of the gospel of Jesus Christ, the Son of God.";

test("a verse said by speech recognition, lower case and no punctuation, is right", () => {
  const result = gradeVerse(verse, "the beginning of the gospel of jesus christ the son of god");
  assert.equal(result.rating, Rating.Good);
  assert.ok(result.marks.every((m) => m.ok));
});

test("spelling slips are forgiven, a different word is not", () => {
  assert.equal(gradeVerse(verse, "The begining of the gospil of Jesus Christ, the Son of God").rating, Rating.Good);
  const wrong = gradeVerse("Jude, a bondservant of Jesus Christ", "Judah a bondservant of Jesus Christ");
  assert.equal(wrong.marks[0].ok, false);
});

test("missing words lower the grade and are marked", () => {
  const result = gradeVerse(verse, "The beginning of the gospel of Jesus Christ");
  assert.equal(result.rating, Rating.Again);
  assert.deepEqual(result.marks.filter((m) => !m.ok).map((m) => m.word), ["the", "Son", "of", "God."]);
});

test("numbers said as digits match number words", () => {
  assert.deepEqual(words("the 12 disciples"), ["the", "12", "disciples"]);
  assert.equal(gradeVerse("He appointed twelve,", "he appointed 12").rating, Rating.Good);
});

test("alignWords keeps order", () => {
  assert.deepEqual(alignWords(["a", "b", "c"], ["c", "a", "b"]), [true, true, false]);
});

test("blanks: only the blanked words count, in any order", () => {
  assert.equal(gradeBlanks(["gospel", "Christ"], "Christ and the gospel").rating, Rating.Good);
  assert.equal(gradeBlanks(["gospel", "Christ", "Son"], "gospel Christ").rating, Rating.Hard);
  assert.equal(gradeBlanks(["gospel", "Christ"], "nothing").rating, Rating.Again);
});

test("question answers earn partial credit by key words", () => {
  assert.equal(gradeAnswer("Jesus Christ, the Son of God", "jesus christ the son of god", 2).rating, Rating.Good);
  assert.equal(gradeAnswer("Jesus Christ, the Son of God", "jesus christ", 2).rating, Rating.Hard);
  assert.equal(gradeAnswer("the Son of God", "Moses", 1).rating, Rating.Again);
});

test("ladder cues fade: blanks, more blanks, first letters, reference", () => {
  const a = cueFor(verse, 0, "x");
  const b = cueFor(verse, 1, "x");
  assert.equal(a.kind, "blanks");
  assert.ok(b.words.length > a.words.length);
  assert.equal(cueFor(verse, 2).kind, "letters");
  assert.equal(cueFor(verse, 3).kind, "ref");
  assert.equal(firstLetters("In the beginning, God."), "I t b, G.");
  assert.equal(nextRung(3, Rating.Again), 2);
  assert.equal(nextRung(3, Rating.Good), 3);
  assert.deepEqual(cueFor(verse, 0, "same"), cueFor(verse, 0, "same"));
});

test("numbers count whether they are said or typed in words or digits", async () => {
  const { gradeVerse, gradeBlanks, gradeAnswer } = await import("../assets/js/grading.js");
  assert.equal(gradeVerse("He fed five thousand men", "he fed 5000 men").share, 1);
  assert.equal(gradeVerse("after three days", "after 3 days").share, 1);
  assert.equal(gradeVerse("for twenty-one days", "for twenty one days").share, 1);
  assert.equal(gradeVerse("for twenty-one days", "for 21 days").share, 1);
  assert.ok(gradeVerse("for twenty-one days", "for 22 days").share < 1);
  assert.equal(gradeBlanks(["forty"], "40").share, 1);
  assert.equal(gradeAnswer("Twenty-one days", "21 days").awarded, 1);
});

test("a number of several verse words is one word to say, and marks all of them", async () => {
  const { gradeVerse } = await import("../assets/js/grading.js");
  const missed = gradeVerse("fed five thousand men", "fed men");
  assert.deepEqual(missed.marks.map((m) => m.ok), [true, false, false, true]);
  assert.equal(gradeVerse("the hundred and twenty disciples", "the 120 disciples").share, 1);
});
