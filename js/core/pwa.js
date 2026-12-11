// PWA: реєстрація service worker (sw.js) і кнопка «Оновити», коли вийшла нова версія.
export function initPWA() {
  if (!("serviceWorker" in navigator)) return;
  // Перезавантажуємо сторінку один раз, коли нова версія взяла керування
  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return; // перше встановлення — перезавантаження не треба
    reloading = true;
    location.reload();
  });

  const start = async () => {
    let reg;
    try { reg = await navigator.serviceWorker.register("sw.js"); }
    catch (e) { console.warn("Service worker не зареєстровано:", e); return; }

    const offer = w => { if (w && navigator.serviceWorker.controller) showUpdate(w); };
    offer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w && w.addEventListener("statechange", () => { if (w.state === "installed") offer(w); });
    });
    // Перевіряємо оновлення, коли застосунок знову відкривають
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") reg.update().catch(() => {});
    });
  };
  // Реєструємо після завантаження сторінки, щоб не гальмувати перший запуск
  if (document.readyState === "complete") start(); else window.addEventListener("load", start);
}

function showUpdate(worker) {
  if (document.getElementById("upd")) return;
  const d = document.createElement("div");
  d.id = "upd";
  d.setAttribute("role", "status");
  d.innerHTML = '<span>Є нова версія тренажера</span><button class="btn" type="button">Оновити</button>';
  d.querySelector("button").onclick = () => { d.querySelector("button").disabled = true; worker.postMessage("skipWaiting"); };
  document.body.appendChild(d);
}
