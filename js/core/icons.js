// Піктограми нижньої панелі вкладок (за id модуля). Лінійні SVG 24×24, колір — currentColor,
// тож активна вкладка підсвічується тим самим кольором, що й раніше текст.
const S = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
export const ICONS = {
  // камертон
  tuner: S + '<path d="M9 2v8a3 3 0 0 0 6 0V2"/><path d="M12 13v9"/><path d="M9 22h6"/></svg>',
  // метроном: корпус-трапеція і маятник
  metro: S + '<path d="M8.5 3h7L20 21H4z"/><path d="M12 17l5-10"/><path d="M6 17h12"/></svg>',
  // акорд: шматок грифа з точками
  chords: S + '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M4 8h16M4 13h16M9.3 3v18M14.7 3v18"/><circle cx="9.3" cy="10.5" r="1.4" fill="currentColor"/><circle cx="14.7" cy="15.5" r="1.4" fill="currentColor"/></svg>',
  // тренажер: нота
  notes: S + '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  // теорія: розгорнута книжка
  theory: S + '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/></svg>',
  // прогрес: стовпчики
  prog: S + '<path d="M4 20V11M10 20V5M16 20v-6M22 20H2"/></svg>',
  // коло: 12 точок і трикутник
  circle: S + '<circle cx="12" cy="12" r="9"/><path d="M12 3l6.4 11.5H5.6z"/><circle cx="12" cy="3" r="1.3" fill="currentColor"/><circle cx="18.4" cy="14.5" r="1.3" fill="currentColor"/><circle cx="5.6" cy="14.5" r="1.3" fill="currentColor"/></svg>',
  // аналізатор: звукова хвиля
  analyzer: S + '<path d="M2 12h2M6 8v8M10 4v16M14 7v10M18 10v4M22 12h-2"/></svg>',
};
