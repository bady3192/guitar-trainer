// Нижня панель вкладок. Будує кнопки зі списку модулів.
import {$} from "./dom.js";

export function initTabs(modules) {
  const tb = $("tabs");
  modules.forEach((m, i) => {
    const b = document.createElement("button");
    b.textContent = m.title;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", i === 0);
    b.onclick = () => {
      document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === m.id));
      [].forEach.call(tb.children, x => x.setAttribute("aria-selected", x === b));
      if (m.onShow) m.onShow();
      window.scrollTo(0, 0);
    };
    tb.appendChild(b);
  });
}
