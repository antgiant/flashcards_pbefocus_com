// Offline support: the app files are saved on install and served from the network when it's
// there (so updates show up right away) and from the saved copy when it isn't. Questions and
// verse text are kept by the app itself in IndexedDB. Bump VERSION when the file list changes.
const VERSION = "flashcards-0.6.4";
const FILES = [
  "./",
  "index.html",
  "manifest.json",
  "favicon.ico",
  "assets/css/styles.css",
  "assets/css/brand.css",
  "assets/css/app.css",
  "assets/css/pbe-builders.css",
  "assets/site-mark.svg",
  "assets/site-mark-dark.svg",
  "assets/favicon.svg",
  "assets/js/gate.js",
  "assets/js/tester-gate.js",
  "assets/js/app.js",
  "assets/js/db.js",
  "assets/js/data.js",
  "assets/js/deck.js",
  "assets/js/scheduler.js",
  "assets/js/grading.js",
  "assets/js/ladder.js",
  "assets/js/speech.js",
  "assets/js/transfer.js",
  "assets/js/qr.js",
  "assets/js/shared-blocks.js",
  "assets/js/test-dates.js",
  "assets/js/teams/model.js",
  "assets/js/teams/ydoc.js",
  "assets/js/teams/client.js",
  "assets/js/teams/drafts.js",
  "assets/js/teams/builders.js",
  "assets/js/teams/seasons.js",
  "assets/js/quiz/answer-grader.js",
  "assets/js/quiz/answer-match.js",
  "assets/js/quiz/blank-engine.js",
  "assets/js/quiz/constants.js",
  "assets/js/quiz/number-words.js",
  "assets/js/quiz/question-formatters.js",
  "assets/js/quiz/utils.js",
  "assets/vendor/compromise.min.js",
  "assets/vendor/spelling.js",
  "assets/vendor/ts-fsrs.min.js",
  "assets/vendor/yjs-bundle.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("flashcards-") && key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html")))
  );
});
