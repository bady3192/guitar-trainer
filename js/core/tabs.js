// Нижня панель вкладок. Будує кнопки зі списку модулів: піктограма (core/icons.js), а назва —
// у підказці й для екранного читача (aria-label). Модуль без піктограми показується текстом.
import {$} from "./dom.js";
import {ICONS} from "./icons.js";

// Попередні вкладки для кнопки «Назад» (без повторів, найновіша — в кінці).
let cur = null, home = null, trail = [];
const byId = id => document.querySelector('#tabs [data-id="' + id + '"]');

export function initTabs(modules, startId) {
  const tb = $("tabs");
  cur = home = modules.find(m => m.id === startId) || modules[0];
  modules.forEach((m, i) => {
    const b = document.createElement("button");
    if (ICONS[m.id]) { b.innerHTML = ICONS[m.id]; b.setAttribute("aria-label", m.title); b.title = m.title; }
    else b.textContent = m.title;
    b.setAttribute("role", "tab");
    b.dataset.id = m.id;
    b.setAttribute("aria-selected", m === cur);
    b.onclick = () => {
      if (!fromBack && cur !== m) { trail = trail.filter(id => id !== cur.id && id !== m.id); trail.push(cur.id); if (trail.length > 20) trail.shift(); }
      document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === m.id));
      [].forEach.call(tb.children, x => x.setAttribute("aria-selected", x === b));
      if (cur !== m && cur.onHide) cur.onHide();
      cur = m;
      if (m.onShow) m.onShow();
      window.scrollTo(0, 0);
    };
    tb.appendChild(b);
  });
}

/** Перейти на вкладку за id модуля (наприклад, з уроку «Теорії» в «Тренажер»). */
export function goTab(id) {
  const b = byId(id);
  if (b) b.click();
}

/** Поточний модуль вкладки. */
export function currentTab() { return cur; }

let fromBack = false;
/**
 * Крок «Назад» між вкладками: до попередньої відкритої вкладки, а коли їх немає — до стартової.
 * Повертає false, якщо вже на стартовій і повертатися нікуди.
 */
export function tabBack() {
  let id;
  while (trail.length && (id = trail.pop()) === cur.id) id = null;
  if (!id && cur !== home) id = home.id;
  const b = id && byId(id);
  if (!b) return false;
  fromBack = true;
  try { b.click(); } finally { fromBack = false; }
  return true;
}
