# PBE Flash Cards — Agent Instructions

Static site for flashcards.pbefocus.com, the memorization part of the PBEfocus.com family. It is
in testing behind a password (`assets/js/gate.js`). See `README.md` for how it works.

## Rules

- Keep the rules in pure modules (`deck.js`, `scheduler.js`, `grading.js`, `ladder.js`,
  `transfer.js`: no DOM, no storage) with tests in `tests/`; run `npm test` before committing.
- `assets/js/tester-gate.js` is a copy of `pbefocus.com/tester-gate.js` (the shared tester pass). Change it
  there, then copy it here.
- `assets/js/quiz/` holds unchanged copies of Quiz's modules (only the `../vendor/` import paths
  differ). Change them in the Quiz repo first, then copy them here.
- Learner progress stays on the device. Never send study data, typed or spoken answers, or names
  anywhere. Speech recognition is the browser's; never record or upload audio.
- When app files change, bump `APP_VERSION` in `app.js` and `VERSION` in `sw.js`, and keep the
  `FILES` list in `sw.js` matching the files the app loads at start.
- Colors never carry meaning alone: missed words are bold and underlined, levels have text labels.

## Going public

When testing ends: set `OPEN = true` in `assets/js/gate.js` (or remove the gate), remove the
`noindex` meta tag in `index.html`, and do the site-nav step below. Before speaking answers go
public, the pbefocus.com privacy policy needs a line saying speech is turned into words by the
browser, used only in place of typing, and never kept.

## Go-live checklist: shared header/footer site nav

`index.html`'s header/footer nav (`[data-pbe-site-nav]` / `[data-pbe-site-footer-nav]`) is populated
at runtime by `https://pbefocus.com/site-nav.js`, shared across the family. This app's `flashcards` entry
there currently has `live: false`, so it only shows up in *this* site's own nav (forced in via the
current-site override) and stays hidden from the other sites' navs. **When Flash Cards actually goes live**,
flip `flashcards`'s `live` to `true` in `pbefocus.com/site-nav.js` and redeploy that repo, and drop the
"Testing" notes from `index.html`.

## Branding (per-site accent)

`assets/css/brand.css` is a **vendored copy** of `pbefocus.com/brand.css` -- do not edit it here. Change it
in the `pbefocus.com` repo and run `node scripts/sync-brand.mjs` there. `index.html` sets
`<html data-site="flashcards">` (violet accent). The header lockup mark, favicons and PWA icons are in
`assets/` (`site-mark*.svg`, `favicon.svg`, `icon-*.png`, `apple-touch-icon.png`, root `favicon.ico`).
