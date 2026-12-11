// Мікрофон для тренажера ритму: власний AudioContext, у якому і клацання, і
// визначення ударів, тож обидва мають один годинник (ctx().currentTime).
//   startOnsets() → Promise; onOnset(fn) — fn(t, peak, flux); onLevel(fn) — fn(peak, flux)
//     (flux — «сила удару»: на скільки дБ звук раптом став гучнішим, див. onset-worklet.js)
//   onStatus(fn)  — fn(status, detail): "requesting" | "on" | "off" | "silent" | "unsupported" | "error"
//                   "silent" — мікрофон дозволено, але звук із нього не надходить
//   setThreshold(flux, gate), setMask(loop, bleed), noteClick(t), stopOnsets(), isOn(), ctx()
//
// Чому окремо від core/pitch.js: тут потрібні точний час ударів (AudioWorklet) і один
// годинник із клацаннями. Мікрофон «сирий», як у тюнері: ехоподавлення на телефонах
// вмикає голосовий режим, який глушить короткі різкі звуки (оплески майже не чути),
// а шумозаглушення й автопідсилення теж «з'їдають» удари й змінюють гучність.
// Клацання з динаміка не плутаємо з ударами: детектор не слухає його частот (1–2.3 кГц),
// а калібрування міряє, як і коли воно доходить у мікрофон (setMask).
// Створений тут AudioContext (ctx()) тренажер ритму бере й для клацань.
const onsetListeners = [], levelListeners = [], statusListeners = [];
let ac = null, node = null, stream = null;

export function onOnset(fn) { onsetListeners.push(fn); }
export function onLevel(fn) { levelListeners.push(fn); }
export function onStatus(fn) { statusListeners.push(fn); }
export function isOn() { return !!stream; }
export function ctx() { return ac; }
function status(s, detail) { statusListeners.forEach(fn => fn(s, detail)); }

/** Розбудити звук після дотику (браузери можуть призупинити AudioContext). */
export function resumeAudio() { if (ac && ac.state !== "running") ac.resume().catch(() => {}); }

/** Поріг сили удару (потік, дБ) і поріг рівня (пік 0…1, тихіше — шум). */
export function setThreshold(thr, gate) { if (node) node.port.postMessage(gate === undefined ? {thr} : {thr, gate}); }
/** Як клацання з динаміка чути в мікрофоні: через loop с, із силою удару bleed (0 — не чути). */
export function setMask(loop, bleed) { if (node) node.port.postMessage({mask: {loop, bleed}}); }
/** Повідомити детектору, що о t (час AudioContext) пролунає клацання. */
export function noteClick(t) { if (node) node.port.postMessage({click: t}); }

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
  // Спершу мікрофон, потім AudioContext (як у core/pitch.js): якщо створити контекст
  // раніше, Safari на iPhone може віддавати з мікрофона тишу через різну частоту дискретизації.
  // Поки мікрофон увімкнений, браузер дозволяє звук і без нового натискання.
  return navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}})
    .then(s => {
      stream = s;
      ac = new AC({latencyHint: "interactive"});
      return ac.resume().catch(() => {}).then(() => ac.audioWorklet.addModule(new URL("./onset-worklet.js", import.meta.url)));
    })
    .then(() => {
      const a = ac;
      node = new AudioWorkletNode(a, "onset-processor");
      let heard = false;
      node.port.onmessage = e => {
        const d = e.data;
        if (d.peak > 0) heard = true; // справжній мікрофон ніколи не дає рівно 0
        if (d.type === "onset") onsetListeners.forEach(fn => fn(d.t, d.peak, d.flux));
        else levelListeners.forEach(fn => fn(d.peak, d.flux));
      };
      // Вузол треба під'єднати до виходу, щоб браузер його обробляв; звук він не видає.
      a.createMediaStreamSource(stream).connect(node); node.connect(a.destination);
      // Якщо за секунду з мікрофона не прийшло жодного звуку (або контекст призупинений), пробуємо ще раз
      // і за потреби просимо торкнутися екрана (дотик теж запускає звук, див. resumeAudio).
      setTimeout(() => {
        if (heard || ac !== a) return;
        a.resume().catch(() => {});
        setTimeout(() => { if (!heard && ac === a) status("silent"); }, 800);
      }, 1000);
      status("on");
    })
    .catch(e => {
      if (stream) stream.getTracks().forEach(t => t.stop());
      stream = null; node = null; if (ac) ac.close(); ac = null;
      status("error", (e && e.name) || "помилка");
      throw e;
    });
}
