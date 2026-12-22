// Testing gate. While Flash Cards is being tested, the app opens only for testers. The tester
// pass is shared by every PBEfocus.com testing site: tester-gate.js is a copy of
// pbefocus.com/tester-gate.js (change it there, then copy it here). A right password here, or on
// any other testing site, is remembered, and every testing site then shows in the site menu.
// To open Flash Cards to everyone, set OPEN to true.
import { isTester, unlock } from "./tester-gate.js";

const OPEN = false;

async function start() {
  document.getElementById("gate").hidden = true;
  document.getElementById("app").hidden = false;
  const app = await import("./app.js");
  app.start();
}

if (OPEN || isTester()) {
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
    if (await unlock(input.value)) {
      start();
      return;
    }
    message.textContent = "That password isn't right. Ask the person who invited you to test.";
    input.select();
  });
}
