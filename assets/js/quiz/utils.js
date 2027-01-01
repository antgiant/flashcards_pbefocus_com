import { numbersToDigits } from "./number-words.js";

export function shuffle(array, seed = Date.now()) {
  const clone = [...array];
  let s = seed % 2147483647;
  if (s <= 0) {
    s += 2147483646;
  }

  function rand() {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  }

  for (let i = clone.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [clone[i], clone[j]] = [clone[j], clone[i]];
  }

  return clone;
}

export function uniqueById(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

export function normalizeText(value) {
  return (value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// normalizeText for grading answers: numbers in words and in digits come out the same
export function normalizeAnswer(value) {
  return normalizeText(numbersToDigits(value));
}

export function csvJoin(values) {
  return values.filter(Boolean).join(", ");
}

export function formatNumberRanges(values) {
  const normalized = Array.from(
    new Set((values || []).map((value) => Number(value)).filter((value) => Number.isFinite(value)))
  ).sort((a, b) => a - b);

  if (!normalized.length) {
    return "";
  }

  const ranges = [];
  let start = normalized[0];
  let previous = normalized[0];

  for (let i = 1; i < normalized.length; i += 1) {
    const current = normalized[i];
    if (current === previous + 1) {
      previous = current;
      continue;
    }

    ranges.push(start === previous ? `${start}` : `${start}-${previous}`);
    start = current;
    previous = current;
  }

  ranges.push(start === previous ? `${start}` : `${start}-${previous}`);
  return ranges.join(", ");
}

export function nowLabel() {
  return new Date().toLocaleString();
}

const AI_MODEL_HINTS = [
  "gpt",
  "gemini",
  "claude",
  "llama",
  "mistral",
  "copilot",
  "openai",
  "anthropic",
  "meta",
  "xai",
  "grok",
  "deepseek",
  "qwen",
  "phi",
  "titan",
  "palm",
  "llm",
];

const AUTOMATED_VALIDATION_METHODS = new Set(["automated_ai", "automated_deterministic"]);

const HUMAN_CREATOR_NAMES = new Set([
  "",
  "human",
  "human_generated",
  "human generated",
  "user-provided",
  "user provided",
  "manual",
]);

function normalizeQuestionCreatorNames(createdBy) {
  if (Array.isArray(createdBy)) {
    return createdBy.flat(Infinity).map((value) => String(value || "").trim()).filter(Boolean);
  }

  const normalized = String(createdBy || "").trim();
  return normalized ? [normalized] : [];
}

function isHumanValidationActor(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return Boolean(normalized) && !AUTOMATED_VALIDATION_METHODS.has(normalized);
}

function isHumanCreatorName(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  if (HUMAN_CREATOR_NAMES.has(normalized)) {
    return true;
  }

  return !AUTOMATED_VALIDATION_METHODS.has(normalized) && !isLikelyAiModelName(normalized);
}

export function isLikelyAiModelName(modelName) {
  const normalized = String(modelName || "").trim().toLowerCase();
  if (!normalized || normalized === "human") {
    return false;
  }

  return AI_MODEL_HINTS.some((hint) => normalized.includes(hint));
}

export function getQuestionSources(question) {
  if (question?.custom) {
    return ["custom"];
  }
  const modelNames = normalizeQuestionCreatorNames(question?.createdBy);
  const humanReviewed = isHumanValidationActor(question?.validatedBy);
  const sources = new Set();

  for (const modelName of modelNames) {
    const normalizedModelName = modelName.toLowerCase();

    if (isHumanCreatorName(normalizedModelName)) {
      sources.add("human_generated");
    }

    if (isLikelyAiModelName(normalizedModelName)) {
      sources.add(humanReviewed ? "ai_human_reviewed" : "ai_unreviewed");
    }
  }

  if (sources.size === 0) {
    sources.add("human_generated");
  }

  return [...sources];
}

export function getQuestionSource(question) {
  return getQuestionSources(question)[0] || "human_generated";
}

export function questionMatchesSelectedSources(question, selectedSources) {
  if (!Array.isArray(selectedSources) || selectedSources.length === 0) {
    return false;
  }

  const questionSources = new Set(getQuestionSources(question));
  return selectedSources.some((source) => questionSources.has(source));
}

// The person's own questions follow their own choice (include / only / exclude); every other
// question follows the "reviewed by" sources, and is left out when only their own are wanted
export function questionPassesSourceFilter(question, settings) {
  const mode = settings?.ownQuestions;
  if (question?.custom) {
    return mode !== "exclude";
  }
  return mode !== "only" && questionMatchesSelectedSources(question, settings?.selectedSources);
}

// Resolves with `fallback` if `promise` hasn't settled after `ms`. Some browsers (iOS Safari in
// particular) can leave an IndexedDB request pending forever, which must not freeze the app.
export function withTimeout(promise, ms, fallback) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}
