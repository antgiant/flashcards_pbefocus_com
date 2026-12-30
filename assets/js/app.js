// PBE Flash Cards: the page. Everything a learner does is here; the rules live in the pure
// modules (deck.js, scheduler.js, grading.js, ladder.js, transfer.js).
import * as db from "./db.js";
import { loadCatalog, loadSeason, verseText, loadChapterText, loadCompetitionDates } from "./data.js";
import { buildDeck, formatRanges, parseRanges, rangeCovers, versesInScope } from "./deck.js";
import {
  Rating, buildSession, reviewCard, levelOf, LEVEL_NAMES, dayKey, addDays, nextTestDate, daysBetween,
  unlockSteadyUnits, summarize, requeuePosition, recallChance, markKnown, knownDaysFor, reviewOptions, isSteady, validateDaysFor, bufferDaysFor, planPace, finishDay, weekdaysBetween, unitsInRanges, recordPlacement, SECONDS,
} from "./scheduler.js";
import { gradeVerse, gradeBlanks, gradeAnswer, gradeButtons, suggestedButton } from "./grading.js";
import { cueFor, nextRung, RUNG_NAMES, TOP_RUNG } from "./ladder.js";
import { wordClassifier } from "./quiz/answer-grader.js";
import { canListen, canSpeak, listen, speak, stopSpeaking } from "./speech.js";
import {
  mergeProgress, buildExport, readExport, parseCardLines, cleanSet, newSetId, encodeSet, decodeSet,
  encodePlan, decodePlan,
} from "./transfer.js";
import { encodeFrames, showFrames, scanFrames } from "./qr.js";
import { placeChoices, datesForPlace } from "./test-dates.js";
import { seasonBlocks, seasonPeople, rangesForBlocks, refreshPlan, blocksToKeep, blockNames, builderSeasons, sameRanges } from "./shared-blocks.js";

export const APP_VERSION = "0.6.2";
const QUIZ_URL = "https://quiz.pbefocus.com/";

const DEFAULT_PLAN = {
  name: "My study plan",
  ranges: [],
  cardTypes: "verses",
  questionsPerVerse: 2,
  versesPerWeek: 10,
  testDates: [],
  answerStyle: "speak",
  grades: 2,
  sessionMinutes: 15,
  shuffle: false,
  knownDays: 16,
  mode: "adaptive",
  bufferDays: 0,
  validateDays: 7,
  setIds: [],
};

const state = {
  catalog: null,
  season: null,
  plans: [],
  planId: null,
  progress: { cards: {}, units: {}, days: {} },
  sets: [],
  deck: null,
  seasons: new Map(),
  setupDraft: null,
  tab: "today",
  session: null,
  message: "",
  teams: null, // the shared team and block list (assets/js/teams/client.js), once it loads
  shared: null, // its latest contents
  sharedSettled: false, // false while it's still finding the list kept for every PBEfocus.com site
  sharedFailed: false,
};

const view = () => document.getElementById("view");
const plan = () => state.plans.find((p) => p.id === state.planId) || null;

// --- Helpers ---

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function newId() {
  return globalThis.crypto?.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 12) : Math.random().toString(36).slice(2, 14);
}

function bookName(id) {
  return state.catalog?.bookNames.get(id) || id;
}

let saveTimer = null;
function saveProgress() {
  clearTimeout(saveTimer);
  const id = state.planId;
  const progress = state.progress;
  saveTimer = setTimeout(() => db.set(`progress:${id}`, progress).catch(() => toast("Progress couldn't be saved on this device.")), 300);
}

async function savePlans() {
  await db.set("plans", state.plans);
  await db.set("activePlanId", state.planId);
}

async function saveSets() {
  await db.set("sets", state.sets);
}

function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.hidden = true;
  }, 4000);
}

function downloadFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Loading ---

// Seasons are loaded once per visit and kept by year
function seasonFor(yearId) {
  if (!state.seasons.has(yearId)) {
    const request = loadSeason(state.catalog, yearId);
    request.catch(() => state.seasons.delete(yearId));
    state.seasons.set(yearId, request);
  }
  return state.seasons.get(yearId);
}

async function loadPlanData() {
  const current = plan();
  state.deck = null;
  if (!current) return;
  state.progress = (await db.get(`progress:${current.id}`)) || { cards: {}, units: {}, days: {} };
  state.season = await seasonFor(current.yearId);
  rebuildDeck();
}

function rebuildDeck() {
  const current = plan();
  if (!current || !state.season || state.season.yearId !== current.yearId) return;
  state.deck = buildDeck({
    ranges: current.ranges,
    verseCounts: state.catalog.verseCounts,
    chapters: state.season.chapters,
    bookNames: state.catalog.bookNames,
    cardTypes: current.cardTypes,
    customSets: state.sets.filter((set) => current.setIds?.includes(set.id)),
  });
  const unlocked = unlockSteadyUnits(state.deck, state.progress, current);
  for (const [key, tiers] of Object.entries(unlocked)) {
    state.progress.units[key] = { ...state.progress.units[key], tiers };
  }
  if (Object.keys(unlocked).length) saveProgress();
}

export async function start() {
  document.getElementById("version").textContent = APP_VERSION;
  db.askToKeep();
  wireNav();
  view().innerHTML = `<p class="muted">Loading the season's cards…</p>`;
  try {
    state.catalog = await loadCatalog();
  } catch {
    view().innerHTML = `<section class="panel"><h2>Can't load the cards</h2><p>Flash Cards needs the internet the first time, to get the season's questions. Check the connection and reload.</p></section>`;
    return;
  }
  state.plans = (await db.get("plans")) || [];
  state.planId = (await db.get("activePlanId")) || state.plans[0]?.id || null;
  state.sets = (await db.get("sets")) || [];
  await handleLink();
  if (!plan()) {
    state.tab = "setup";
  } else {
    try {
      await loadPlanData();
    } catch {
      toast("The season's questions couldn't load. Showing what's saved.");
    }
  }
  // A plan that was being set up when the page closed opens again where it was left
  const unfinished = readSavedDraft();
  if (unfinished) {
    if (unfinished.forId && !state.plans.some((p) => p.id === unfinished.forId)) clearSavedDraft();
    else {
      state.editPlanId = unfinished.forId;
      state.tab = "setup";
      toast("Picked up your plan setup where you left off.");
    }
  }
  render();
  registerWorker();
  startSharedTeams();
}

// --- Shared blocks and teams (the same list on every PBEfocus.com site) ---

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Couldn't load ${src}`));
    document.head.append(script);
  });
}

async function startSharedTeams() {
  try {
    if (!globalThis.Y?.Doc) await loadScript("assets/vendor/yjs-bundle.min.js");
    const { connectTeams } = await import("./teams/client.js");
    state.teams = connectTeams();
    state.teams.subscribe((shared, status) => onSharedChange(shared, status !== "connecting"));
  } catch {
    state.sharedFailed = true;
    if (state.tab === "setup") fillBlocksArea();
  }
}

// Plans that follow blocks take the blocks' new chapters. Progress is kept by card, so nothing
// learned is lost when chapters come or go.
async function onSharedChange(shared, settled) {
  state.shared = shared;
  state.sharedSettled = settled;
  let changed = false;
  let current = false;
  state.plans = state.plans.map((p) => {
    const updated = refreshPlan(p, shared, { settled });
    if (!updated) return p;
    changed = true;
    if (p.id === state.planId) current = true;
    return updated;
  });
  if (changed) await savePlans().catch(() => {});
  if (current && !state.session) {
    rebuildDeck();
    if (state.tab === "today" || state.tab === "progress") render();
  }
  if (state.tab === "setup") fillBlocksArea();
}

function openSharedBuilder(kind, yearId) {
  if (!state.teams) return;
  import("./teams/builders.js").then(({ openBlocksBuilder, openTeamBuilder }) => {
    import("./teams/seasons.js").then(({ SEASONS }) => {
      const seasons = builderSeasons(SEASONS, yearId);
      if (kind === "blocks") openBlocksBuilder({ teams: state.teams, seasons });
      else openTeamBuilder({ teams: state.teams, seasons });
    });
  });
}

