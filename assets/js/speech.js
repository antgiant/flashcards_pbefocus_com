// Speaking answers (speech to text) and hearing cards read aloud (text to speech), both done by
// the browser. Flash Cards never receives or keeps any audio: only the words come back. Where
// the browser can recognize speech on the device itself, Flash Cards asks for that.
const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export function canListen() {
  return typeof Recognition === "function";
}

export function canSpeak() {
  return Boolean(globalThis.speechSynthesis && globalThis.SpeechSynthesisUtterance);
}

// Starts listening. `onText(text, final)` gets the words so far; returns { stop() }.
// Ends by itself after a pause; `onEnd(error?)` is called once.
export function listen({ onText, onEnd, lang = "en-US" }) {
  if (!canListen()) {
    onEnd?.(new Error("Speech isn't available in this browser"));
    return { stop() {} };
  }
  const recognition = new Recognition();
  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.maxAlternatives = 1;
  if ("processLocally" in recognition) {
    try {
      recognition.processLocally = true;
    } catch {
      // Some versions only accept it after the language pack is installed
    }
  }
  let finalText = "";
  let ended = false;
  let silenceTimer = null;
  const finish = (error) => {
    if (ended) return;
    ended = true;
    clearTimeout(silenceTimer);
    onEnd?.(error);
  };
  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result.isFinal) finalText += `${result[0].transcript} `;
      else interim += result[0].transcript;
    }
    onText?.(`${finalText}${interim}`.replace(/\s+/g, " ").trim(), !interim);
    // Stop after 2.5 seconds without new words
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => recognition.stop(), 2500);
  };
  recognition.onerror = (event) => {
    const messages = {
      "not-allowed": "The microphone isn't allowed for this site. You can allow it in the browser's settings.",
      "service-not-allowed": "Speech recognition isn't allowed in this browser.",
      "no-speech": null,
      aborted: null,
      "language-not-supported": "This browser can't recognize English speech here.",
      network: "Speech recognition needs an internet connection in this browser.",
    };
    const message = event.error in messages ? messages[event.error] : "Speech recognition stopped.";
    finish(message ? new Error(message) : undefined);
  };
  recognition.onend = () => finish();
  try {
    recognition.start();
  } catch (error) {
    finish(error);
  }
  return {
    stop() {
      try {
        recognition.stop();
      } catch {
        finish();
      }
    },
  };
}

export function speak(text, { rate = 0.95 } = {}) {
  if (!canSpeak() || !text) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = rate;
  speechSynthesis.speak(utterance);
}

export function stopSpeaking() {
  if (canSpeak()) speechSynthesis.cancel();
}
