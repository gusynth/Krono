import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { GardenChapter } from '../../../shared/domain/garden';
import { paintGarden } from './scene';
import type { GardenWeather } from './garden-motion';
const contrastQuery = () => matchMedia('(forced-colors: active)');
function observeContrast(listener: () => void) {
  const query = contrastQuery();
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

const BAYER_8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
] as const;

function applyBayerPalettePass(context: CanvasRenderingContext2D, width: number, height: number) {
  const img = context.getImageData(0, 0, width, height);
  const d = img.data;
  for (let y = 0; y < height; y += 2) {
    const by = (y >> 1) & 7;
    for (let x = 0; x < width; x += 2) {
      const idx = (y * width + x) * 4;
      const r = d[idx] ?? 0;
      const g = d[idx + 1] ?? 0;
      const b = d[idx + 2] ?? 0;
      const a = d[idx + 3] ?? 255;

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const bayer = ((BAYER_8[by]![(x >> 1) & 7] ?? 0) / 64 - 0.5) * 0.36;
      const v = lum + bayer;

      let outR = 0;
      let outG = 0;
      let outB = 0;
      if (g > r + 12 && g > b + 8) {
        if (v > 0.72) {
          outR = 187;
          outG = 247;
          outB = 208;
        } else if (v > 0.44) {
          outR = 74;
          outG = 222;
          outB = 128;
        } else if (v > 0.24) {
          outR = 20;
          outG = 83;
          outB = 45;
        }
      } else if (r > g + 20 && r > b + 18) {
        if (v > 0.78) {
          outR = 255;
          outG = 255;
          outB = 255;
        } else if (v > 0.34) {
          outR = 255;
          outG = 46;
          outB = 46;
        } else if (v > 0.18) {
          outR = 127;
          outG = 29;
          outB = 29;
        }
      } else {
        if (v > 0.62) {
          outR = 255;
          outG = 255;
          outB = 255;
        } else if (v > 0.36) {
          outR = 160;
          outG = 160;
          outB = 160;
        }
      }

      for (let dy = 0; dy < 2 && y + dy < height; dy++) {
        for (let dx = 0; dx < 2 && x + dx < width; dx++) {
          const p = ((y + dy) * width + (x + dx)) * 4;
          d[p] = outR;
          d[p + 1] = outG;
          d[p + 2] = outB;
          d[p + 3] = a;
        }
      }
    }
  }
  context.putImageData(img, 0, 0);
}

export function GardenCanvas({
  chapter,
  stage,
  working,
  animate,
  detail = 0,
  life = 0,
  study = 0,
  weather = 'clear',
}: {
  chapter: GardenChapter['id'];
  stage: number;
  working: boolean;
  animate: boolean;
  detail?: number;
  life?: number;
  study?: number;
  weather?: GardenWeather;
}) {
  const previous = useRef<HTMLCanvasElement>(null);
  const visual = useRef<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null),
    elapsed = useRef({ sky: 0, work: 0 });
  const contrast = useSyncExternalStore(
    observeContrast,
    () => contrastQuery().matches,
    () => true,
  );
  useEffect(() => {
    const element = canvas.current!,
      context = element.getContext('2d');
    if (!context) return;
    let frame: number | null = null,
      last = performance.now(),
      painted = 0;
    const draw = () => {
      paintGarden(context, {
        chapter,
        stage,
        working,
        workTime: elapsed.current.work,
        skyTime: elapsed.current.sky,
        date: new Date(),
        detail,
        life,
        study,
        weather,
      });
      if (!contrast) {
        applyBayerPalettePass(context, element.width, element.height);
      }
    };
    const key = `${chapter}:${stage}:${detail}:${life}:${study}:${weather}`;
    const changed = visual.current !== key;
    const overlay = previous.current!;
    if (changed && visual.current && animate && !contrast) {
      overlay.getContext('2d')?.drawImage(element, 0, 0);
      overlay.style.opacity = '1';
    }
    draw();
    const entrance =
      changed && animate && !contrast
        ? visual.current
          ? overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: 360,
              easing: 'ease-out',
              fill: 'forwards',
            })
          : element.animate([{ opacity: 0.4 }, { opacity: 1 }], {
              duration: 240,
              easing: 'ease-out',
            })
        : null;
    visual.current = key;
    const tick = (now: number) => {
      if (document.hidden || document.documentElement.dataset.windowVisible === 'false') return;
      if (now - painted >= 1000 / 12) {
        const delta = Math.min(0.2, (now - last) / 1000);
        last = now;
        painted = now;
        elapsed.current.sky += delta;
        if (working) elapsed.current.work += delta;
        draw();
      }
      frame = requestAnimationFrame(tick);
    };
    if (animate && !contrast) frame = requestAnimationFrame(tick);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      entrance?.cancel();
      overlay.style.opacity = '0';
    };
  }, [chapter, stage, detail, life, study, weather, working, animate, contrast]);
  return (
    <div className="garden-scene">
      <canvas
        ref={canvas}
        width={384}
        height={202}
        className="garden-canvas"
        role="img"
        aria-label={`Jardim em pixel art: ${chapter === 'garden' ? 'canteiros e árvores' : chapter === 'courtyard' ? 'pátio e fonte' : chapter === 'library' ? 'biblioteca e pergaminhos' : 'observatório e instrumentos celestes'}. ${working ? 'O personagem cuida do lugar durante o foco.' : 'O personagem está descansando.'}`}
      />
      <canvas
        ref={previous}
        className="garden-transition"
        width={384}
        height={202}
        aria-hidden="true"
      />
    </div>
  );
}