// The Blocks part of the plan form: pick blocks (or a person, which picks their blocks) and the
// chapter boxes follow. Picking chapters by hand still works, as a quick start with no blocks.
function fillBlocksArea() {
  const form = view().querySelector("#setup");
  const area = form?.querySelector("[data-blocks]");
  const draft = state.setupDraft;
  if (!area || !draft) return;
  const yearId = form.elements.namedItem("yearId").value;
  const blocks = seasonBlocks(state.shared, yearId);
  const people = seasonPeople(state.shared, yearId);
  const picked = new Set(draft.blockIds || []);
  const buttons = state.teams
    ? `<div class="actions wrap"><button type="button" class="secondary" data-builder="blocks">Edit blocks</button><button type="button" class="secondary" data-builder="teams">Edit teams</button></div>`
    : "";
  let body;
  if (state.sharedFailed) body = `<p class="small muted">Blocks and teams couldn't load. Pick chapters below.</p>`;
  else if (!state.shared || (!state.sharedSettled && !blocks.length)) body = `<p class="small muted">Looking for your blocks…</p>`;
  else if (!blocks.length) body = `<p class="small muted">No blocks for this season yet. Blocks you make here or on Quiz, Score or Coach show up on every PBEfocus.com site. Or just pick chapters below.</p>`;
  else
    body = `
      ${
        people.length
          ? `<label>Who's studying
              <select data-person><option value="">Pick blocks yourself</option>${people
                .map((p) => `<option value="${esc(p.key)}" ${p.blockIds.length === picked.size && p.blockIds.every((id) => picked.has(id)) ? "selected" : ""}>${esc(p.label)}</option>`)
                .join("")}</select>
            </label>`
          : ""
      }
      <div class="block-list">${blocks
        .map((b) => `<label class="radio"><input type="checkbox" name="block" value="${esc(b.id)}" ${picked.has(b.id) ? "checked" : ""}> ${esc(b.name)}</label>`)
        .join("")}</div>
      <p class="small muted">Picking blocks fills in their chapters. If the blocks change on any PBEfocus.com site, this plan follows them.</p>`;
  area.innerHTML = `<legend>Blocks</legend>${body}${buttons}`;
  area.querySelectorAll("[data-builder]").forEach((button) =>
    button.addEventListener("click", () => openSharedBuilder(button.dataset.builder, yearId))
  );
  const person = area.querySelector("[data-person]");
  person?.addEventListener("change", () => {
    const chosen = people.find((p) => p.key === person.value);
    if (!chosen) return;
    area.querySelectorAll("input[name=block]").forEach((box) => {
      box.checked = chosen.blockIds.includes(box.value);
    });
    applyBlocks(form, chosen.blockIds);
  });
  area.querySelectorAll("input[name=block]").forEach((box) =>
    box.addEventListener("change", () => {
      if (person) person.value = "";
      applyBlocks(form, [...area.querySelectorAll("input[name=block]:checked")].map((b) => b.value));
    })
  );
}

// The blocks in order, primary first when they came from a person
function applyBlocks(form, blockIds) {
  const draft = state.setupDraft;
  const previousNames = blockNames(state.shared, draft.blockIds || []).join(" and ");
  draft.blockIds = blockIds;
  if (!blockIds.length) return;
  const ranges = rangesForBlocks(state.shared, blockIds);
  const whole = new Set(ranges.filter((r) => r.from == null).map((r) => `${r.book}:${r.chapter}`));
  form.querySelectorAll("input[name=ch]").forEach((box) => {
    box.checked = whole.has(box.value);
  });
  form.elements.namedItem("extra").value = formatRanges(ranges.filter((r) => r.from != null), state.catalog.bookNames);
  const name = form.elements.namedItem("name");
  if (!name.value.trim() || name.value === DEFAULT_PLAN.name || name.value === previousNames) {
    name.value = blockNames(state.shared, blockIds).join(" and ").slice(0, 60);
  }
  form.dispatchEvent(new Event("change", { bubbles: true }));
}

function registerWorker() {
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

// A link with #set=… adds a card set; #plan=… starts a new plan from a coach's settings
async function handleLink() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const clear = () => history.replaceState(null, "", location.pathname + location.search);
  if (hash.get("set")) {
    try {
      const set = await decodeSet(hash.get("set"));
      if (confirm(`Add the card set "${set.name}" (${plural(set.cards.length, "card")}) to this device?`)) {
        state.sets = [...state.sets.filter((s) => s.id !== set.id), set];
        await saveSets();
        const current = plan();
        if (current && !current.setIds.includes(set.id)) {
          current.setIds = [...current.setIds, set.id];
          await savePlans();
        }
        toast(`Added "${set.name}".`);
      }
    } catch (error) {
      toast(error.message);
    }
    clear();
  }
  if (hash.get("plan")) {
    try {
      const shared = await decodePlan(hash.get("plan"));
      if (confirm(`Start the study plan "${shared.name || "Shared plan"}" on this device?`)) {
        const created = { ...DEFAULT_PLAN, ...shared, id: newId(), setIds: [], createdAt: new Date().toISOString() };
        if (!state.catalog.years.includes(created.yearId)) created.yearId = state.catalog.years[0];
        state.plans.push(created);
        state.planId = created.id;
        await savePlans();
      }
    } catch (error) {
      toast(error.message);
    }
    clear();
  }
}

// --- Navigation ---

function wireNav() {
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!plan() && button.dataset.tab !== "settings") return;
      endSession(false);
      state.tab = button.dataset.tab;
      render();
    });
  });
}

