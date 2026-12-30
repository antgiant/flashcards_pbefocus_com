# PBE Flash Cards (Static Site)

Flash Cards is the memorization part of the [PBEfocus.com](https://pbefocus.com) family, for
Pathfinder Bible Experience students and teams. Served at https://flashcards.pbefocus.com via
GitHub Pages (`CNAME`). **In testing**: the app opens only after the shared tester password
(`assets/js/gate.js` with `tester-gate.js`, a copy of `pbefocus.com/tester-gate.js`; a right password on
any PBEfocus.com testing site is remembered on all of them), the page asks search engines not to index it, and the shared site menu
still hides it (`live: false` in `pbefocus.com/site-nav.js`).

Static HTML/CSS/JS, no build step, no backend. Preview with `python3 -m http.server` and open
http://localhost:8000 (the service worker only registers over https).

## How it works

- **Cards:** verse cards by default (the reference on the front, the NKJV verse on the back), with
  questions as an option: verses and questions, or questions only. Questions are Quiz's reviewed
  question bank, read at run time from Quiz's season packs
  (`https://quiz.pbefocus.com/questions/v1/packs/`), so a fix there reaches Flash Cards too. Verse text
  comes from bolls.life, as in Quiz. Both are saved in IndexedDB for offline use.
- **Scheduling:** FSRS (`assets/vendor/ts-fsrs.min.js`) picks each card's next day, aiming at 90%
  recall, 95% in the last two weeks before a testing date, and never past the next testing date.
  New verses come in at the plan's pace (verses per week). A missed card comes back a few cards
  later in the same session until it's recalled (successive relearning). Cards are never retired.
  Learners see levels 1 to 5 (`scheduler.js` `levelOf`).
- **First test and plan types:** setup starts from the first testing date (typed, or picked from the
  posted dates at pbefocus.com/data/competitions.json, `test-dates.js`), which suggests a pace. A
  *flexible* plan learns verses at a weekly pace. A *steady* plan counts the weekdays from today to a
  week before the first test (less optional spare days) and learns the same share of the verses each
  weekday, spreading any missed day over the days left. It rechecks every learned verse at least every
  `validateDays` days (7 unless changed), by capping the gap after each review. An option shuffles the
  order of review cards, and a setting spreads the first checks of verses marked as known.
- **Verse ladder:** each recall shows less of the verse: a third blanked, two thirds blanked, first
  letters, then the reference alone (`ladder.js`). A miss steps back one rung.
- **Answers:** typed or spoken (browser speech recognition; only words come back, no audio is kept),
  or think and flip. Answers are graded on meaning, not spelling, with Quiz's matcher
  (`grading.js`, `assets/js/quiz/`).
- **Progress, own cards, moving progress:** progress per chapter with a test-day estimate; card
  sets from pasted lines or CSV, shareable by link (`#set=`); plans shareable by link without
  progress (`#plan=`); progress copied by file or QR codes, merged so nothing is lost
  (`transfer.js`, `qr.js`).

Everything a learner does stays on the device. Team and block picks from the shared team
settings will replace the hand-picked chapters once that hub is live on pbefocus.com.

## Tests

```bash
npm test
```

Node's built-in test runner, no dependencies. The pure modules (`deck.js`, `scheduler.js`,
`grading.js`, `ladder.js`, `transfer.js`) have tests in `tests/`.
