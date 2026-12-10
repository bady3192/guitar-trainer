// Спільний стан прогресу (localStorage "gt1") і події його зміни.
// Модулі читають і змінюють S, а потім викликають mark() або save().
import {mergeStats} from "./stats.js";
const KEY = "gt1";
const blank = () => ({chords: {}, quiz: {}, days: {}});

export let S = blank();
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(S, JSON.parse(raw)); } catch (e) {}

let pushHandler = null;      // встановлює модуль синхронізації
const replacedListeners = []; // модулі, яким треба перемалюватися після заміни стану

export function persist() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
export function save() { S.t = Date.now(); persist(); if (pushHandler) pushHandler(S); }
export function today() { return new Date().toISOString().slice(0, 10); }
/** Позначити сьогоднішній день як день занять і зберегти. */
export function mark() { S.days[today()] = 1; save(); }

/** Синхронізація реєструє тут функцію, яка відправляє стан у хмару. */
export function setPushHandler(fn) { pushHandler = fn; }
/** Підписка на повну заміну стану (злиття з хмарою, оновлення з хмари, скидання). */
export function onStateReplaced(fn) { replacedListeners.push(fn); }
function notify() { replacedListeners.forEach(fn => fn()); }

/** Після входу: об'єднати хмарний прогрес із локальним. */
export function mergeIn(r) {
  if (r) {
    S.chords = Object.assign({}, r.chords, S.chords);
    // теорія: тест "t1.2" = 1, вправа уроку "p1.2.3" = зірки; беремо більше
    const qz = Object.assign({}, r.quiz); Object.keys(S.quiz || {}).forEach(k => { qz[k] = Math.max(+qz[k] || 0, +S.quiz[k] || 0); }); S.quiz = qz;
    S.days = Object.assign({}, r.days, S.days);
    S.notes = Math.max(S.notes || 0, r.notes || 0);
    // вправи тренажера нот: S.nex = {"1.1.1": [найкращий рахунок, зірки]}; беремо більше
    const ex = Object.assign({}, r.nex); Object.keys(S.nex || {}).forEach(k => { const a = ex[k] || [0, 0], b = S.nex[k]; ex[k] = [Math.max(a[0], b[0]), Math.max(a[1], b[1])]; }); S.nex = ex;
    if (!S.nick && r.nick) S.nick = r.nick; // нікнейм для таблиці лідерів
    S.st = mergeStats(r.st, S.st);
    // тренажер акордів: S.cp = {"Am": {rs, rb, n, a, b, t}, "p:C-pop": {...}} — повторення й найкраще беремо більше, останню точність — новішу
    const cp = Object.assign({}, r.cp); Object.keys(S.cp || {}).forEach(k => {
      const a = cp[k], b = S.cp[k]; if (!a) { cp[k] = b; return; }
      const nw = (b.t || 0) >= (a.t || 0) ? b : a;
      cp[k] = {rs: Math.max(a.rs || 0, b.rs || 0), rb: Math.max(a.rb || 0, b.rb || 0), n: Math.max(a.n || 0, b.n || 0), b: Math.max(a.b || 0, b.b || 0), a: nw.a, t: nw.t};
    }); S.cp = cp; // статистика: по днях і нотах беремо більше
  }
  save(); notify();
}
/** Новіша версія прийшла з іншого пристрою. */
export function applyRemote(r) {
  if ((r.t || 0) > (S.t || 0)) { S = Object.assign(blank(), r); persist(); notify(); }
}
/** Кнопка «Скинути прогрес». */
export function resetState() { S = blank(); save(); notify(); }