function render() {
  stopSpeaking();
  document.querySelectorAll("[data-tab]").forEach((button) => {
    const active = button.dataset.tab === state.tab || (state.tab === "study" && button.dataset.tab === "today");
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.body.classList.toggle("studying", state.tab === "study");
  const renderers = { today: renderToday, study: renderStudy, cards: renderCards, progress: renderProgress, settings: renderSettings, setup: renderSetup, known: renderKnown };
  (renderers[state.tab] || renderToday)();
  window.scrollTo(0, 0);
}

// --- Today ---

function renderToday() {
  const current = plan();
  if (!current || !state.deck) {
    renderSetup();
    return;
  }
  const now = new Date();
  const session = buildSession(state.deck, state.progress, current, now);
  const test = nextTestDate(current.testDates, now);
  const testLine = test
    ? (() => {
        const days = daysBetween(now, test);
        return days === 0 ? "Testing day is today." : `${plural(days, "day")} until testing (${test.toLocaleDateString(undefined, { month: "short", day: "numeric" })}).`;
      })()
    : "Add your testing dates in Settings so reviews are timed for them.";
  const total = session.queue.length;
  const studiedToday = state.progress.days?.[dayKey(now)] || 0;
  const startLabel = total ? `Start: ${plural(total, "card")}, about ${plural(session.minutes, "minute")}` : "Nothing due right now";
  const notStarted = state.deck.units.filter((u) => !state.progress.units?.[u.key]?.introduced).length;
  // A steady plan shows its pace from today to the finish day, and how often every verse is rechecked
  const steady = isSteady(current);
  const steadyPace = steady && test && notStarted ? planPace({ totalVerses: notStarted, now, testDate: test, bufferDays: bufferDaysFor(current) }) : null;
  const finishText = steadyPace && !steadyPace.late ? steadyPace.finish.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  const steadyLine = steady
    ? `${finishText ? `Steady plan: about ${plural(steadyPace.perDay, "new verse")} each weekday until ${finishText}. ` : notStarted ? "Steady plan: the rest of the verses are open now. " : "Steady plan. "}Every verse is rechecked within ${plural(validateDaysFor(current), "day")}.`
    : "";
  view().innerHTML = `
    <section class="today">
      <p class="plan-name">${esc(current.name)} · ${esc(formatRanges(current.ranges, state.catalog.bookNames) || "No chapters yet")}</p>
      <button class="big-start" data-action="start" ${total ? "" : "disabled"}>${esc(startLabel)}</button>
      <ul class="today-facts">
        <li>${session.dueCount ? `${plural(session.dueCount, "card")} to review` : "No reviews due"}${session.dueLeft ? ` (${session.dueLeft} wait for tomorrow so today stays short)` : ""}.</li>
        <li>${session.newCount ? `${plural(session.newCount, "new card")} today${steady ? "" : `, at ${current.versesPerWeek} verses a week`}.` : notStarted ? "Today's new verses are done." : "Every verse in this plan has been started."}</li>
        <li>${esc(testLine)}</li>
        ${steadyLine ? `<li>${esc(steadyLine)}</li>` : ""}
        ${studiedToday ? `<li>${plural(studiedToday, "card")} studied today.</li>` : ""}
      </ul>
      ${!total && notStarted ? `<button class="secondary" data-action="more">Learn 2 more verses today</button>` : ""}
      ${notStarted ? `<p class="small"><button class="link" data-action="known">Already memorized some verses? Add them</button></p>` : ""}
      <p class="muted small">Want a timed round? <a href="${QUIZ_URL}" target="_blank" rel="noopener">Practice test in Quiz</a>.</p>
    </section>`;
  view().querySelector("[data-action=start]")?.addEventListener("click", () => startSession(session));
  view().querySelector("[data-action=more]")?.addEventListener("click", () => learnMore());
  view().querySelector("[data-action=known]")?.addEventListener("click", () => {
    state.tab = "known";
    render();
  });
}

function learnMore() {
  const today = dayKey(new Date());
  const extra = state.progress.extraNew?.day === today ? Number(state.progress.extraNew.units) || 0 : 0;
  state.progress.extraNew = { day: today, units: extra + 2 };
  saveProgress();
  const session = buildSession(state.deck, state.progress, plan(), new Date());
  if (session.queue.length) startSession(session);
  else render();
}

// --- Study session ---

function startSession(built, { practice = false, placement = false, title = "" } = {}) {
  state.session = {
    placement,
    placed: 0,
    queue: [...built.queue],
    newUnits: new Set(built.newUnits || []),
    done: 0,
    total: built.queue.length,
    missed: new Set(),
    practice,
    title,
    step: null,
  };
  state.tab = "study";
  nextCard();
}

function endSession(showSummary = true) {
  stopListening();
  if (!state.session) return;
  const summary = state.session;
  state.session = null;
  if (showSummary && !summary.practice) {
    rebuildDeck();
    state.tab = "today";
    render();
    toast(`Done: ${plural(summary.done, "card")}${summary.missed.size ? `, ${summary.missed.size} practiced again until right` : ""}.`);
  }
}

async function nextCard() {
  const session = state.session;
  if (!session) return;
  stopListening();
  if (!session.queue.length) {
    if (session.placement) {
      finishPlacement();
      return;
    }
    if (session.practice) {
      state.session = null;
      state.tab = "cards";
      render();
      toast("Practice finished. Practice doesn't change your schedule.");
    } else endSession(true);
    return;
  }
  const card = state.deck.byId.get(session.queue[0]);
  if (!card) {
    session.queue.shift();
    nextCard();
    return;
  }
  const entry = state.progress.cards[card.id];
  session.step = {
    card,
    phase: card.kind === "verse" && !entry?.fsrs && !session.practice && !session.placement ? "read" : "ask",
    // A check of verses learned elsewhere asks for the whole verse from memory
    rung: card.kind === "verse" ? (session.placement ? TOP_RUNG : Number(entry?.rung) || 0) : null,
    text: null,
    answer: "",
    result: null,
  };
  if (card.kind === "verse" || card.kind === "question") {
    try {
      session.step.text = await verseText(card.bookId, card.chapter, card.verse, card.endVerse || card.verse);
    } catch {
      session.step.text = "";
    }
  }
  if (card.kind === "verse" && session.step.text) {
    session.step.cue = cueFor(session.step.text, session.step.rung, dayKey(new Date()));
  }
  render();
  const style = plan().answerStyle;
  if (style === "listen") speakFront();
}

function speakFront() {
  const step = state.session?.step;
  if (!step) return;
  const { card } = step;
  if (card.kind === "verse") {
    if (step.phase === "read") speak(`${card.ref}. ${step.text}`);
    else if (!step.cue || step.cue.kind === "letters" || step.cue.kind === "ref") speak(card.ref);
    else speak(`${card.ref}. ${step.cue.segments.map((s) => (s.blank ? " blank " : s.text)).join("")}`);
  } else speak(card.question);
}

function cueHtml(step) {
  const { card, cue } = step;
  if (card.kind !== "verse") return `<p class="question">${esc(card.question)}</p>`;
  if (!step.text) return `<p class="muted">The verse text couldn't load. Check the connection and try again.</p>`;
  if (step.phase === "read") return `<p class="verse-full">${esc(step.text)}</p>`;
  if (cue.kind === "blanks") {
    return `<p class="verse-cue">${cue.segments.map((s) => (s.blank ? `<span class="blank" aria-label="blank">${"_".repeat(Math.max(3, s.word.length))}</span>` : esc(s.text))).join("")}</p>`;
  }
  if (cue.kind === "letters") return `<p class="verse-cue letters">${esc(cue.text)}</p>`;
  return `<p class="verse-cue muted">Say or type the whole verse.</p>`;
}

function promptLabel(step) {
  if (step.card.kind !== "verse") return "Your answer";
  if (step.cue?.kind === "blanks") return "The missing words (or the whole verse)";
  return "The verse";
}

function renderStudy() {
  const session = state.session;
  const step = session?.step;
  if (!step) {
    state.tab = "today";
    renderToday();
    return;
  }
  const current = plan();
  const { card } = step;
  const left = session.queue.length;
  const percent = session.total ? Math.round((session.done / (session.done + left)) * 100) : 0;
  const entry = state.progress.cards[card.id];
  const level = levelOf(entry);
  const flip = current.answerStyle === "flip";
  const mic = !flip && canListen();
  const tag =
    card.kind === "verse"
      ? step.phase === "read"
        ? "New verse: read it, then try it"
        : `${RUNG_NAMES[step.rung]}`
      : card.kind === "custom"
        ? esc(card.setName)
        : `${plural(card.points, "point")}`;

  let body = "";
  if (step.phase === "read") {
    body = `<div class="actions"><button class="primary" data-action="read-done">I've read it</button></div>`;
  } else if (step.phase === "ask") {
    body = flip
      ? `<div class="actions"><button class="primary" data-action="reveal">Show answer</button></div>`
      : `<label class="answer-label" for="answer">${esc(promptLabel(step))}</label>
         <div class="answer-row">
           <textarea id="answer" rows="${card.kind === "verse" ? 4 : 2}" autocapitalize="sentences" spellcheck="false">${esc(step.answer)}</textarea>
           ${mic ? `<button class="mic" data-action="mic" aria-label="Say it">🎤<span>Say it</span></button>` : ""}
         </div>
         <p class="listening" role="status" aria-live="polite"></p>
         <div class="actions">
           <button class="primary" data-action="check">Check</button>
           <button class="link" data-action="reveal">I don't know, show me</button>
         </div>`;
  } else {
    body = resultHtml(step);
  }
  view().innerHTML = `
    <section class="study">
      <div class="study-top">
        <button class="link" data-action="exit">Stop</button>
        <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-label="Session progress"><span style="width:${percent}%"></span></div>
        <span class="small muted">${left} left</span>
      </div>
      ${session.practice ? `<p class="practice-note">Practice: ${esc(session.title)}. Doesn't change your schedule.</p>` : ""}
      ${session.placement ? `<p class="practice-note">Checking verses you already know. A miss just means you'll learn that verse later. Stop any time: what you've checked is kept.</p>` : ""}
      <article class="card-face">
        <header class="card-head">
          <span class="ref">${esc(card.ref)}</span>
          <span class="tag">${tag}</span>
          <span class="level" title="Memory level">${esc(LEVEL_NAMES[level])}</span>
        </header>
        ${cueHtml(step)}
        ${canSpeak() ? `<button class="link small" data-action="hear">🔊 Hear it</button>` : ""}
      </article>
      ${body}
    </section>`;

  const on = (action, fn) => view().querySelector(`[data-action=${action}]`)?.addEventListener("click", fn);
  on("exit", () => (session.placement ? finishPlacement() : session.practice ? nextCardFinishPractice() : endSession(true)));
  on("hear", speakFront);
  on("read-done", () => {
    step.phase = "ask";
    render();
    if (current.answerStyle === "listen") speakFront();
  });
  on("reveal", () => grade(""));
  on("check", () => grade(view().querySelector("#answer")?.value || ""));
  on("mic", () => toggleListening());
  const box = view().querySelector("#answer");
  if (box) {
    box.addEventListener("input", () => {
      step.answer = box.value;
    });
    box.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        grade(box.value);
      }
    });
    if (!matchMedia("(pointer: coarse)").matches) box.focus();
  }
  view().querySelectorAll("[data-rating]").forEach((button) =>
    button.addEventListener("click", () => answer(Number(button.dataset.rating)))
  );
  view().querySelector("[data-action=star]")?.addEventListener("click", () => toggleMark(card.id, "starred"));
  view().querySelector("[data-action=flag]")?.addEventListener("click", () => toggleMark(card.id, "flagged"));
  view().querySelector("[data-suggested]")?.focus({ preventScroll: true });
}

function nextCardFinishPractice() {
  state.session = null;
  state.tab = "cards";
  render();
}

let listening = null;
function stopListening() {
  listening?.stop();
  listening = null;
}

function toggleListening() {
  const box = view().querySelector("#answer");
  const status = view().querySelector(".listening");
  const button = view().querySelector("[data-action=mic]");
  if (listening) {
    stopListening();
    return;
  }
  stopSpeaking();
  button?.classList.add("on");
  if (status) status.textContent = "Listening… say your answer. It stops after a short pause.";
  listening = listen({
    onText: (text) => {
      if (box) box.value = text;
      if (state.session?.step) state.session.step.answer = text;
    },
    onEnd: (error) => {
      listening = null;
      button?.classList.remove("on");
      if (status) status.textContent = error ? error.message : box?.value ? "Got it. Check, or tap Say it to try again." : "";
    },
  });
}

function grade(said) {
  stopListening();
  const step = state.session.step;
  const { card } = step;
  step.answer = said;
  if (card.kind === "verse") {
    step.result = step.cue?.kind === "blanks" ? gradeBlanks(step.cue.words, said) : gradeVerse(step.text, said);
    if (!said.trim()) step.result = { ...step.result, rating: Rating.Again, share: 0, revealed: true };
  } else {
    step.result = gradeAnswer(card.answer, said, card.points);
    if (!said.trim()) step.result = { ...step.result, rating: Rating.Again, revealed: true };
  }
  step.selfGrade = plan().answerStyle === "flip";
  step.phase = "result";
  render();
}

function resultHtml(step) {
  const current = plan();
  const { card, result } = step;
  const buttons = gradeButtons(Number(current.grades) || 2);
  const suggested = step.selfGrade ? null : suggestedButton(result.rating, Number(current.grades) || 2);
  let shown = "";
  if (card.kind === "verse") {
    if (step.cue?.kind === "blanks" && !step.selfGrade) {
      const marks = new Map();
      result.marks.forEach((m) => marks.set(m.word, m.ok));
      shown = `<p class="verse-full">${step.cue.segments
        .map((s) => (s.blank ? `<mark class="${marks.get(s.word) ? "got" : "missed"}">${esc(s.word)}</mark>` : esc(s.text)))
        .join("")}</p>`;
    } else if (!step.selfGrade && !result.revealed) {
      shown = `<p class="verse-full">${result.marks.map((m) => (m.ok ? esc(m.word) : `<mark class="missed">${esc(m.word)}</mark>`)).join(" ")}</p>`;
    } else shown = `<p class="verse-full">${esc(step.text)}</p>`;
  } else {
    const classify = step.selfGrade || result.revealed ? () => "minor" : wordClassifier(card.answer, step.answer);
    const answerHtml = card.answer
      .split(/(\s+)/)
      .map((part) => (/^\s+$/.test(part) ? part : `<span class="w-${classify(part)}">${esc(part)}</span>`))
      .join("");
    shown = `<p class="answer"><strong>Answer:</strong> ${answerHtml}</p>${step.text ? `<p class="verse-small"><span class="muted">${esc(card.ref)}</span> ${esc(step.text)}</p>` : ""}`;
  }
  const summary = step.selfGrade
    ? "How did you do?"
    : result.revealed
      ? "Here it is. It will come back soon."
      : card.kind === "question"
        ? `About ${result.awarded} of ${plural(card.points, "point")}. Spelling doesn't count.`
        : `${Math.round(result.share * 100)}% of the words. Spelling doesn't count.`;
  const legend = !step.selfGrade && !result.revealed ? `<p class="small muted">Underlined and bold: missed. Plain: right.</p>` : "";
  const entry = state.progress.cards[card.id] || {};
  return `
    <div class="result">
      ${step.answer && !step.selfGrade ? `<p class="you-said"><span class="muted">You said:</span> ${esc(step.answer)}</p>` : ""}
      ${shown}
      ${legend}
      <p class="result-summary">${esc(summary)}</p>
      <div class="grades grades-${buttons.length}">
        ${buttons
          .map(
            (b) =>
              `<button class="grade ${b.rating === suggested ? "suggested" : ""}" data-rating="${b.rating}" ${b.rating === suggested ? "data-suggested" : ""}>${esc(b.label)}${b.rating === suggested ? `<span class="small">suggested</span>` : ""}</button>`
          )
          .join("")}
      </div>
      <div class="marks">
        <button class="link small" data-action="star" aria-pressed="${entry.starred ? "true" : "false"}">${entry.starred ? "★ Starred" : "☆ Star (see it more)"}</button>
        <button class="link small" data-action="flag" aria-pressed="${entry.flagged ? "true" : "false"}">${entry.flagged ? "⚑ Flagged" : "⚐ Flag a wrong answer"}</button>
      </div>
    </div>`;
}

function toggleMark(cardId, field) {
  const entry = { ...(state.progress.cards[cardId] || {}) };
  entry[field] = !entry[field] || undefined;
  state.progress.cards[cardId] = entry;
  saveProgress();
  if (state.tab === "study") render();
  else renderCards();
}

function answer(rating) {
  const session = state.session;
  const step = session.step;
  const { card } = step;
  const now = new Date();
  session.queue.shift();
  if (session.placement) {
    const current = plan();
    const placed = recordPlacement(state.progress.cards[card.id], state.progress.units[card.unitKey], rating, now, {
      ...reviewOptions(current, now),
      isVerse: card.kind === "verse",
    });
    if (placed) {
      state.progress.cards[card.id] = placed.card;
      if (placed.unit) state.progress.units[card.unitKey] = placed.unit;
      session.placed += 1;
    }
    const today = dayKey(now);
    state.progress.days = { ...state.progress.days, [today]: (Number(state.progress.days?.[today]) || 0) + 1 };
    saveProgress();
    session.done += 1;
    nextCard();
    return;
  }
  if (!session.practice) {
    const current = plan();
    const before = state.progress.cards[card.id];
    const after = reviewCard(before, rating, now, reviewOptions(current, now));
    if (card.kind === "verse") after.rung = rating === Rating.Again && step.result?.revealed ? Math.max(0, (Number(before?.rung) || 0) - 1) : nextRung(step.rung, rating);
    // A verse marked as known has now had its first check
    if (after.known === "marked") after.known = "checked";
    state.progress.cards[card.id] = after;
    const unit = state.progress.units[card.unitKey] || {};
    if (!unit.introduced) state.progress.units[card.unitKey] = { ...unit, introduced: dayKey(now) };
    const today = dayKey(now);
    state.progress.days = { ...state.progress.days, [today]: (Number(state.progress.days?.[today]) || 0) + 1 };
    saveProgress();
  }
  session.done += 1;
  if (rating === Rating.Again) {
    session.missed.add(card.id);
    session.queue.splice(requeuePosition(session.queue.length), 0, card.id);
  }
  nextCard();
}

// --- Verses already memorized (learned away from Flash Cards) ---

function finishPlacement() {
  stopListening();
  const session = state.session;
  state.session = null;
  rebuildDeck();
  state.tab = "today";
  render();
  if (session) {
    const missed = session.done - session.placed;
    toast(`Checked ${plural(session.done, "card")}: ${session.placed} known${missed ? `, ${missed} to learn later` : ""}.`);
  }
}

// The verses of the plan not started yet, by chapter
function notStartedByChapter() {
  const groups = new Map();
  for (const unit of state.deck.units) {
    if (!unit.verse) continue;
    const key = `${unit.verse.bookId}:${unit.verse.chapter}`;
    if (!groups.has(key)) {
      groups.set(key, { key, bookId: unit.verse.bookId, chapter: unit.verse.chapter, title: `${bookName(unit.verse.bookId)} ${unit.verse.chapter}`, total: 0, open: [] });
    }
    const group = groups.get(key);
    group.total += 1;
    if (!state.progress.units?.[unit.key]?.introduced) group.open.push(unit.key);
  }
  return [...groups.values()];
}

// The not-started units the form picks: ticked chapters plus typed verse ranges
function pickedKnownUnits(form, groups) {
  const keys = new Set();
  for (const box of form.querySelectorAll("input[name=known-ch]:checked")) {
    groups.find((g) => g.key === box.value)?.open.forEach((key) => keys.add(key));
  }
  const typed = parseRanges(form.elements.namedItem("known-extra").value, state.catalog.bookNames);
  for (const unit of unitsInRanges(state.deck, typed.ranges, rangeCovers)) {
    if (!state.progress.units?.[unit.key]?.introduced) keys.add(unit.key);
  }
  return { keys: [...keys], unknown: typed.unknown };
}

// Cards a check would ask: the verse card, or in a questions-only plan the open questions
function placementQueue(unitKeys) {
  const current = plan();
  const queue = [];
  for (const key of unitKeys) {
    const unit = state.deck.units.find((u) => u.key === key);
    if (!unit) continue;
    const cards = unit.cardIds.map((id) => state.deck.byId.get(id)).filter((c) => c && !state.progress.cards[c.id]?.fsrs);
    const verse = cards.find((c) => c.kind === "verse");
    if (verse) queue.push(verse.id);
    else cards.filter((c) => c.tier <= (Number(current.questionsPerVerse) || Infinity)).forEach((c) => queue.push(c.id));
  }
  return queue;
}

function renderKnown() {
  if (!state.deck) return renderSetup();
  const groups = notStartedByChapter().filter((g) => g.open.length);
  view().innerHTML = `
    <section>
      <h2>Verses you already know</h2>
      <p>Memorized some of your verses before using Flash Cards? Pick them here, so they aren't taught again as new.</p>
      ${
        groups.length
          ? `<form id="known" class="setup">
        <fieldset>
          <legend>Chapters you know</legend>
          <div class="chapter-grid">${groups
            .map((g) => `<label class="chip wide"><input type="checkbox" name="known-ch" value="${esc(g.key)}"><span>${esc(g.title)}${g.open.length < g.total ? ` (${g.open.length} not started)` : ""}</span></label>`)
            .join("")}</div>
          <label class="small">Or verses, like Mark 1:1-20; Mark 2:1-12
            <input name="known-extra" placeholder="Mark 1:1-20">
          </label>
        </fieldset>
        <p class="known-count" role="status" aria-live="polite"></p>
        <p class="form-error" role="alert"></p>
        <div class="actions wrap">
          <button class="primary" type="button" data-action="check-known">Check me on them</button>
          <button class="secondary" type="button" data-action="mark-known">Mark them as known</button>
        </div>
        <p class="small muted"><strong>Check me on them:</strong> say or type each verse from memory. Verses you get right count as known; any you miss stay to learn later. Stop any time and pick up later.</p>
        <p class="small muted"><strong>Mark them as known:</strong> quickest. Each verse comes back once for a quick check from memory, a few a day over the next ${plural(knownDaysFor(plan()), "day")}. A verse missed then goes back to learning. You can change this in the plan's settings.</p>
      </form>`
          : `<p>Every verse in this plan has already been started.</p>`
      }
      <button class="link" data-action="back">Back</button>
    </section>`;
  view().querySelector("[data-action=back]").addEventListener("click", () => {
    state.tab = "today";
    render();
  });
  const form = view().querySelector("#known");
  if (!form) return;
  const count = form.querySelector(".known-count");
  const error = form.querySelector(".form-error");
  const update = () => {
    const { keys, unknown } = pickedKnownUnits(form, groups);
    const minutes = Math.max(1, Math.round((keys.length * 45) / 60));
    count.textContent = keys.length ? `${plural(keys.length, "verse")} picked. Checking them all takes about ${plural(minutes, "minute")}.` : "No verses picked yet.";
    error.textContent = unknown.length ? `Couldn't read: ${unknown.join(", ")}.` : "";
    return keys;
  };
  update();
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.querySelector("[data-action=check-known]").addEventListener("click", () => {
    const keys = update();
    const queue = placementQueue(keys);
    if (!queue.length) {
      error.textContent = "Pick the chapters or verses first.";
      return;
    }
    startSession({ queue }, { placement: true, title: "verses you know" });
  });
  form.querySelector("[data-action=mark-known]").addEventListener("click", () => {
    const keys = update();
    if (!keys.length) {
      error.textContent = "Pick the chapters or verses first.";
      return;
    }
    if (!confirm(`Mark ${plural(keys.length, "verse")} as known? Each comes back once for a quick check over the next ${plural(knownDaysFor(plan()), "day")}.`)) return;
    const now = new Date();
    const current = plan();
    const result = markKnown(state.deck, state.progress, current, keys, now, reviewOptions(current, now));
    state.progress.cards = { ...state.progress.cards, ...result.cards };
    state.progress.units = { ...state.progress.units, ...result.units };
    saveProgress();
    rebuildDeck();
    state.tab = "today";
    render();
    toast(`Marked ${plural(keys.length, "verse")} as known. Each comes back once for a quick check over the next ${plural(knownDaysFor(current), "day")}.`);
  });
}

// --- Cards (browse, star, flag, practice) ---

function chapterGroups() {
  const groups = new Map();
  for (const card of state.deck.cards) {
    const key = card.kind === "custom" ? `set:${card.setName}` : `${card.bookId}:${card.chapter}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        title: card.kind === "custom" ? card.setName : `${bookName(card.bookId)} ${card.chapter}`,
        cards: [],
      });
    }
    groups.get(key).cards.push(card);
  }
  return [...groups.values()];
}

function levelBar(levels) {
  const total = levels.reduce((a, b) => a + b, 0) || 1;
  return `<div class="levels" aria-hidden="true">${levels.map((n, i) => (n ? `<span class="lv lv${i}" style="flex:${n / total}"></span>` : "")).join("")}</div>`;
}

function levelText(levels) {
  return levels.map((n, i) => (n ? `${LEVEL_NAMES[i]}: ${n}` : "")).filter(Boolean).join(", ");
}

function renderCards(openKey = state.openGroup) {
  if (!state.deck) return renderSetup();
  const groups = chapterGroups();
  const flagged = state.deck.cards.filter((c) => state.progress.cards[c.id]?.flagged);
  const starred = state.deck.cards.filter((c) => state.progress.cards[c.id]?.starred);
  view().innerHTML = `
    <section>
      <h2>Cards</h2>
      <p class="muted small">Tap a chapter to see its cards. Practice here doesn't change your schedule.</p>
      <button class="secondary" data-action="known">Add verses I already know</button>
      ${starred.length ? `<button class="secondary" data-practice="starred">Practice ${plural(starred.length, "starred card")}</button>` : ""}
      <ul class="groups">
        ${groups
          .map((group) => {
            const s = summarize(group.cards, state.progress, null);
            const open = group.key === openKey;
            return `<li class="group">
              <button class="group-head" data-group="${esc(group.key)}" aria-expanded="${open}">
                <span class="group-title">${esc(group.title)}</span>
                <span class="small muted">${plural(group.cards.length, "card")}</span>
                ${levelBar(s.levels)}
                <span class="sr-only">${esc(levelText(s.levels))}</span>
              </button>
              ${open ? groupBody(group) : ""}
            </li>`;
          })
          .join("")}
      </ul>
      ${flagged.length ? `<h3>Flagged cards</h3><p class="small">These have a question or answer you marked as wrong. A coach or parent can <a href="https://github.com/antgiant/quiz_pbefocus_com/issues/new" target="_blank" rel="noopener">report them to the question writers</a>.</p><ul class="flagged">${flagged.map((c) => `<li><span class="muted">${esc(c.ref)}</span> ${esc(c.question || "Verse card")}</li>`).join("")}</ul>` : ""}
    </section>`;
  view().querySelectorAll("[data-group]").forEach((button) =>
    button.addEventListener("click", () => {
      state.openGroup = state.openGroup === button.dataset.group ? null : button.dataset.group;
      renderCards();
    })
  );
  view().querySelector("[data-action=known]")?.addEventListener("click", () => {
    state.tab = "known";
    render();
  });
  view().querySelectorAll("[data-practice]").forEach((button) =>
    button.addEventListener("click", () => {
      const which = button.dataset.practice;
      const cards = which === "starred" ? starred : groups.find((g) => g.key === which)?.cards || [];
      if (cards.length) startSession({ queue: cards.map((c) => c.id) }, { practice: true, title: which === "starred" ? "starred cards" : groups.find((g) => g.key === which).title });
    })
  );
  view().querySelectorAll("[data-mark]").forEach((button) =>
    button.addEventListener("click", () => toggleMark(button.dataset.card, button.dataset.mark))
  );
  view().querySelectorAll("[data-show]").forEach((button) =>
    button.addEventListener("click", async () => {
      const card = state.deck.byId.get(button.dataset.show);
      const target = button.nextElementSibling;
      if (!target.hidden) {
        target.hidden = true;
        return;
      }
      target.hidden = false;
      if (card.kind === "verse") target.textContent = (await verseText(card.bookId, card.chapter, card.verse).catch(() => "")) || "Verse text unavailable offline.";
      else target.textContent = card.answer;
    })
  );
}

function groupBody(group) {
  return `<div class="group-body">
    <button class="secondary small-btn" data-practice="${esc(group.key)}">Practice this chapter</button>
    <ul class="card-list">
      ${group.cards
        .map((card) => {
          const entry = state.progress.cards[card.id] || {};
          return `<li>
            <div class="card-line">
              <span class="ref small">${esc(card.ref)}</span>
              <span class="level small">${esc(LEVEL_NAMES[levelOf(entry)])}${entry.known === "marked" ? " · marked known" : ""}</span>
              <button class="icon" data-mark="starred" data-card="${esc(card.id)}" aria-pressed="${entry.starred ? "true" : "false"}" aria-label="Star">${entry.starred ? "★" : "☆"}</button>
              <button class="icon" data-mark="flagged" data-card="${esc(card.id)}" aria-pressed="${entry.flagged ? "true" : "false"}" aria-label="Flag a wrong answer">${entry.flagged ? "⚑" : "⚐"}</button>
            </div>
            <p class="card-q">${esc(card.kind === "verse" ? "Verse" : card.question)}</p>
            <button class="link small" data-show="${esc(card.id)}">Show ${card.kind === "verse" ? "verse" : "answer"}</button>
            <p class="card-a" hidden></p>
          </li>`;
        })
        .join("")}
    </ul>
  </div>`;
}

// --- Progress ---

function renderProgress() {
  if (!state.deck) return renderSetup();
  const now = new Date();
  const current = plan();
  const test = nextTestDate(current.testDates, now);
  const all = summarize(state.deck.cards, state.progress, test);
  const groups = chapterGroups().map((g) => ({ ...g, s: summarize(g.cards, state.progress, test) }));
  const steady = all.levels.slice(3).reduce((a, b) => a + b, 0);
  const weeks = 8;
  const start = addDays(now, -(weeks * 7 - 1));
  const days = [];
  for (let i = 0; i < weeks * 7; i += 1) {
    const d = addDays(start, i);
    days.push({ key: dayKey(d), n: Number(state.progress.days?.[dayKey(d)]) || 0, label: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) });
  }
  const studied = days.filter((d) => d.n).length;
  view().innerHTML = `
    <section>
      <h2>Progress</h2>
      <p>${plural(steady, "card")} of ${all.total} are steady (level 3 or higher).</p>
      ${levelBar(all.levels)}
      <table class="level-table"><tbody>${all.levels.map((n, i) => `<tr><th scope="row">${LEVEL_NAMES[i]}</th><td>${n}</td></tr>`).join("")}</tbody></table>
      ${test ? `<h3>Ready for testing on ${test.toLocaleDateString(undefined, { month: "long", day: "numeric" })}</h3><p class="small muted">The share of each chapter you'd likely recall that day if you stopped studying now. Keep studying and it goes up.</p>` : `<h3>By chapter</h3><p class="small muted">Add a testing date in Settings to see how ready each chapter is.</p>`}
      <table class="chapters">
        <thead><tr><th scope="col">Chapter</th><th scope="col">Steady</th>${test ? `<th scope="col">Test day</th>` : ""}</tr></thead>
        <tbody>${groups.map((g) => `<tr><th scope="row">${esc(g.title)}</th><td>${g.s.levels.slice(3).reduce((a, b) => a + b, 0)} of ${g.s.total}</td>${test ? `<td>${g.s.ready}%</td>` : ""}</tr>`).join("")}</tbody>
      </table>
      <h3>Days studied</h3>
      <p class="small muted">${plural(studied, "day")} in the last ${weeks} weeks. Each square shows the cards studied that day.</p>
      <div class="calendar">${days.map((d) => `<span class="day ${d.n ? "on" : ""}" title="${esc(d.label)}: ${d.n}">${d.n || ""}</span>`).join("")}</div>
    </section>`;
}

// --- Setup (new plan or edit) ---

const TEST_SLOTS = [0, 1, 2, 3];

// A plan being set up is kept on this device as it is typed, so a reload picks up where the learner
// left off. It holds only the form's choices, never study data, and goes when the plan is saved.
const DRAFT_KEY = "pbe-flashcards-setup-draft";
function readSavedDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY));
    return saved && typeof saved === "object" && saved.fields ? saved : null;
  } catch {
    return null;
  }
}
function clearSavedDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // storage can be off; the form still works
  }
}

function renderSetup() {
  if (!state.catalog) return;
  const editing = state.editPlanId ? state.plans.find((p) => p.id === state.editPlanId) : null;
  if (!state.setupDraft || state.setupDraft.forId !== (editing?.id || null)) {
    state.setupDraft = editing ? { ...editing, forId: editing.id } : { ...DEFAULT_PLAN, yearId: state.catalog.years[0], forId: null };
    const saved = readSavedDraft();
    if (saved && saved.forId === (editing?.id || null)) {
      state.setupDraft = { ...state.setupDraft, ...saved.fields, forId: saved.forId };
      state.setupTouched = saved.touched || null;
    } else state.setupTouched = null;
  }
  const draft = state.setupDraft;
  state.tab = "setup";
  const loadedSeason = state.loadedSeasons?.get(draft.yearId);
  const seasonChapters = loadedSeason ? loadedSeason.seasonChapters : null;
  const books = new Map();
  for (const c of seasonChapters || []) {
    if (!books.has(c.bookId)) books.set(c.bookId, []);
    books.get(c.bookId).push(c);
  }
  const whole = new Set(draft.ranges.filter((r) => r.from == null).map((r) => `${r.book}:${r.chapter}`));
  const partial = draft.ranges.filter((r) => r.from != null);
  view().innerHTML = `
    <section>
      <h2>${editing ? "Edit study plan" : "Set up a study plan"}</h2>
      <form id="setup" class="setup">
        <label>Plan name <input name="name" maxlength="60" value="${esc(draft.name)}" placeholder="For example: Block 2 or Mark 1-4"></label>
        <label>Season
          <select name="yearId">${state.catalog.years.map((y) => `<option ${y === draft.yearId ? "selected" : ""}>${esc(y)}</option>`).join("")}</select>
        </label>
        <fieldset class="first-test">
          <legend>First test</legend>
          <p class="small muted">When is your first test? Flash Cards uses it to set your pace so you finish with time to spare. Not known yet? Leave it blank and add it later.</p>
          <label data-suggest hidden>Your conference
            <select name="suggest"><option value="">Choose to fill in the dates…</option></select>
          </label>
          <p class="small muted" data-suggest-note hidden>Choosing your conference fills in its area and conference tests, your union's test and the division finals, when they are posted. They come from the PBEfocus.com <a href="https://pbefocus.com/dates.html" target="_blank" rel="noopener">competition dates</a> page. Check with your conference before you rely on one.</p>
          <label class="small">Testing dates (up to four: area, conference, union, division). The soonest is the first test.</label>
          <div class="dates">${[0, 1, 2, 3].map((i) => `<input type="date" name="test${i}" value="${esc(draft.testDates[i] || "")}" aria-label="Testing date ${i + 1}">`).join("")}</div>
          <label>Spare days before the finish (optional) <input type="number" name="bufferDays" min="0" max="28" value="${esc(bufferDaysFor(draft))}"></label>
          <p class="pace-summary" data-summary role="status" aria-live="polite"></p>
        </fieldset>
        <fieldset>
          <legend>How to study</legend>
          <label class="radio"><input type="radio" name="mode" value="steady" ${draft.mode === "steady" ? "checked" : ""}> Steady plan: the same number of new verses every weekday, all learned a week before your first test</label>
          <label class="radio"><input type="radio" name="mode" value="adaptive" ${draft.mode === "steady" ? "" : "checked"}> Flexible pace: a number of new verses a week, with reviews timed by how well you recall each verse</label>
          <p class="small muted" data-mode-note></p>
          <div data-steady-fields>
            <label>Recheck every learned verse at least every this many days <input type="number" name="validateDays" min="1" max="30" value="${esc(validateDaysFor(draft))}"></label>
            <p class="small muted" data-steady-line></p>
          </div>
        </fieldset>
        <fieldset data-blocks></fieldset>
        <fieldset>
          <legend>Chapters</legend>
          ${
            seasonChapters
              ? [...books]
                  .map(
                    ([bookId, chapters]) => `<div class="book">
                <p class="book-name">${esc(bookName(bookId))} <button type="button" class="link small" data-all="${esc(bookId)}">All</button></p>
                <div class="chapter-grid">${chapters
                  .map((c) => `<label class="chip"><input type="checkbox" name="ch" value="${esc(`${c.bookId}:${c.chapter}`)}" ${whole.has(`${c.bookId}:${c.chapter}`) ? "checked" : ""}><span>${c.chapter}</span></label>`)
                  .join("")}</div>
              </div>`
                  )
                  .join("")
              : `<p class="muted">Loading chapters…</p>`
          }
          <label class="small">Or add verse ranges, like Mark 1:1-20; 1 Peter 2
            <input name="extra" value="${esc(formatRanges(partial, state.catalog.bookNames))}">
          </label>
        </fieldset>
        <fieldset>
          <legend>Cards</legend>
          <label class="radio"><input type="radio" name="cardTypes" value="verses" ${draft.cardTypes === "verses" ? "checked" : ""}> Verses only (how most teams study)</label>
          <label class="radio"><input type="radio" name="cardTypes" value="mixed" ${draft.cardTypes === "mixed" ? "checked" : ""}> Verses and questions</label>
          <label class="radio"><input type="radio" name="cardTypes" value="questions" ${draft.cardTypes === "questions" ? "checked" : ""}> Questions only</label>
          <label>Questions per verse to start
            <select name="questionsPerVerse">
              ${[[1, "1"], [2, "2 (more open as they get steady)"], [4, "4"], [0, "All of them"]].map(([v, t]) => `<option value="${v}" ${Number(draft.questionsPerVerse) === v ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>Pace</legend>
          <div data-adaptive-fields>
            <label>New verses a week <input type="number" name="versesPerWeek" min="1" max="200" value="${esc(draft.versesPerWeek)}"></label>
            <p class="small muted" data-pace></p>
          </div>
          <label class="radio"><input type="checkbox" name="shuffle" ${draft.shuffle ? "checked" : ""}> Shuffle the order of review cards, so verses you know are mixed in with the others</label>
          <label>Known verses: first check within this many days <input type="number" name="knownDays" min="3" max="60" value="${esc(knownDaysFor(draft))}"></label>
          <p class="small muted">Spread over day 3 to this day, a few each day. Later reviews are set by how well you recall them.</p>
        </fieldset>
        <fieldset>
          <legend>Answering</legend>
          <label class="radio"><input type="radio" name="answerStyle" value="speak" ${draft.answerStyle === "speak" ? "checked" : ""}> Say or type it${canListen() ? "" : " (speaking isn't available in this browser, so typing)"}</label>
          <label class="radio"><input type="radio" name="answerStyle" value="listen" ${draft.answerStyle === "listen" ? "checked" : ""}> Listen: cards are read aloud, then say or type it</label>
          <label class="radio"><input type="radio" name="answerStyle" value="flip" ${draft.answerStyle === "flip" ? "checked" : ""}> Think and flip, then grade yourself</label>
          <label>Grade buttons
            <select name="grades"><option value="2" ${Number(draft.grades) !== 4 ? "selected" : ""}>Two: Missed it, Got it</option><option value="4" ${Number(draft.grades) === 4 ? "selected" : ""}>Four: Again, Hard, Good, Easy</option></select>
          </label>
          <label>Session length
            <select name="sessionMinutes">${[5, 10, 15, 20, 30].map((m) => `<option value="${m}" ${Number(draft.sessionMinutes) === m ? "selected" : ""}>${m} minutes</option>`).join("")}</select>
          </label>
        </fieldset>
        <p class="form-error" role="alert"></p>
        <div class="actions">
          <button class="primary" type="submit">${editing ? "Save" : "Start studying"}</button>
          ${editing || plan() ? `<button class="link" type="button" data-action="cancel">Cancel</button>` : ""}
        </div>
      </form>
    </section>`;
  const form = view().querySelector("#setup");
  const f = (name) => form.elements.namedItem(name);
  const pace = () => {
    const n = Number(f("versesPerWeek").value) || 0;
    view().querySelector("[data-pace]").textContent = n ? `About ${Math.ceil(n / 7)} new ${Math.ceil(n / 7) === 1 ? "verse" : "verses"} a day, plus reviews.` : "";
  };
  pace();
  fillBlocksArea();
  f("versesPerWeek").addEventListener("input", pace);

  // --- The first test drives the pace ---
  const touched = { pace: false, minutes: false, mode: Boolean(editing), ...state.setupTouched };
  const modeRadios = [...form.querySelectorAll("input[name=mode]")];
  const steadyRadio = modeRadios.find((r) => r.value === "steady");
  const adaptiveRadio = modeRadios.find((r) => r.value === "adaptive");
  const chosenMode = () => (steadyRadio.checked ? "steady" : "adaptive");
  const day = (key) => {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const longDay = (date) => date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const selectedRanges = () => [
    ...[...form.querySelectorAll("input[name=ch]:checked")].map((box) => {
      const [book, chapter] = box.value.split(":");
      return { book, chapter: Number(chapter) };
    }),
    ...parseRanges(f("extra").value, state.catalog.bookNames).ranges,
  ];
  const refreshPlanHints = () => {
    const now = new Date();
    const test = nextTestDate(TEST_SLOTS.map((i) => f(`test${i}`).value).filter(Boolean), now);
    const total = versesInScope(selectedRanges(), state.catalog.verseCounts).length;
    const buffer = bufferDaysFor({ bufferDays: f("bufferDays").value });
    const p = test && total ? planPace({ totalVerses: total, now, testDate: test, bufferDays: buffer }) : null;
    // A steady plan needs a date to count back from
    steadyRadio.disabled = !test;
    if (!test && steadyRadio.checked) adaptiveRadio.checked = true;
    if (test && !touched.mode) steadyRadio.checked = true;
    const steady = chosenMode() === "steady";
    form.querySelector("[data-steady-fields]").hidden = !steady;
    form.querySelector("[data-adaptive-fields]").hidden = steady;
    form.querySelector("[data-mode-note]").textContent = test ? "" : "The steady plan needs a first testing date.";
    const summary = form.querySelector("[data-summary]");
    if (!test) {
      summary.textContent = "Add your first testing date and Flash Cards will suggest a pace.";
    } else {
      const days = daysBetween(now, test);
      const head = `Your first test is ${days === 0 ? "today" : `in ${plural(days, "day")}`} (${longDay(test)}).`;
      if (!total) summary.textContent = `${head} Pick your chapters to see a pace.`;
      else if (p.late) summary.textContent = `${head} There isn't time to learn all ${plural(total, "verse")} a week before it${buffer ? ` with ${plural(buffer, "spare day")}` : ""}, so they would all open at once. Choose fewer chapters or a later date.`;
      else summary.textContent = `${head} Learning all ${plural(total, "verse")} by ${longDay(p.finish)} takes about ${plural(p.perDay, "new verse")} each weekday (${plural(p.learnDays, "weekday")}), which leaves the last week for review.`;
    }
    const perDay = p && !p.late ? (steady ? p.perDay : Math.ceil(Math.min(200, p.perWeek) / 7)) : 0;
    const minutes = perDay ? Math.ceil((perDay * (SECONDS.verse + SECONDS.newExtra)) / 60) : 0;
    form.querySelector("[data-steady-line]").textContent = steady && minutes ? `That is about ${plural(minutes, "minute")} a day for new verses, plus rechecks.` : "";
    // What the date suggests, until the learner picks their own
    if (p && !touched.pace) {
      f("versesPerWeek").value = Math.max(1, Math.min(200, p.perWeek));
      pace();
    }
    if (minutes && !touched.minutes) {
      const options = [...f("sessionMinutes").options].map((o) => Number(o.value));
      f("sessionMinutes").value = String(options.find((m) => m >= minutes * 1.5) || options[options.length - 1]);
    }
  };
  const saveSetupDraft = () => {
    const fields = {
      name: f("name").value,
      yearId: f("yearId").value,
      ranges: selectedRanges(),
      blockIds: state.setupDraft?.blockIds || [],
      cardTypes: f("cardTypes").value,
      questionsPerVerse: Number(f("questionsPerVerse").value) || DEFAULT_PLAN.questionsPerVerse,
      versesPerWeek: Number(f("versesPerWeek").value) || DEFAULT_PLAN.versesPerWeek,
      mode: chosenMode(),
      bufferDays: f("bufferDays").value,
      validateDays: f("validateDays").value,
      shuffle: f("shuffle").checked,
      knownDays: f("knownDays").value,
      testDates: TEST_SLOTS.map((i) => f(`test${i}`).value).filter(Boolean),
      answerStyle: f("answerStyle").value,
      grades: Number(f("grades").value),
      sessionMinutes: Number(f("sessionMinutes").value),
    };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ forId: state.setupDraft?.forId ?? null, fields, touched, savedAt: Date.now() }));
    } catch {
      // storage can be off; the form still works
    }
  };
  const onFormChange = (event) => {
    const name = event.target?.name;
    if (name === "versesPerWeek") touched.pace = true;
    if (name === "sessionMinutes") touched.minutes = true;
    if (name === "mode") touched.mode = true;
    refreshPlanHints();
    saveSetupDraft();
  };
  form.addEventListener("input", onFormChange);
  form.addEventListener("change", onFormChange);
  const fillSuggestions = (data) => {
    const list = placeChoices(data, f("yearId").value, new Date());
    if (!list.length || !form.isConnected) return;
    const select = f("suggest");
    // By place, so a learner finds their own conference: a group for each union, then the division finals
    for (const { union, places } of list) {
      const section = document.createElement("optgroup");
      section.label = union;
      for (const place of places) section.append(new Option(place, place));
      select.append(section);
    }
    form.querySelector("[data-suggest]").hidden = false;
    form.querySelector("[data-suggest-note]").hidden = false;
  };
  f("suggest").addEventListener("change", () => {
    if (f("suggest").value) {
      // Fill the tests that lead from this place, soonest first, over any dates already there
      const found = datesForPlace(state.competitions, f("yearId").value, f("suggest").value, new Date());
      TEST_SLOTS.forEach((i, n) => {
        f(`test${i}`).value = found[n]?.date || "";
      });
      saveSetupDraft();
    }
    refreshPlanHints();
  });
  if (state.competitions !== undefined) fillSuggestions(state.competitions);
  else
    loadCompetitionDates().then((data) => {
      state.competitions = data;
      fillSuggestions(data);
    });
  refreshPlanHints();
  f("yearId").addEventListener("change", () => {
    // Chapters belong to a season, so a new season starts the chapter picks over
    draft.yearId = f("yearId").value;
    draft.ranges = [];
    draft.blockIds = [];
    renderSetup();
  });
  form.querySelectorAll("[data-all]").forEach((button) =>
    button.addEventListener("click", () => {
      const boxes = [...form.querySelectorAll(`input[name=ch][value^="${button.dataset.all}:"]`)];
      const all = boxes.every((b) => b.checked);
      boxes.forEach((b) => {
        b.checked = !all;
      });
      form.dispatchEvent(new Event("change", { bubbles: true }));
    })
  );
  view().querySelector("[data-action=cancel]")?.addEventListener("click", () => {
    state.editPlanId = null;
    state.setupDraft = null;
    clearSavedDraft();
    state.tab = plan() ? "settings" : "setup";
    render();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = form.querySelector(".form-error");
    const ranges = [...form.querySelectorAll("input[name=ch]:checked")].map((box) => {
      const [book, chapter] = box.value.split(":");
      return { book, chapter: Number(chapter) };
    });
    const extra = parseRanges(f("extra").value, state.catalog.bookNames);
    if (extra.unknown.length) {
      error.textContent = `Couldn't read: ${extra.unknown.join(", ")}. Use a book name from this season, like Mark 1:1-20.`;
      return;
    }
    ranges.push(...extra.ranges);
    if (!ranges.length) {
      error.textContent = "Pick at least one chapter.";
      return;
    }
    if (chosenMode() === "steady" && !nextTestDate(TEST_SLOTS.map((i) => f(`test${i}`).value).filter(Boolean), new Date())) {
      error.textContent = "A steady plan needs a first testing date that hasn't passed.";
      return;
    }
    const { forId, ...base } = draft;
    // Blocks are kept only while the chapters are still exactly the blocks', so a hand edit stops
    // following them. Before the list has loaded, an unchanged plan keeps the blocks it had.
    const blockIds = state.shared
      ? blocksToKeep(state.shared, draft.blockIds || [], ranges)
      : editing && sameRanges(ranges, editing.ranges)
        ? editing.blockIds || []
        : [];
    const saved = {
      ...base,
      blockIds,
      name: f("name").value.trim() || "My study plan",
      yearId: f("yearId").value,
      ranges,
      cardTypes: f("cardTypes").value,
      questionsPerVerse: Number(f("questionsPerVerse").value),
      versesPerWeek: Math.max(1, Math.min(200, Number(f("versesPerWeek").value) || 10)),
      mode: chosenMode(),
      bufferDays: bufferDaysFor({ bufferDays: f("bufferDays").value }),
      validateDays: validateDaysFor({ validateDays: f("validateDays").value }),
      shuffle: f("shuffle").checked,
      knownDays: knownDaysFor({ knownDays: f("knownDays").value }),
      testDates: TEST_SLOTS.map((i) => f(`test${i}`).value).filter(Boolean).sort(),
      answerStyle: f("answerStyle").value,
      grades: Number(f("grades").value),
      sessionMinutes: Number(f("sessionMinutes").value),
    };
    if (editing) {
      state.plans = state.plans.map((p) => (p.id === editing.id ? saved : p));
    } else {
      saved.id = newId();
      saved.createdAt = new Date().toISOString();
      state.plans.push(saved);
      state.planId = saved.id;
    }
    state.editPlanId = null;
    state.setupDraft = null;
    clearSavedDraft();
    await savePlans();
    try {
      await loadPlanData();
    } catch {
      toast("The season's questions couldn't load. Check the connection.");
    }
    state.tab = "today";
    render();
  });
  // Chapters of a season that isn't loaded yet
  if (!seasonChapters && draft.yearId) {
    seasonFor(draft.yearId)
      .then((season) => {
        state.loadedSeasons = state.loadedSeasons || new Map();
        state.loadedSeasons.set(season.yearId, season);
        if (state.tab === "setup") renderSetup();
      })
      .catch(() => {
        const fieldset = view().querySelector("fieldset .muted");
        if (fieldset) fieldset.textContent = "The chapters couldn't load. Check the connection and reload.";
      });
  }
}

// --- Settings ---

function renderSettings() {
  if (!state.catalog) return;
  const current = plan();
  view().innerHTML = `
    <section>
      <h2>Settings</h2>
      <h3>Study plans</h3>
      ${
        state.plans.length
          ? `<ul class="plans">${state.plans
              .map(
                (p) => `<li class="${p.id === state.planId ? "current" : ""}">
            <span><strong>${esc(p.name)}</strong><br><span class="small muted">${esc(p.yearId)} · ${esc(formatRanges(p.ranges, state.catalog.bookNames))}</span></span>
            <span class="plan-actions">
              ${p.id === state.planId ? `<span class="small">In use</span>` : `<button class="link" data-use="${esc(p.id)}">Use</button>`}
              <button class="link" data-edit="${esc(p.id)}">Edit</button>
              <button class="link" data-share-plan="${esc(p.id)}">Share</button>
              <button class="link" data-delete="${esc(p.id)}">Delete</button>
            </span>
          </li>`
              )
              .join("")}</ul>`
          : `<p>No study plan yet.</p>`
      }
      <button class="secondary" data-action="new-plan">New study plan</button>
      <p class="small muted">Share makes a link with the plan's chapters and settings, but none of the progress, for a coach to give a learner.</p>

      <h3>Your own cards</h3>
      <p class="small muted">One card per line: question | answer. A spreadsheet saved as CSV works too (question, answer, reference).</p>
      ${
        state.sets.length
          ? `<ul class="sets">${state.sets
              .map(
                (s) => `<li>
            <label class="radio"><input type="checkbox" data-include="${esc(s.id)}" ${current?.setIds?.includes(s.id) ? "checked" : ""} ${current ? "" : "disabled"}> ${esc(s.name)} (${plural(s.cards.length, "card")})</label>
            <span class="plan-actions"><button class="link" data-share-set="${esc(s.id)}">Share</button><button class="link" data-remove-set="${esc(s.id)}">Remove</button></span>
          </li>`
              )
              .join("")}</ul>`
          : ""
      }
      <details class="add-set">
        <summary>Add a card set</summary>
        <label>Set name <input id="set-name" maxlength="60" placeholder="For example: Coach's names list"></label>
        <label>Cards <textarea id="set-lines" rows="5" placeholder="Who was the father of James and John? | Zebedee"></textarea></label>
        <label class="small">Or a CSV file <input type="file" id="set-file" accept=".csv,.txt,text/csv,text/plain"></label>
        <button class="secondary" data-action="add-set">Add set</button>
      </details>

      <h3>Move progress to another device</h3>
      <p class="small muted">Your progress stays on this device. Copy it to another phone or computer with a file or QR codes. Nothing is lost: the newer review of each card is kept.</p>
      <div class="actions wrap">
        <button class="secondary" data-action="export">Save a progress file</button>
        <label class="secondary file-btn">Open a progress file<input type="file" id="import-file" accept=".json,application/json"></label>
        <button class="secondary" data-action="qr-show">Show QR codes</button>
        <button class="secondary" data-action="qr-scan">Scan QR codes</button>
      </div>

      <h3>About</h3>
      <p class="small">Flash Cards is being tested. Cards come from the reviewed questions in <a href="${QUIZ_URL}" target="_blank" rel="noopener">Quiz</a> and the NKJV text. Reviews are scheduled with FSRS, a spaced repetition method, aimed at your testing dates.</p>
      <p class="small">Speaking answers uses your browser's speech recognition. Flash Cards receives only the words, never audio, and keeps nothing it hears. On some phones the browser's maker may process the speech.</p>
    </section>`;
  const on = (selector, fn) => view().querySelectorAll(selector).forEach((el) => el.addEventListener("click", () => fn(el)));
  on("[data-use]", async (el) => {
    state.planId = el.dataset.use;
    await savePlans();
    await loadPlanData().catch(() => toast("The season's questions couldn't load."));
    state.tab = "today";
    render();
  });
  on("[data-edit]", (el) => {
    state.editPlanId = el.dataset.edit;
    state.setupDraft = null;
    state.tab = "setup";
    render();
  });
  on("[data-delete]", async (el) => {
    const p = state.plans.find((x) => x.id === el.dataset.delete);
    if (!confirm(`Delete "${p.name}" and its progress on this device? This can't be undone. Save a progress file first if you might want it back.`)) return;
    state.plans = state.plans.filter((x) => x.id !== p.id);
    await db.remove(`progress:${p.id}`);
    if (state.planId === p.id) state.planId = state.plans[0]?.id || null;
    await savePlans();
    await loadPlanData().catch(() => {});
    render();
  });
  on("[data-share-plan]", async (el) => {
    const p = state.plans.find((x) => x.id === el.dataset.sharePlan);
    shareLink(`plan=${await encodePlan(p)}`, `Link to the plan "${p.name}"`);
  });
  on("[data-share-set]", async (el) => {
    const s = state.sets.find((x) => x.id === el.dataset.shareSet);
    shareLink(`set=${await encodeSet(s)}`, `Link to the card set "${s.name}"`);
  });
  on("[data-remove-set]", async (el) => {
    const s = state.sets.find((x) => x.id === el.dataset.removeSet);
    if (!confirm(`Remove the set "${s.name}" from this device?`)) return;
    state.sets = state.sets.filter((x) => x.id !== s.id);
    state.plans.forEach((p) => {
      p.setIds = (p.setIds || []).filter((id) => id !== s.id);
    });
    await saveSets();
    await savePlans();
    rebuildDeck();
    renderSettings();
  });
  view().querySelectorAll("[data-include]").forEach((box) =>
    box.addEventListener("change", async () => {
      const id = box.dataset.include;
      current.setIds = box.checked ? [...new Set([...(current.setIds || []), id])] : (current.setIds || []).filter((x) => x !== id);
      await savePlans();
      rebuildDeck();
    })
  );
  on("[data-action=new-plan]", () => {
    state.editPlanId = null;
    state.setupDraft = null;
    state.tab = "setup";
    render();
  });
  on("[data-action=add-set]", async () => {
    const file = view().querySelector("#set-file").files[0];
    const text = `${view().querySelector("#set-lines").value}\n${file ? await file.text() : ""}`;
    const set = cleanSet({ id: newSetId(), name: view().querySelector("#set-name").value, cards: parseCardLines(text) });
    if (!set) {
      toast("No cards found. Put one card per line: question | answer.");
      return;
    }
    state.sets.push(set);
    if (current) current.setIds = [...(current.setIds || []), set.id];
    await saveSets();
    await savePlans();
    rebuildDeck();
    toast(`Added "${set.name}" with ${plural(set.cards.length, "card")}.`);
    renderSettings();
  });
  on("[data-action=export]", async () => {
    const progressByPlan = {};
    for (const p of state.plans) progressByPlan[p.id] = (await db.get(`progress:${p.id}`)) || {};
    progressByPlan[state.planId] = state.progress;
    downloadFile(`flashcards-progress-${dayKey(new Date())}.json`, JSON.stringify(buildExport({ plans: state.plans, progressByPlan, sets: state.sets })));
  });
  view().querySelector("#import-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      await importData(JSON.parse(await file.text()));
    } catch (error) {
      toast(error.message || "That file couldn't be read.");
    }
  });
  on("[data-action=qr-show]", () => openQrShow());
  on("[data-action=qr-scan]", () => openQrScan());
}

