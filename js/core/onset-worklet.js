// AudioWorklet: шукає різкі удари (оплески, удари по струнах) у сигналі мікрофона.
// Працює в аудіопотоці, тому час удару точний до семпла й у тому ж годиннику,
// що й AudioContext.currentTime, за яким звучать клацання.
// Повідомлення назовні:
//   {type:"onset", t, peak} — удар: t у секундах AudioContext, peak — пік 0…1
//   {type:"level", peak}    — найгучніший пік за ~50 мс (для індикатора й калібрування)
// Усі рівні — після фільтра верхніх частот (2 кГц), тож індикатор показує те саме, що бачить детектор.
// Вхідні повідомлення: {thr} — поріг удару, {gap} — мінімальна пауза між ударами, с,
//   {mask:{loop, bleed}} — клацання з динаміка доходить у мікрофон через loop с з піком bleed,
//   {click: t}           — о t пролунає клацання: на час його відлуння поріг піднімаємо
//                          вище за bleed, тож саме клацання не рахується, а оплеск поверх нього — так.
class OnsetProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.thr = 0.1;     // поріг піку
    this.gap = 0.09;    // після удару ігноруємо стільки секунд (відлуння, дзвін струн)
    this.env = 0;       // фон: середня амплітуда за ~50 мс. Удар — коли сигнал раптом у 4 рази гучніший.
                        // (Раніше фон миттєво наздоганяв сигнал, і плавний фронт справжнього оплеску
                        // з телефонного мікрофона не проходив перевірку «удвічі більше за попередній семпл».)
    this.last = -1;     // час останнього удару
    this.lvl = 0; this.lvlN = 0;
    this.pend = null;   // удар, для якого ще добираємо пік (перші 10 мс)
    this.loop = 0; this.bleed = 0; this.clicks = [];
    this.lastPeak = 0;  // пік останнього удару: тихіший «відгук» одразу після нього (до 0.2 с) — не новий удар
    // Фільтр верхніх частот (Butterworth 2-го порядку, 2 кГц): оплеск — це в основному
    // високі частоти, а гул, удари по столу, кроки й голос — низькі; їх відкидаємо.
    const w = 2 * Math.PI * 2000 / sampleRate, cw = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al;
    this.hb = [(1 + cw) / 2 / a0, -(1 + cw) / a0, (1 + cw) / 2 / a0]; this.ha = [-2 * cw / a0, (1 - al) / a0];
    this.hx1 = 0; this.hx2 = 0; this.hy1 = 0; this.hy2 = 0;
    this.port.onmessage = e => {
      const d = e.data;
      if (d.thr !== undefined) this.thr = d.thr;
      if (d.gap !== undefined) this.gap = d.gap;
      if (d.mask) { this.loop = d.mask.loop; this.bleed = d.mask.bleed; }
      if (d.click !== undefined && this.bleed > 0) this.clicks.push(d.click);
    };
  }
  // Поріг відлуння клацання в момент t (0 — клацання поруч немає).
  // Повний від 15 мс до і до 25 мс після приходу клацання (затримка звуку на телефоні трохи «гуляє»),
  // далі спадає (τ = 15 мс).
  maskAt(t) {
    let m = 0;
    for (const c of this.clicks) {
      const dt = t - (c + this.loop);
      if (dt < -0.015 || dt > 0.12) continue;
      m = Math.max(m, this.bleed * 1.5 * (dt < 0.025 ? 1 : Math.exp(-(dt - 0.025) / 0.015)));
    }
    return m;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const k = 1 - Math.exp(-1 / (0.05 * sampleRate)); // фон: середня амплітуда за ~50 мс
    while (this.clicks.length && this.clicks[0] + this.loop + 0.12 < currentTime) this.clicks.shift();
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i], y = this.hb[0] * x + this.hb[1] * this.hx1 + this.hb[2] * this.hx2 - this.ha[0] * this.hy1 - this.ha[1] * this.hy2;
      this.hx2 = this.hx1; this.hx1 = x; this.hy2 = this.hy1; this.hy1 = y;
      const a = Math.abs(y);
      if (a > this.lvl) this.lvl = a;
      const t = currentTime + i / sampleRate;
      // Удар: сигнал перетнув поріг і різко виріс відносно фону.
      if (this.pend) {
        if (a > this.pend.peak) this.pend.peak = a;
        if (t >= this.pend.t + 0.01) { this.lastPeak = this.pend.peak; this.port.postMessage({type: "onset", t: this.pend.t, peak: this.pend.peak}); this.pend = null; }
      }
      // Поблизу клацання замість порівняння з фоном (фон там — саме клацання) діє поріг відлуння.
      const m = this.clicks.length ? this.maskAt(t) : 0;
      if (a > this.thr && (m ? a > m : a > this.env * 4) && t - this.last > this.gap && !(t - this.last < 0.2 && a < this.lastPeak * 0.3)) {
        this.last = t; this.pend = {t, peak: a};
      }
      this.env += (a - this.env) * k;
    }
    this.lvlN += ch.length;
    if (this.lvlN >= sampleRate * 0.05) { this.port.postMessage({type: "level", peak: this.lvl}); this.lvl = 0; this.lvlN = 0; }
    return true;
  }
}
registerProcessor("onset-processor", OnsetProcessor);
