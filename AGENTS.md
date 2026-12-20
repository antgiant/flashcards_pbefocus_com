# PBE Flash Cards — Agent Instructions

Static placeholder site for flashcards.pbefocus.com, a new part of the PBEfocus.com family that is
still in development. See `README.md`.

## Go-live checklist: shared header/footer site nav

`index.html`'s header/footer nav (`[data-pbe-site-nav]` / `[data-pbe-site-footer-nav]`) is populated
at runtime by `https://pbefocus.com/site-nav.js`, shared across the family. This app's `flashcards` entry
there currently has `live: false`, so it only shows up in *this* site's own nav (forced in via the
current-site override) and stays hidden from the other sites' navs. **When Flash Cards actually goes live**,
flip `flashcards`'s `live` to `true` in `pbefocus.com/site-nav.js` and redeploy that repo, and drop the
"In development" badge from `index.html`.

## Branding (per-site accent)

`assets/css/brand.css` is a **vendored copy** of `pbefocus.com/brand.css` -- do not edit it here. Change it
in the `pbefocus.com` repo and run `node scripts/sync-brand.mjs` there. `index.html` sets
`<html data-site="flashcards">` (violet accent). The header lockup mark, favicons and PWA icons are in
`assets/` (`site-mark*.svg`, `favicon.svg`, `icon-*.png`, `apple-touch-icon.png`, root `favicon.ico`).
