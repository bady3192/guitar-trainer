// Нижня панель вкладок. Будує кнопки зі списку модулів.
import {$} from "./dom.js";

export function initTabs(modules, startId) {
  const tb = $("tabs");
  let cur = modules.find(m => m.id === startId) || modules[0];
  modules.forEach((m, i) => {
    const b = document.createElement("button");
    b.textContent = m.title;
    b.setAttribute("role", "tab");
    b.dataset.id = m.id;
    b.setAttribute("aria-selected", m === cur);
    b.onclick = () => {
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
  const b = document.querySelector('#tabs [data-id="' + id + '"]');
  if (b) b.click();
}
