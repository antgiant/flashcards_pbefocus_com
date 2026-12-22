// Moving progress phone to phone with QR codes: one device shows a short loop of codes, the other
// scans them with its camera. No account and no internet; the camera image is only read in memory.
// The code format is Score's QR merge (PBEQR1 frames), with its own prefix so the two never mix.
const PREFIX = "PBEFC1";
const CHUNK_CHARS = 600;
const FRAME_MS = 700;
const QRCODE_PATH = "assets/vendor/qrcode-generator.js";
const JSQR_PATH = "assets/vendor/jsQR.js";

function toBase64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
}

async function streamBytes(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

const canCompress = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";

export async function encodeFrames(bytes) {
  let flag = "r";
  let body = bytes;
  if (canCompress()) {
    const z = await streamBytes(bytes, new CompressionStream("deflate-raw"));
    if (z.length < bytes.length) {
      flag = "z";
      body = z;
    }
  }
  const text = toBase64(body);
  const id = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("");
  const chunks = [];
  for (let i = 0; i < text.length; i += CHUNK_CHARS) chunks.push(text.slice(i, i + CHUNK_CHARS));
  if (!chunks.length) chunks.push("");
  return chunks.map((chunk, n) => [PREFIX, id, flag, n + 1, chunks.length, chunk].join("|"));
}

function parseFrame(text) {
  if (typeof text !== "string" || !text.startsWith(`${PREFIX}|`)) return null;
  const parts = text.split("|");
  if (parts.length !== 6) return null;
  const index = Number(parts[3]);
  const count = Number(parts[4]);
  if (!(count >= 1) || !(index >= 1) || index > count || !["z", "r"].includes(parts[2])) return null;
  return { id: parts[1], flag: parts[2], index, count, data: parts[5] };
}

export function createCollector() {
  let current = null;
  return {
    add(text) {
      const frame = parseFrame(text);
      if (!frame) return { state: "ignored" };
      if (!current || current.id !== frame.id || current.count !== frame.count) {
        current = { id: frame.id, flag: frame.flag, count: frame.count, parts: {}, have: 0, done: false };
      }
      if (!(frame.index in current.parts)) {
        current.parts[frame.index] = frame.data;
        current.have += 1;
      }
      if (current.have < current.count || current.done) return { state: "progress", have: current.have, count: current.count };
      current.done = true;
      let text64 = "";
      for (let i = 1; i <= current.count; i += 1) text64 += current.parts[i];
      const raw = fromBase64(text64);
      const bytes = current.flag === "z" ? streamBytes(raw, new DecompressionStream("deflate-raw")) : Promise.resolve(raw);
      return { state: "complete", have: current.have, count: current.count, bytes };
    },
  };
}

const scripts = new Map();
function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = src;
        el.async = true;
        el.onload = resolve;
        el.onerror = () => {
          scripts.delete(src);
          reject(new Error(`Couldn't load ${src}`));
        };
        document.head.append(el);
      })
    );
  }
  return scripts.get(src);
}

// Shows the frames in a loop inside `img`; returns a stop function
export async function showFrames(img, frames, onFrame) {
  await loadScript(QRCODE_PATH);
  const urls = frames.map((text) => {
    const qr = globalThis.qrcode(0, "L");
    qr.addData(text, "Byte");
    qr.make();
    return qr.createDataURL(4, 4);
  });
  let n = 0;
  let timer = null;
  const tick = () => {
    img.src = urls[n];
    onFrame?.(n + 1, urls.length);
    n = (n + 1) % urls.length;
    timer = setTimeout(tick, FRAME_MS);
  };
  tick();
  return () => clearTimeout(timer);
}

async function createReader() {
  if (typeof BarcodeDetector === "function" && BarcodeDetector.getSupportedFormats) {
    try {
      const formats = await BarcodeDetector.getSupportedFormats();
      if (formats.includes("qr_code")) {
        const detector = new BarcodeDetector({ formats: ["qr_code"] });
        return async (video) => (await detector.detect(video)).map((code) => code.rawValue);
      }
    } catch {
      // fall through to jsQR
    }
  }
  await loadScript(JSQR_PATH);
  return async (video, canvas) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return [];
    const scale = Math.min(1, 720 / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const found = globalThis.jsQR(image.data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
    return found ? [found.data] : [];
  };
}

// Scans with the camera into `video` until every frame is read. Resolves the bytes.
// `signal.stopped` set to true ends the scan.
export async function scanFrames(video, canvas, onProgress, signal = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't use the camera here.");
  const [stream, read] = await Promise.all([
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }),
    createReader(),
  ]);
  const stop = () => stream.getTracks().forEach((track) => track.stop());
  signal.stop = stop;
  try {
    video.srcObject = stream;
    await video.play();
    const collector = createCollector();
    while (!signal.stopped) {
      const texts = await read(video, canvas).catch(() => []);
      for (const text of texts) {
        const result = collector.add(text);
        if (result.state === "progress") onProgress?.(result.have, result.count);
        if (result.state === "complete") {
          onProgress?.(result.count, result.count);
          return await result.bytes;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    throw new Error("Scan stopped");
  } finally {
    stop();
  }
}
