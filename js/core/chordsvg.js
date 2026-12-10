// Схема акорда в SVG. Спільна для «Акордів» і «Теорії».
// f — лади для струн 6..1 (-1 — не грати, 0 — відкрита); fing — номери пальців (необов'язково).
// Якщо акорд виходить за 4-й лад, схема починається з його найнижчого ладу (номер ліворуч).
export function chordSvg(f0, fing) {
  const pos = f0.filter(v => v > 0), lo = pos.length ? Math.min(...pos) : 1, off = Math.max(...f0) > 4 ? lo - 1 : 0;
  const f = f0.map(v => v > 0 ? v - off : v);
  let s = '<svg viewBox="0 0 120 130" role="img" aria-label="Схема акорда">', i;
  s += off ? '<line x1="15" y1="28" x2="105" y2="28" stroke="currentColor" opacity=".7"/><text x="8" y="44" font-size="12" text-anchor="middle" fill="currentColor">' + lo + '</text>'
           : '<rect x="15" y="26" width="90" height="4" fill="currentColor"/>';
  for (i = 0; i < 6; i++) s += '<line x1="' + (15 + i * 18) + '" y1="28" x2="' + (15 + i * 18) + '" y2="124" stroke="currentColor" stroke-width="1.5" opacity=".7"/>';
  for (i = 1; i <= 4; i++) s += '<line x1="15" y1="' + (28 + i * 24) + '" x2="105" y2="' + (28 + i * 24) + '" stroke="currentColor" opacity=".5"/>';
  // баре: 1-й палець на одному ладу на кількох струнах — малюємо однією смугою
  const bi = fing ? f.map((v, i) => i).filter(i => fing[i] === 1 && f[i] > 0) : [], bf = bi.length > 1 ? f[bi[0]] : 0;
  const inBar = i => bf && f[i] === bf && fing[i] === 1;
  if (bf) {
    const x1 = 15 + bi[0] * 18, x2 = 15 + bi[bi.length - 1] * 18, y = 28 + (bf - 0.5) * 24;
    s += '<rect x="' + (x1 - 8) + '" y="' + (y - 8) + '" width="' + (x2 - x1 + 16) + '" height="16" rx="8" fill="var(--acc)"/>';
    s += '<text x="' + ((x1 + x2) / 2) + '" y="' + (y + 4) + '" font-size="11" font-weight="700" text-anchor="middle" fill="var(--accfg)">1</text>';
  }
  f.forEach((v, i) => {
    if (inBar(i)) return;
    const x = 15 + i * 18, y = 28 + (v - 0.5) * 24;
    if (v === -1) s += '<text x="' + x + '" y="18" font-size="14" text-anchor="middle" fill="currentColor">×</text>';
    else if (v === 0) s += '<circle cx="' + x + '" cy="14" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/>';
    else {
      s += '<circle cx="' + x + '" cy="' + y + '" r="8" fill="var(--acc)"/>';
      if (fing && fing[i]) s += '<text x="' + x + '" y="' + (y + 4) + '" font-size="11" font-weight="700" text-anchor="middle" fill="var(--accfg)">' + fing[i] + '</text>';
    }
  });
  return s + '</svg>';
}
