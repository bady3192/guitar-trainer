// Схема акорда в SVG. Спільна для «Акордів» і «Теорії».
// f — лади для струн 6..1 (-1 — не грати, 0 — відкрита); fing — номери пальців (необов'язково).
export function chordSvg(f, fing) {
  let s = '<svg viewBox="0 0 120 130" role="img" aria-label="Схема акорда">', i;
  s += '<rect x="15" y="26" width="90" height="4" fill="currentColor"/>';
  for (i = 0; i < 6; i++) s += '<line x1="' + (15 + i * 18) + '" y1="28" x2="' + (15 + i * 18) + '" y2="124" stroke="currentColor" stroke-width="1.5" opacity=".7"/>';
  for (i = 1; i <= 4; i++) s += '<line x1="15" y1="' + (28 + i * 24) + '" x2="105" y2="' + (28 + i * 24) + '" stroke="currentColor" opacity=".5"/>';
  f.forEach((v, i) => {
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
