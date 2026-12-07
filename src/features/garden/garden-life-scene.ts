import type { GardenChapter, GardenPeriod } from '../../../shared/domain/garden';
/** Decorative life shares the existing 12 fps painter. No timers or state writes. */
export function paintGardenLife(
  c: CanvasRenderingContext2D,
  chapter: GardenChapter['id'],
  life: number,
  time: number,
  period: GardenPeriod,
) {
  const r = (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  };
  const night = period === 'night' || period === 'late';
  const flower = (x: number, y: number) => {
    r(x, y, 1, 5, '#89916d');
    r(x - 2, y - 2, 5, 2, '#b1a2b9');
    r(x - 1, y - 3, 3, 4, '#b1a2b9');
    r(x, y - 1, 1, 1, '#e0c88e');
  };
  const wing = (x: number, y: number, color: string) => {
    const width = Math.sin(time * 3) > 0 ? 3 : 1;
    r(x - width, y, width, 2, color);
    r(x + 1, y, width, 2, color);
    r(x, y, 1, 3, '#645643');
  };
  const bird = (x: number, y: number, owl = false) => {
    r(x - 3, y - 5, 7, 6, owl ? '#aa9677' : '#c0b9a6');
    r(x - 2, y - 7, 5, 3, owl ? '#aa9677' : '#c0b9a6');
    r(x + 1, y - 6, 1, 1, '#302d28');
    r(x + 3, y - 4, 2, 1, '#b9935d');
    r(x - 2, y + 1, 1, 2, '#816a4b');
    r(x + 2, y + 1, 1, 2, '#816a4b');
  };
  if (life < 1) return;
  if (chapter === 'garden') {
    if (!night)
      for (let i = 0; i < 2; i++)
        wing(
          225 + i * 24 + Math.sin(time * 0.6 + i) * 7,
          130 + Math.cos(time * 0.7 + i) * 5,
          '#d8c78d',
        );
    if (life >= 2) {
      const cycle = time % 36;
      const x =
        cycle < 10 ? 75 + cycle * 2 : cycle < 18 ? 95 : cycle < 28 ? 95 - (cycle - 18) * 2 : 75;
      const walk = cycle < 10 || (cycle >= 18 && cycle < 28);
      const foot = walk ? Math.floor(time * 4) % 2 : 0;
      c.fillStyle = 'rgba(28,26,21,.18)';
      c.fillRect(Math.round(x) - 1, 174, 13, 2);
      r(x, 168, 11, 5, '#b1a48a');
      r(x + 8, 164, 5, 6, '#b1a48a');
      r(x + 8, 162, 2, 3, '#b1a48a');
      r(x + 12, 163, 1, 2, '#b1a48a');
      r(x + 11, 166, 1, 1, '#312e26');
      r(x + 1 + foot, 173, 2, 2, '#b1a48a');
      r(x + 8 - foot, 173, 2, 2, '#b1a48a');
      r(x - 3, 166 + Math.round(Math.sin(time)), 4, 2, '#b1a48a');
    }
    if (life >= 3) for (let i = 0; i < 7; i++) flower(265 + i * 6, 164 + (i % 2) * 3);
  } else if (chapter === 'courtyard') {
    bird(200, 166);
    if (life >= 2) {
      r(294, 164, 22, 4, '#9d9479');
      r(296, 163, 18, 2, '#92ada7');
      bird(303, 160);
    }
    if (life >= 3)
      for (let i = 0; i < 8; i++) {
        r(326, 102 + i * 5, 1, 5, '#78865a');
        r(323 + (i % 2) * 3, 102 + i * 5, 4, 2, '#9ba67a');
      }
  } else if (chapter === 'library') {
    bird(284, 77, true);
    if (life >= 2)
      for (let i = 0; i < 3; i++) {
        r(93 + i * 8, 121, 5, 6, '#a57d5b');
        r(95 + i * 8, 115, 1, 7, '#8b9b67');
        r(93 + i * 8, 116, 5, 2, '#a4b77c');
      }
    if (life >= 3) {
      r(185, 133, 3, 7, '#b8a175');
      r(182, 130, 9, 4, night ? '#e5ce92' : '#c2b48d');
    }
  } else {
    for (let i = 0; i < 2; i++)
      wing(
        218 + i * 16 + Math.sin(time * 0.4 + i) * 5,
        113 + Math.cos(time * 0.6 + i) * 4,
        night ? '#d7cfb2' : '#b9b39b',
      );
    if (life >= 2) for (let i = 0; i < 5; i++) flower(306 + i * 5, 162 + (i % 2) * 2);
    if (life >= 3) {
      r(320, 104, 15, 4, '#8f7656');
      r(323, 101, 9, 4, '#a68c65');
      bird(327, 99, true);
    }
  }
}
