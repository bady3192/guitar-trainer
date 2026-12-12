// Віконце налаштувань за піктограмою-шестернею (спільне для Тюнера, Метронома й Тренажера ритму).
// Регулятори (чутливість, затримка, калібрування) не стоять на екрані весь час: вони лежать у
// <dialog>, який відкривається кнопкою ⚙ і закривається кнопкою «Готово», хрестиком, клавішею Esc
// або дотиком поза віконцем. Вміст віконця завжди є в DOM, тож модулі звертаються до своїх
// повзунків через $(id) так само, як раніше, а збережені значення не змінюються.
import {$} from "./dom.js";

const GEAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.4 7.4 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.4h-4a.5.5 0 0 0-.5.4l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5c.1.2.4.3.6.2l2.5-1c.5.4 1.1.7 1.7 1l.4 2.6c0 .2.2.4.5.4h4c.3 0 .5-.2.5-.4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6L19.4 13ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"/></svg>';

/** HTML кнопки-шестерні. Ставиться в картку (кладеться в її правий верхній кут). */
export function gearButton(id, label) {
  return `<button type="button" class="gear" id="${id}" aria-label="${label}" aria-haspopup="dialog">${GEAR}</button>`;
}

/** HTML віконця: заголовок, хрестик, вміст і кнопка «Готово». */
export function settingsDialog(id, title, body) {
  return `<dialog class="sdlg" id="${id}" aria-labelledby="${id}T">
<div class="sdlg-in">
<div class="sdlg-head"><h3 id="${id}T">${title}</h3><button type="button" class="sdlg-x" data-close aria-label="Закрити">✕</button></div>
${body}
<p class="sdlg-foot"><button type="button" class="btn" data-close>Готово</button></p>
</div>
</dialog>`;
}

/**
 * Під'єднати кнопку до віконця. Повертає {open, close, isOpen}.
 * onOpen / onClose — необов'язкові, викликаються після відкриття / закриття.
 */
export function initSettings(btnId, dlgId, opts = {}) {
  const btn = $(btnId), dlg = $(dlgId);
  const native = typeof dlg.showModal === "function";
  const isOpen = () => dlg.open || dlg.hasAttribute("open");
  function open() {
    if (isOpen()) return;
    if (native) dlg.showModal(); else { dlg.setAttribute("open", ""); dlg.classList.add("sdlg-fallback"); }
    btn.setAttribute("aria-expanded", "true");
    if (opts.onOpen) opts.onOpen();
  }
  function close() {
    if (!isOpen()) return;
    if (native) dlg.close(); else { dlg.removeAttribute("open"); dlg.classList.remove("sdlg-fallback"); finish(); }
  }
  function finish() {
    btn.setAttribute("aria-expanded", "false");
    if (opts.onClose) opts.onClose();
    btn.focus({preventScroll: true});
  }
  btn.setAttribute("aria-expanded", "false");
  btn.addEventListener("click", open);
  // Esc: браузер сам закриває <dialog> (подія cancel → close).
  dlg.addEventListener("close", finish);
  dlg.addEventListener("keydown", e => { if (e.key === "Escape" && !native) { e.preventDefault(); close(); } });
  dlg.addEventListener("click", e => {
    // Дотик по затемненню довкола: ціль — сам <dialog> (вміст лежить у .sdlg-in).
    if (e.target === dlg || e.target.closest("[data-close]")) close();
  });
  return {open, close, isOpen};
}
