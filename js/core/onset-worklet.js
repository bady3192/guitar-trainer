// AudioWorklet: шукає різкі удари (оплески, удари по струнах) у сигналі мікрофона.
// Працює в аудіопотоці, тому час удару точний до семпла й у тому ж годиннику,
// що й AudioContext.currentTime, за яким звучать клацання.
// Повідомлення назовні:
//   {type:"onset", t, peak} — удар: t у секундах AudioContext, peak — пік 0…1
//   {type:"level", peak}    — найгучніший пік за ~50 мс (для індикатора й калібрування)
// Вхідні повідомлення: {thr} — поріг удару, {gap} — мінімальна пауза між ударами, с.
class OnsetProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.thr = 0.1;     // поріг піку
    this.gap = 0.09;    // після удару ігноруємо стільки секунд (відлуння, дзвін струн)
    this.env = 0;       // повільна обвідна: «фон» перед ударом
    this.last = -1;     // час останнього удару
    this.lvl = 0; this.lvlN = 0;
    this.pend = null;   // удар, для якого ще добираємо пік (перші 10 мс)
    this.port.onmessage = e => {
      if (e.data.thr !== undefined) this.thr = e.data.thr;
      if (e.data.gap !== undefined) this.gap = e.data.gap;
    };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const decay = Math.exp(-1 / (0.05 * sampleRate)); // обвідна спадає за ~50 мс
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > this.lvl) this.lvl = a;
      const t = currentTime + i / sampleRate;
      // Удар: сигнал перетнув поріг і різко виріс відносно фону.
      if (this.pend) {
        if (a > this.pend.peak) this.pend.peak = a;
        if (t >= this.pend.t + 0.01) { this.port.postMessage({type: "onset", t: this.pend.t, peak: this.pend.peak}); this.pend = null; }
      }
      if (a > this.thr && a > this.env * 2 && t - this.last > this.gap) {
        this.last = t; this.pend = {t, peak: a};
      }
      this.env = a > this.env ? a : this.env * decay;
    }
    this.lvlN += ch.length;
    if (this.lvlN >= sampleRate * 0.05) { this.port.postMessage({type: "level", peak: this.lvl}); this.lvl = 0; this.lvlN = 0; }
    return true;
  }
}
registerProcessor("onset-processor", OnsetProcessor);
