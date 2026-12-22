# Third-Party Notices

This project vendors these libraries under `assets/vendor/` and copies a few modules from the
PBE Quiz site (same owner) under `assets/js/quiz/`.

| Library | Version | License | Vendored file | License text |
| --- | --- | --- | --- | --- |
| [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) | 6.0.1 | MIT | `assets/vendor/ts-fsrs.min.js` (bundled with esbuild) | `licenses/ts-fsrs/LICENSE` |
| [@open-spaced-repetition/srs-kit](https://github.com/open-spaced-repetition) | 1.0.1 | BSD-3-Clause | inside `assets/vendor/ts-fsrs.min.js` | `licenses/srs-kit/LICENSE` |
| [compromise](https://github.com/spencermountain/compromise) | 14.14.3 | MIT | `assets/vendor/compromise.min.js` | `licenses/compromise/LICENSE` |
| double-metaphone, jaro-winkler, stemmer | 2.0.1, 0.2.8, 2.0.1 | MIT | `assets/vendor/spelling.js` | `licenses/spelling/` |
| [jsQR](https://github.com/cozmo/jsQR) | 1.4.0 | Apache-2.0 | `assets/vendor/jsQR.js` | `licenses/jsqr/LICENSE` |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) | 1.4.4 | MIT | `assets/vendor/qrcode-generator.js` | `licenses/qrcode-generator/LICENSE` |
| [Yjs](https://github.com/yjs/yjs) with [lib0](https://github.com/dmonad/lib0) and [y-indexeddb](https://github.com/yjs/y-indexeddb) | 13.6 | MIT | `assets/vendor/yjs-bundle.min.js` (the same build Score Keeper uses) | `licenses/yjs/`, `licenses/lib0/`, `licenses/y-indexeddb/` |

`ts-fsrs.min.js` was built with:

```bash
echo 'export { fsrs, generatorParameters, createEmptyCard, Rating, State } from "ts-fsrs";' > entry.mjs
npx esbuild entry.mjs --bundle --format=esm --minify --legal-comments=none --outfile=ts-fsrs.min.js
```

compromise, spelling.js, jsQR and qrcode-generator are copied unchanged from the Quiz and Score sites.
jsQR and qrcode-generator are loaded only when moving progress by QR code.

The Yjs build and `assets/js/teams/` are copied from the pbefocus.com repo by `scripts/sync-teams.mjs` there.
They keep the team and block list shared with the other PBEfocus.com sites, and load after the app starts.
