// The page loads compromise with a <script> tag, which sets the global `nlp`; do the same here.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("../assets/vendor/compromise.min.js");
if (typeof globalThis.nlp !== "function") throw new Error("compromise did not load");
