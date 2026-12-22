// Testing gate. While Flash Cards is being tested, the app opens only after the tester password.
// This only keeps casual visitors out: the site is public, so the check runs in the browser and
// is not real security. To change the password, put the SHA-256 of "pbe-flashcards:" + the new
// password in PASSWORD_HASH (testers then enter it once more). To open the site to everyone,
// set OPEN to true.
const OPEN = false;
const PASSWORD_HASH = "0f47639e5e556a33b54655f29458a69f7ed47e00478a733b23e32ae1261ddd5d";
const SALT = "pbe-flashcards:";
const KEY = "pbe-flashcards:tester";

async function sha256(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function remembered() {
  try {
    return localStorage.getItem(KEY) === PASSWORD_HASH;
  } catch {
    return false;
  }
}

async function start() {
  document.getElementById("gate").hidden = true;
  document.getElementById("app").hidden = false;
  const app = await import("./app.js");
  app.start();
}

if (OPEN || remembered()) {
  start();
} else {
  const gate = document.getElementById("gate");
  const form = gate.querySelector("form");
  const input = form.querySelector("input");
  const message = gate.querySelector("[data-gate-message]");
  gate.hidden = false;
  input.focus();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const hash = await sha256(SALT + input.value.trim().toLowerCase());
    if (hash !== PASSWORD_HASH) {
      message.textContent = "That password isn't right. Ask the person who invited you to test.";
      input.select();
      return;
    }
    try {
      localStorage.setItem(KEY, hash);
    } catch {
      // Private browsing: asks again next visit
    }
    start();
  });
}