async function importData(data) {
  const incoming = readExport(data);
  let plansAdded = 0;
  for (const p of incoming.plans) {
    const mine = state.plans.find((x) => x.id === p.id);
    if (!mine) {
      state.plans.push(p);
      plansAdded += 1;
    }
    const saved = p.id === state.planId ? state.progress : (await db.get(`progress:${p.id}`)) || {};
    const merged = mergeProgress(saved, incoming.progressByPlan[p.id] || {});
    await db.set(`progress:${p.id}`, merged);
    if (p.id === state.planId) state.progress = merged;
  }
  for (const s of incoming.sets) if (!state.sets.some((x) => x.id === s.id)) state.sets.push(s);
  if (!state.planId) state.planId = state.plans[0]?.id || null;
  await savePlans();
  await saveSets();
  await loadPlanData().catch(() => {});
  toast(`Progress copied in${plansAdded ? `, with ${plural(plansAdded, "new plan")}` : ""}.`);
  render();
}

async function shareLink(fragment, title) {
  const url = `${location.origin}${location.pathname}#${fragment}`;
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return;
    } catch {
      // fall back to copying
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied.");
  } catch {
    prompt("Copy this link:", url);
  }
}

// --- QR dialogs ---

function openDialog(html) {
  const dialog = document.getElementById("dialog");
  dialog.innerHTML = `<div class="dialog-body">${html}<div class="actions"><button class="secondary" data-action="close">Close</button></div></div>`;
  dialog.showModal();
  return dialog;
}

