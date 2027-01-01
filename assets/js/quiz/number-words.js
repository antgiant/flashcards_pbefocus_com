// Numbers written as words and as digits mean the same thing when answers are graded:
// "three" and "3", "twenty-one" and "21", "one hundred and twenty" and "120", "third" and "3rd".
// Pure: no DOM, no storage. Used by the graders through normalizeAnswer (utils.js).

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES = { hundred: 100, thousand: 1000, million: 1000000 };

// "third" is the ordinal of three, and so on
const ORDINALS = {
  first: "one", second: "two", third: "three", fourth: "four", fifth: "five", sixth: "six", seventh: "seven", eighth: "eight", ninth: "nine",
  tenth: "ten", eleventh: "eleven", twelfth: "twelve", thirteenth: "thirteen", fourteenth: "fourteen", fifteenth: "fifteen",
  sixteenth: "sixteen", seventeenth: "seventeen", eighteenth: "eighteen", nineteenth: "nineteen",
  twentieth: "twenty", thirtieth: "thirty", fortieth: "forty", fiftieth: "fifty", sixtieth: "sixty", seventieth: "seventy",
  eightieth: "eighty", ninetieth: "ninety", hundredth: "hundred", thousandth: "thousand", millionth: "million",
};

// What a word is in a number: { kind, value, ordinal }
function look(word) {
  let w = String(word || "").toLowerCase();
  let ordinal = false;
  if (Object.hasOwn(ORDINALS, w)) {
    w = ORDINALS[w];
    ordinal = true;
  }
  if (Object.hasOwn(UNITS, w)) return { kind: w === "zero" ? "zero" : "unit", value: UNITS[w], ordinal };
  if (Object.hasOwn(TEENS, w)) return { kind: "teen", value: TEENS[w], ordinal };
  if (Object.hasOwn(TENS, w)) return { kind: "tens", value: TENS[w], ordinal };
  // "five thousands" is a slip the graders forgive for any word, so the plural counts too
  const single = w.replace(/s$/, "");
  if (Object.hasOwn(SCALES, single)) return { kind: "scale", value: SCALES[single], ordinal };
  return null;
}

export function isNumberWord(word) {
  return look(word) !== null;
}

export function ordinalSuffix(n) {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return "th";
  return { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
}

// Adds the next word to a number being read: { total, current }, or null when it doesn't belong
// ("twenty one" does, "one two" is two numbers, "thirteen fourteen" is too)
function extend(state, word) {
  const { total, current } = state;
  switch (word.kind) {
    case "zero":
      return current === 0 && total === 0 ? { total, current: 0 } : null;
    case "unit":
      return current % 100 === 0 || (current % 100 >= 20 && current % 10 === 0) ? { total, current: current + word.value } : null;
    case "teen":
    case "tens":
      return current % 100 === 0 ? { total, current: current + word.value } : null;
    case "scale":
      if (word.value === 100) return current < 100 ? { total, current: (current || 1) * 100 } : null;
      return current < 1000 ? { total: total + (current || 1) * word.value, current: 0 } : null;
    default:
      return null;
  }
}

// Reads the number that starts at parts[start]; returns { text, end } or null
function readNumber(parts, start) {
  let state = { total: 0, current: 0 };
  let word = look(parts[start]);
  if (!word) return null;
  state = extend(state, word);
  if (!state) return null;
  let end = start + 1;
  let ordinal = word.ordinal;
  let j = start;
  while (!ordinal) {
    // Words of one number are joined by spaces or a hyphen; "and" may follow a hundred or a thousand
    let next = j + 2;
    if (!/^[\s-]+$/.test(parts[j + 1] || "")) break;
    if (String(parts[next]).toLowerCase() === "and" && /^\s+$/.test(parts[j + 1]) && /^\s+$/.test(parts[j + 3] || "") && state.current % 100 === 0 && state.total + state.current >= 100) {
      next = j + 4;
    }
    const more = look(parts[next]);
    const grown = more && extend(state, more);
    if (!grown) break;
    state = grown;
    ordinal = more.ordinal;
    j = next;
    end = next + 1;
  }
  const value = state.total + state.current;
  return { text: `${value}${ordinal ? ordinalSuffix(value) : ""}`, end };
}

// The text with numbers written in words turned into digits: "Twenty-one days" becomes "21 days".
// Digits are left alone, except that thousands commas go ("1,000" is "1000").
export function numbersToDigits(text) {
  const source = String(text ?? "")
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/\ban?\s+(?=(?:hundred|thousand|million)\b)/gi, "one ");
  const parts = source.match(/[A-Za-z]+|\d+[A-Za-z]*|[^A-Za-z\d]+/g) || [];
  const out = [];
  for (let i = 0; i < parts.length; ) {
    const number = readNumber(parts, i);
    if (number) {
      out.push(number.text);
      i = number.end;
    } else {
      out.push(parts[i]);
      i += 1;
    }
  }
  return out.join("");
}

// Plain words (letters and digits only) with the words of each number joined: ["five", "thousand", "men"]
// becomes [{ text: "5000", count: 2 }, { text: "men", count: 1 }], where count is how many words it took
export function mergeNumberWords(tokens) {
  const parts = [];
  tokens.forEach((token, i) => {
    if (i) parts.push(" ");
    parts.push(String(token));
  });
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const number = readNumber(parts, i);
    if (number) {
      out.push({ text: number.text, count: (number.end - i + 1) / 2 });
      i = number.end - 1;
    } else {
      out.push({ text: parts[i], count: 1 });
    }
  }
  return out;
}
