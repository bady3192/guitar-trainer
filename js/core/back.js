// Системна кнопка «Назад» (Android, жест «назад», кнопка браузера).
// Замість того щоб закривати застосунок, «Назад» робить крок назад усередині нього:
//   1) закриває відкрите віконце налаштувань ⚙;
//   2) виходить з підрозділу поточної вкладки (кнопки «← …»: глава, вправа, урок, тренажер акорду,
//      «Тренажер ритму» → «Тренажер нот»);
//   3) повертає на попередню вкладку, а зрештою — на стартову;
//   4) на стартовій вкладці показує «Натисніть «Назад» ще раз, щоб вийти»: друге натискання протягом
//      2 секунд закриває застосунок.
// Як це працює: над «своїм» записом історії браузера тримаємо кілька порожніх записів-запобіжників.
// «Назад» знімає один запис (подія popstate), а ми робимо крок назад в інтерфейсі. Запобіжники
// доповнюємо під час дотику чи натискання клавіші: Chrome пропускає записи, додані без дії
// користувача, тож базовий запис ніколи не додаємо «сам по собі» (див. topUp).
import {currentTab, tabBack} from "./tabs.js";

const DEPTH = 3;        // скільки кроків «Назад» поспіль працює без жодного дотику між ними
const EXIT_MS = 2000;   // вікно для другого натискання на стартовій вкладці
let depth = 0;          // на якому запобіжнику зараз (0 — базовий запис застосунку)
let jumping = false;    // наш власний history.go — його popstate не обробляємо
let armed = 0;          // таймер «натисніть ще раз»
let toast = null;

const visible = el => !!(el && el.offsetParent !== null);

function push() { depth++; history.pushState({gt: depth}, ""); }
/** Доповнити запобіжники до DEPTH. activated — викликано з дії користувача. */
function topUp(activated) {
  if (armed || jumping) return;
  // без дії користувача не додаємо запис із базового: Chrome позначив би базовий запис як «пропускати»,
  // і «Назад» одразу закрив би застосунок
  if (!activated && depth === 0) return;
  while (depth < DEPTH) push();
}

/** Один крок назад в інтерфейсі. false — кроків більше немає (стартова вкладка). */
export function stepBack() {
  const dlg = document.querySelector("dialog[open]");
  if (dlg) {
    const x = dlg.querySelector("[data-close]");
    if (x) x.click(); else if (dlg.close) dlg.close(); else dlg.removeAttribute("open");
    return true;
  }
  const m = currentTab(), sec = m && document.getElementById(m.id);
  if (sec) {
    // кнопка «← …» видимого підрозділу (перша у видимій частині вкладки)
    const b = [].find.call(sec.querySelectorAll(".nback, [data-back]"), visible);
    if (b) { b.click(); window.scrollTo(0, 0); return true; }
    if (m.back && m.back()) return true;
  }
  return tabBack();
}

function showToast(text) {
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast"; toast.setAttribute("role", "status"); toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }
  toast.textContent = text;
  toast.classList.add("on");
}
function hideToast() { if (toast) toast.classList.remove("on"); }

function disarm() { if (armed) { clearTimeout(armed); armed = 0; hideToast(); } }

function onPop(e) {
  const d = (e.state && e.state.gt) || 0, prev = depth;
  depth = d;
  if (jumping) { jumping = false; return; }
  if (d >= prev) return; // «Вперед» у браузері — нічого не робимо
  if (armed) return;     // сюди не доходить (запобіжників немає), але про всяк випадок
  if (stepBack()) { topUp(false); return; }
  // Стартова вкладка: попереджаємо і стаємо на базовий запис, щоб наступне «Назад» закрило застосунок.
  if (depth > 0) { jumping = true; history.go(-depth); }
  showToast("Натисніть «Назад» ще раз, щоб вийти");
  armed = setTimeout(() => { armed = 0; hideToast(); }, EXIT_MS);
}

export function initBack() {
  if (!window.history || !history.pushState) return;
  history.replaceState({gt: 0}, "");
  depth = 0;
  window.addEventListener("popstate", onPop);
  // дотик / клік / клавіша — дія користувача: тут можна безпечно доповнити запобіжники
  // (лише справжні дії: наші власні b.click() у stepBack мають isTrusted = false)
  const act = e => { if (e.isTrusted) { disarm(); topUp(true); } };
  window.addEventListener("click", act, true);
  window.addEventListener("pointerup", act, true);
  window.addEventListener("keydown", e => { if (e.key !== "Escape") act(e); }, true);
  // Перший запобіжник ставимо одразу. Якщо браузер його не врахує (не було дії користувача),
  // буде як без нього; після першого дотику все запрацює повністю.
  push();
}
