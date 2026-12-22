// Tester pass for PBEfocus.com sites that are still being tested (Flash Cards, Coach, ...).
// The right password on any one of them is remembered for every pbefocus.com site: a small
// cookie on pbefocus.com (and a copy in this site's storage) holds the password's hash, nothing
// personal. site-nav.js reads the same cookie to show every testing site in the menu.
//
// This keeps casual visitors out; it isn't real security, since the sites are public and the
// check runs in the browser. Sites keep a copy of this file (like brand.css) so the check works
// offline; change it here, then copy it to each testing site.
//
// To change the password: set PASSWORD_HASH to the SHA-256 (hex) of "pbefocus-tester:" followed
// by the new password in lower case with the spaces taken out, and the same value in
// site-nav.js. Everyone then enters the new password once.
export const PASSWORD_HASH = "538cc0d4316b3b9b60bf838e579586cd7829cf6f5555407d413e575ce9b6b380";
export const COOKIE = "pbe_tester";
const SALT = "pbefocus-tester:";
const STORAGE_KEY = "pbefocus:tester";
// Browsers keep a cookie for at most about 400 days
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
export const UNLOCK_EVENT = "pbe-tester-unlocked";

// "Sheep Rock", "sheep rock " and "sheeprock" are all the same password
export function normalizePassword(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, "");
}

export async function hashPassword(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SALT + normalizePassword(text)));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie() {
  const match = document.cookie.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : null;
}

function cookieDomain() {
  const host = location.hostname;
  return host === "pbefocus.com" || host.endsWith(".pbefocus.com") ? "; Domain=pbefocus.com" : "";
}

// Writes (or refreshes, so it keeps going while in use) the pass on every pbefocus.com site
export function remember() {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE}=${PASSWORD_HASH}; Max-Age=${MAX_AGE_SECONDS}; Path=/${cookieDomain()}; SameSite=Lax${secure}`;
  try {
    localStorage.setItem(STORAGE_KEY, PASSWORD_HASH);
  } catch {
    // Storage blocked: the cookie alone is enough
  }
}

export function isTester() {
  let stored = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    stored = null;
  }
  const ok = readCookie() === PASSWORD_HASH || stored === PASSWORD_HASH;
  // A pass found in only one place is written back to both, and its time renewed
  if (ok) remember();
  return ok;
}

// Checks a typed password. When right, remembers it everywhere and tells the page's menu.
export async function unlock(password) {
  if ((await hashPassword(password)) !== PASSWORD_HASH) return false;
  remember();
  document.dispatchEvent(new CustomEvent(UNLOCK_EVENT));
  return true;
}
