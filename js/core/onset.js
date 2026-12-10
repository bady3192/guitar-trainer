// Мікрофон для тренажера ритму: власний AudioContext, у якому і клацання, і
// визначення ударів, тож обидва мають один годинник (ctx().currentTime).
//   startOnsets() → Promise; onOnset(fn) — fn(t, peak); onLevel(fn) — fn(peak)
//   onStatus(fn)  — fn(status, detail): "requesting" | "on" | "off" | "unsupported" | "error"
//   setThreshold(v), stopOnsets(), isOn(), ctx()
//
// Чому окремо від core/pitch.js: для висоти звуку ехоподавлення вимкнене, а тут
// воно потрібне: клацання з динаміка не повинні зараховуватися як оплески.
// Шумозаглушення й автопідсилення вимкнені, бо вони «з'їдають» короткі удари
// й змінюють гучність, від якої залежить поріг.
const onsetListeners = [], levelListeners = [], statusListeners = [];
let ac = null, node = null, stream = null;

export function onOnset(fn) { onsetListeners.push(fn); }
export function onLevel(fn) { levelListeners.push(fn); }
export function onStatus(fn) { statusListeners.push(fn); }
export function isOn() { return !!stream; }
export function ctx() { return ac; }
function status(s, detail) { statusListeners.forEach(fn => fn(s, detail)); }

export function setThreshold(v) { if (node) node.port.postMessage({thr: v}); }

export function stopOnsets() {
  if (!stream) return;
  stream.getTracks().forEach(t => t.stop()); stream = null;
  if (node) node.disconnect(); node = null;
  ac.close(); ac = null;
  status("off");
}

/** Вмикає мікрофон. Викликати з обробника натискання (вимога браузерів до звуку). */
export function startOnsets() {
  if (stream) return Promise.resolve();
  status("requesting");
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !AC || !window.AudioWorkletNode) {
    status("unsupported"); return Promise.reject(new Error("unsupported"));
  }
  // Контекст створюємо одразу, поки триває натискання, інакше iOS не дасть звуку.
  ac = new AC({latencyHint: "interactive"}); ac.resume();
  const a = ac;
  return navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: false, autoGainControl: false}})
    .then(s => {
      stream = s;
      return a.audioWorklet.addModule(new URL("./onset-worklet.js", import.meta.url));
    })
    .then(() => {
      node = new AudioWorkletNode(a, "onset-processor");
      node.port.onmessage = e => {
        const d = e.data;
        if (d.type === "onset") onsetListeners.forEach(fn => fn(d.t, d.peak));
        else levelListeners.forEach(fn => fn(d.peak));
      };
      // Вузол треба під'єднати до виходу, щоб браузер його обробляв; звук він не видає.
      a.createMediaStreamSource(stream).connect(node); node.connect(a.destination);
      status("on");
    })
    .catch(e => {
      if (stream) stream.getTracks().forEach(t => t.stop());
      stream = null; node = null; if (ac) ac.close(); ac = null;
      status("error", (e && e.name) || "помилка");
      throw e;
    });
}
