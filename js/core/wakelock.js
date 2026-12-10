// Не дає екрану згаснути, поки сторінка відкрита (Screen Wake Lock API).
// Браузер сам знімає блокування, коли вкладку згорнули, тож при поверненні
// просимо його знову. Деякі браузери (Safari) дозволяють це лише після дотику,
// тому повторюємо спробу й при першому натисканні. Якщо API немає — нічого не робимо.
let lock = null;

function request() {
  if (lock || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
  navigator.wakeLock.request("screen").then(l => {
    lock = l;
    l.addEventListener("release", () => { lock = null; });
  }).catch(() => {});
}

export function initWakeLock() {
  if (!("wakeLock" in navigator)) return;
  request();
  document.addEventListener("visibilitychange", request);
  document.addEventListener("pointerdown", request, {passive: true});
}