async function openQrShow() {
  if (!plan()) return;
  const progressByPlan = { [state.planId]: state.progress };
  const bytes = new TextEncoder().encode(JSON.stringify(buildExport({ plans: [plan()], progressByPlan, sets: state.sets.filter((s) => plan().setIds?.includes(s.id)) })));
  const dialog = openDialog(`<h2>Show to the other device</h2><p class="small">On the other device, open Flash Cards, then Settings, then Scan QR codes. Hold this screen in front of its camera until it says it's done.</p><img class="qr" alt="QR code"><p class="small muted" data-count></p>`);
  let stop = () => {};
  dialog.querySelector("[data-action=close]").addEventListener("click", () => {
    stop();
    dialog.close();
  });
  dialog.addEventListener("close", () => stop(), { once: true });
  try {
    const frames = await encodeFrames(bytes);
    stop = await showFrames(dialog.querySelector("img.qr"), frames, (n, total) => {
      dialog.querySelector("[data-count]").textContent = `Code ${n} of ${total}`;
    });
  } catch (error) {
    dialog.querySelector("[data-count]").textContent = error.message;
  }
}

async function openQrScan() {
  const dialog = openDialog(`<h2>Scan the other device</h2><p class="small">Point the camera at the codes on the other device. The camera picture stays on this device.</p><video class="qr-video" playsinline muted></video><canvas hidden></canvas><p class="small" data-count role="status" aria-live="polite">Starting the camera…</p>`);
  const signal = { stopped: false };
  const finish = () => {
    signal.stopped = true;
    signal.stop?.();
  };
  dialog.querySelector("[data-action=close]").addEventListener("click", () => {
    finish();
    dialog.close();
  });
  dialog.addEventListener("close", finish, { once: true });
  const label = dialog.querySelector("[data-count]");
  try {
    const bytes = await scanFrames(dialog.querySelector("video"), dialog.querySelector("canvas"), (have, count) => {
      label.textContent = `Read ${have} of ${count} codes`;
    }, signal);
    dialog.close();
    await importData(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (error) {
    if (!signal.stopped) label.textContent = error.name === "NotAllowedError" ? "The camera isn't allowed for this site. You can allow it in the browser's settings." : error.message;
  }
}

// For checks from the console while testing
globalThis.pbeFlashcards = { state, recallChance, loadChapterText, TOP_RUNG };
