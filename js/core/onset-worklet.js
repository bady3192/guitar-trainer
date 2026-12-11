// AudioWorklet: шукає удари (оплески, удари по струнах, чіпання медіатором) у сигналі мікрофона.
// Працює в аудіопотоці, тож час удару — у тому ж годиннику, що й AudioContext.currentTime,
// за яким звучать клацання.
//
// Як шукаємо удар — «спектральний потік»: щокілька мілісекунд (крок 256 семплів) рахуємо спектр
// (FFT 1024) і дивимося, наскільки в кожній смузі частот звук ГОЛОСНІШИЙ, ніж 2 кроки тому (у децибелах).
// Новий удар по струні додає енергії одразу в багатьох смугах (короткий «клац» медіатора/пальця
// і нові обертони), навіть коли інші струни ще дзвенять; а рівний дзвін, що згасає, нічого не додає.
// Оплеск — широкосмуговий удар, тож теж видно добре.
//   * Смуги 80 Гц … 8 кГц: нижче — гул і поштовхи по столу.
//   * Частоти клацання метронома (1000/1500 Гц і обертони) не рахуємо: так саме клацання з
//     динаміка майже не дає потоку, а час біля його відлуння ще й прикриває маска (setMask/noteClick).
//   * Поріг: потік ≥ thr і вищий за фон потоку (середнє за ~0.1 с) на thr; рівень кадру — вище за шум (gate).
//   * Удар — вершина потоку (кадр, після якого потік спадає). Після удару gap с нічого не приймаємо,
//     а до 0.2 с — лише удари, сильніші за половину попереднього (відгук того ж удару — не новий).
//
// Повідомлення назовні:
//   {type:"onset", t, peak, flux} — удар: t у секундах AudioContext, peak — пік сигналу 0…1, flux — сила удару
//   {type:"level", peak, flux}    — найгучніший пік і найбільший потік за ~50 мс (індикатор і калібрування)
// Вхідні: {thr} — поріг потоку, {gate} — поріг рівня (пік), {gap} — мінімальна пауза між ударами, с,
//   {mask:{loop, bleed}} — клацання з динаміка доходить у мікрофон через loop с і дає потік bleed,
//   {click: t}           — о t пролунає клацання: на час його відлуння поріг потоку піднімаємо вище за bleed.
const N = 1024, HOP = 256, LAG = 2, F_LO = 80, F_HI = 8000;
// Смуги частот, які не рахуємо, Гц: клацання метронома (1000 і 1500 Гц, див. click() у modules/rhythm.js)
// і його обертони. Коротке клацання «розмазане» по частоті, тож смуги широкі.
// Лишаються 80–600 Гц (основні тони й нижні обертони струн) і верх (удар медіатора, оплеск).
// Біля відлуння клацання удар має бути сильнішим за саме клацання в стільки разів.
const MASK_K = 1.15;
const CLICK_F = [[600, 2300], [2800, 3200], [4300, 4700]];

class OnsetProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.thr = 2.5;     // поріг потоку (середній приріст, дБ на смугу)
    this.gate = 0.003;  // поріг піку кадру: тихіше — це шум
    this.gap = 0.07;    // після удару ігноруємо стільки секунд
    this.loop = 0; this.bleed = 0; this.clicks = [];
    this.buf = new Float32Array(N); this.pos = 0; this.fill = 0;
    this.win = new Float32Array(N);
    // Вікно Блекмана — Гарріса: сильне клацання (чиста синусоїда) майже не «розтікається» по сусідніх частотах.
    for (let i = 0; i < N; i++) { const a = 2 * Math.PI * i / N; this.win[i] = 0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a); }
    // Фільтр верхніх частот 70 Гц (Butterworth, двічі = 4-й порядок): прибирає постійну складову,
    // «помпування» автопідсилення телефона після гучного удару, гул і поштовхи. Без нього вони через
    // вікно FFT «протікають» у нижні смуги й дають хибні удари.
    const w = 2 * Math.PI * 70 / sampleRate, cw = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al;
    this.hb = [(1 + cw) / 2 / a0, -(1 + cw) / a0, (1 + cw) / 2 / a0]; this.ha = [-2 * cw / a0, (1 - al) / a0];
    this.z = new Float64Array(8);
    this.re = new Float32Array(N); this.im = new Float32Array(N);
    // Таблиця для FFT
    this.rev = new Uint16Array(N);
    for (let i = 0, j = 0; i < N; i++) { this.rev[i] = j; let b = N >> 1; while (j & b) { j ^= b; b >>= 1; } j |= b; }
    this.cos = new Float32Array(N / 2); this.sin = new Float32Array(N / 2);
    for (let i = 0; i < N / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / N); this.sin[i] = -Math.sin(2 * Math.PI * i / N); }
    // Смуги по третині октави від F_LO до F_HI (бін k → частота k·sr/N), без околу частот клацання
    // (CLICK_F і їхні обертони). У смузі сумуємо потужність бінів: так шум «тремтить» значно менше.
    const df = sampleRate / N, band = new Int8Array(N / 2).fill(-1);
    let nb = 0, edge = F_LO * Math.pow(2, 1 / 3), cnt = 0;
    for (let k = Math.ceil(F_LO / df); k * df <= Math.min(F_HI, sampleRate / 2 - df); k++) {
      const f = k * df;
      if (CLICK_F.some(c => f >= c[0] && f <= c[1])) continue;
      if (f > edge && cnt >= 3) { nb++; cnt = 0; while (edge < f) edge *= Math.pow(2, 1 / 3); } // у смузі щонайменше 3 біни
      band[k] = nb; cnt++;
    }
    if (cnt) nb++;
    this.band = band; this.nb = nb; this.pw = new Float32Array(nb);
    this.nf = new Float32Array(nb).fill(1e-6);   // рівень шуму в кожній смузі (повільно доганяє мінімум)
    this.hist = []; for (let i = 0; i <= LAG; i++) this.hist.push(new Float32Array(nb).fill(-100));
    this.fl = [0, 0, 0];  // потік трьох останніх кадрів (щоб знайти вершину)
    this.pk = [0, 0, 0, 0, 0, 0];  // пік сигналу шести останніх кроків (вершина потоку буває на 1–2 кроки пізніше за пік)
    this.bg = 0;          // фон потоку
    this.last = -1; this.lastFlux = 0;
    this.lvl = 0; this.lvlF = 0; this.lvlN = 0; this.hopPeak = 0;
    this.port.onmessage = e => {
      const d = e.data;
      if (d.thr !== undefined) this.thr = d.thr;
      if (d.gate !== undefined) this.gate = d.gate;
      if (d.gap !== undefined) this.gap = d.gap;
      if (d.mask) { this.loop = d.mask.loop; this.bleed = d.mask.bleed; }
      if (d.click !== undefined && this.bleed > 0) this.clicks.push(d.click);
    };
  }
  // Поріг відлуння клацання в момент t (0 — клацання поруч немає): повний від 15 мс до і до 40 мс
  // після приходу (кадр FFT довгий, а затримка звуку на телефоні трохи «гуляє»), далі спадає.
  maskAt(t) {
    let m = 0;
    for (const c of this.clicks) {
      const dt = t - (c + this.loop);
      if (dt < -0.015 || dt > 0.12) continue;
      m = Math.max(m, this.bleed * MASK_K * (dt < 0.04 ? 1 : Math.exp(-(dt - 0.04) / 0.015)));
    }
    return m;
  }
  fft() {
    const re = this.re, im = this.im, rev = this.rev;
    for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
    for (let s = 2; s <= N; s <<= 1) {
      const h = s >> 1, st = N / s;
      for (let i = 0; i < N; i += s) for (let j = 0; j < h; j++) {
        const c = this.cos[j * st], sn = this.sin[j * st], a = i + j, b = a + h;
        const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  // Кадр готовий: t — час його останнього семпла.
  frame(t) {
    const re = this.re, im = this.im, buf = this.buf;
    for (let i = 0; i < N; i++) { re[i] = buf[(this.pos + i) % N] * this.win[i]; im[i] = 0; }
    this.fft();
    const cur = this.hist.shift(), prev = this.hist[0], pw = this.pw, nf = this.nf, band = this.band;
    pw.fill(0);
    for (let k = 0; k < N / 2; k++) if (band[k] >= 0) pw[band[k]] += re[k] * re[k] + im[k] * im[k];
    let sum = 0;
    for (let i = 0; i < this.nb; i++) {
      // Шум смуги: швидко сходить донизу, повільно (за секунди) піднімається — тримається біля нижньої
      // частини розкиду шуму. Додаємо 4× шум до потужності: коливання шуму майже не дають потоку,
      // а звук, гучніший за шум, — дає.
      nf[i] += (pw[i] - nf[i]) * (pw[i] < nf[i] ? 0.1 : 0.003);
      const db = 10 * Math.log10(pw[i] + 4 * nf[i] + 1e-9);
      cur[i] = db;
      const d = db - prev[i];
      if (d > 0) sum += d;
    }
    this.hist.push(cur);
    const flux = sum / this.nb;
    this.fl.shift(); this.fl.push(flux); this.pk.shift(); this.pk.push(this.hopPeak); this.hopPeak = 0;
    if (flux > this.lvlF) this.lvlF = flux;
    // Вершина потоку — у кадрі fl[1]: він більший за сусідів. Його нова частина (останній крок)
    // закінчилася HOP семплів тому; удар — посередині цього кроку.
    const f = this.fl[1], tt = t - HOP / sampleRate - HOP / 2 / sampleRate;
    if (f > this.fl[0] && f >= this.fl[2]) {
      const m = this.clicks.length ? this.maskAt(tt) : 0, peak = Math.max.apply(null, this.pk);
      if (f > this.thr && f > this.bg + this.thr && f > m && peak > this.gate && tt - this.last > this.gap &&
          !(tt - this.last < 0.2 && f < this.lastFlux * 0.5)) {
        this.last = tt; this.lastFlux = f;
        this.port.postMessage({type: "onset", t: tt, peak, flux: f});
      }
    }
    this.bg += (flux - this.bg) * 0.05; // фон потоку: ~0.1 с
  }
  hp(x) {
    const b = this.hb, a = this.ha, z = this.z;
    for (let s = 0; s < 8; s += 4) {
      const y = b[0] * x + b[1] * z[s] + b[2] * z[s + 1] - a[0] * z[s + 2] - a[1] * z[s + 3];
      z[s + 1] = z[s]; z[s] = x; z[s + 3] = z[s + 2]; z[s + 2] = y; x = y;
    }
    return x;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    while (this.clicks.length && this.clicks[0] + this.loop + 0.12 < currentTime) this.clicks.shift();
    for (let i = 0; i < ch.length; i++) {
      const x = this.hp(ch[i]), a = x < 0 ? -x : x;
      this.buf[this.pos] = x; this.pos = (this.pos + 1) % N;
      if (a > this.hopPeak) this.hopPeak = a;
      if (a > this.lvl) this.lvl = a;
      if (++this.fill >= HOP) { this.fill = 0; this.frame(currentTime + i / sampleRate); }
    }
    this.lvlN += ch.length;
    if (this.lvlN >= sampleRate * 0.05) { this.port.postMessage({type: "level", peak: this.lvl, flux: this.lvlF}); this.lvl = 0; this.lvlF = 0; this.lvlN = 0; }
    return true;
  }
}
registerProcessor("onset-processor", OnsetProcessor);
