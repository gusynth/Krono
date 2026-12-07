import { useEffect, useRef } from 'react';

// Glifos 7x9 com esporas góticas/Black-Metal afiadas e leitura imediata
const LETTER_GLYPHS: Record<string, readonly string[]> = {
  K: ['111..11', '.11.11.', '.1111..', '.111...', '1111...', '.11.11.', '.11..11', '.11..11', '111..11'],
  R: ['111111.', '.11..11', '.11..11', '.11111.', '.1111..', '.11.11.', '.11..11', '.11..11', '111..11'],
  O: ['..111..', '.11.11.', '11...11', '11...11', '11...11', '11...11', '11...11', '.11.11.', '..111..'],
  N: ['111..11', '.111.11', '.111111', '.11.111', '.11..11', '.11..11', '.11..11', '.11..11', '111..11'],
};

const WORD = ['K', 'R', 'O', 'N', 'O'] as const;
const COLS = 43; // 5 * 7 + 4 * 2 gap
const ROWS = 9;
const PAD_X = 1;
const PAD_Y = 2;
const GRID_W = COLS + PAD_X * 2; // 45 colunas -> cabe inteiro na barra lateral
const GRID_H = ROWS + PAD_Y * 2; // 13 linhas

const EFFECTS = [
  'synthgrid',
  'decrypt',
  'scattered',
  'vhstape',
  'laseretch',
  'slice',
  'rain',
] as const;
type EffectName = (typeof EFFECTS)[number];

interface PixelPoint {
  x: number;
  y: number;
  letterIndex: number;
  row: number;
  scatterDx: number;
  scatterDy: number;
  rainOffset: number;
  threshold: number;
}

const BITMAP_POINTS: PixelPoint[] = (() => {
  const points: PixelPoint[] = [];
  let cursorX = PAD_X;
  WORD.forEach((char, letterIndex) => {
    const rows = LETTER_GLYPHS[char]!;
    for (let r = 0; r < ROWS; r++) {
      const line = rows[r]!;
      for (let c = 0; c < 7; c++) {
        if (line[c] === '1') {
          const x = cursorX + c;
          const y = PAD_Y + r;
          const seed = Math.sin((x + 1) * 12.9898 + (y + 1) * 78.233) * 43758.5453;
          const rand = seed - Math.floor(seed);
          const angle = rand * Math.PI * 2;
          const radius = 1.6 + ((rand * 5) % 2.8);
          points.push({
            x,
            y,
            letterIndex,
            row: r,
            scatterDx: Math.cos(angle) * radius,
            scatterDy: Math.sin(angle) * radius,
            rainOffset: -2 - Math.floor((rand * 9) % 5),
            threshold: ((x - PAD_X) / COLS) * 0.58 + rand * 0.42,
          });
        }
      }
    }
    cursorX += 9;
  });
  return points;
})();

// Sombreamento Osso -> Cinza Escuro estilo gravura zine / Black Metal
const REST_SHADES = ['#F5F5F5', '#EBEBEB', '#DEDEDE', '#C8C8C8', '#ADADAD', '#929292', '#787878', '#626262', '#525252'];
const NOCTURNE_PALETTE = ['#14532D', '#34D374', '#DC2626', '#F5F5F5'] as const;

export function PixelWordmark({
  pixelSize = 3,
  reduced = false,
  className = '',
  onTrigger,
}: {
  pixelSize?: number;
  reduced?: boolean;
  className?: string;
  onTrigger?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const effectIndexRef = useRef(-1);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const activeAnimRef = useRef<{
    effect: EffectName;
    start: number;
    duration: number;
    settleMs: number;
  } | null>(null);
  const rafRef = useRef<number | null>(null);
  const drawFrameRef = useRef<(now: number) => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = GRID_W * pixelSize;
    const height = GRID_H * pixelSize;

    const paintCell = (gx: number, gy: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(gx) * pixelSize, Math.round(gy) * pixelSize, pixelSize, pixelSize);
    };

    const drawResting = (hoverSpot: { x: number; y: number } | null, mixGreen = 0) => {
      for (const pt of BITMAP_POINTS) {
        let color = REST_SHADES[pt.row] ?? '#F5F5F5';
        if (hoverSpot) {
          const dist = Math.hypot(pt.x - hoverSpot.x, pt.y - hoverSpot.y);
          if (dist < 4.2) {
            color = dist < 2.0 ? '#FFFFFF' : '#34D374';
          }
        } else if (mixGreen > 0.05 && pt.threshold < mixGreen) {
          color = '#34D374';
        }
        paintCell(pt.x, pt.y, color);
      }
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      const anim = activeAnimRef.current;

      if (!anim || reduced || document.hidden) {
        activeAnimRef.current = null;
        drawResting(pointerRef.current);
        rafRef.current = null;
        return;
      }

      const elapsed = now - anim.start;
      const total = anim.duration + anim.settleMs;
      if (elapsed >= total) {
        activeAnimRef.current = null;
        drawResting(pointerRef.current);
        rafRef.current = null;
        return;
      }

      if (elapsed >= anim.duration) {
        const settleT = (elapsed - anim.duration) / anim.settleMs;
        drawResting(pointerRef.current, Math.max(0, 1 - settleT));
        rafRef.current = requestAnimationFrame(draw);
        return;
      }

      const t = elapsed / anim.duration;
      const easeOut = 1 - Math.pow(1 - t, 3);

      switch (anim.effect) {
        case 'synthgrid': {
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
          ctx.lineWidth = 1;
          for (let col = PAD_X; col <= PAD_X + COLS; col += 9) {
            const px = col * pixelSize - 1;
            ctx.beginPath();
            ctx.moveTo(px, PAD_Y * pixelSize - 2);
            ctx.lineTo(px, (PAD_Y + ROWS) * pixelSize + 2);
            ctx.stroke();
          }
          ctx.strokeRect(
            PAD_X * pixelSize - 1,
            PAD_Y * pixelSize - 2,
            COLS * pixelSize + 2,
            ROWS * pixelSize + 4,
          );
          for (const pt of BITMAP_POINTS) {
            if (t > pt.threshold) {
              paintCell(pt.x, pt.y, t - pt.threshold < 0.14 ? '#34D374' : REST_SHADES[pt.row]!);
            } else if (((Math.floor(elapsed / 45) + pt.x + pt.y) % 3) === 0) {
              paintCell(pt.x, pt.y, NOCTURNE_PALETTE[(pt.x + Math.floor(elapsed / 60)) % 4]!);
            }
          }
          break;
        }
        case 'decrypt': {
          const scan = t * 1.15;
          for (const pt of BITMAP_POINTS) {
            const xNorm = (pt.x - PAD_X) / COLS;
            if (xNorm < scan - 0.18) {
              paintCell(pt.x, pt.y, REST_SHADES[pt.row]!);
            } else if (xNorm < scan + 0.08) {
              const blink = (Math.floor(elapsed / 38) + pt.y * 3 + pt.x) % 5;
              if (blink === 0) paintCell(pt.x, pt.y, '#DC2626');
              else if (blink <= 3) paintCell(pt.x, pt.y, '#34D374');
              else paintCell(pt.x, pt.y, '#F5F5F5');
            } else if (((Math.floor(elapsed / 50) + pt.x * 7 + pt.y) % 4) === 0) {
              paintCell(pt.x, pt.y, '#14532D');
            }
          }
          break;
        }
        case 'scattered': {
          const scatterAmount = Math.sin(Math.min(1, t) * Math.PI);
          for (const pt of BITMAP_POINTS) {
            const ox = pt.x + pt.scatterDx * scatterAmount;
            const oy = pt.y + pt.scatterDy * scatterAmount;
            const col = scatterAmount > 0.45 ? '#DC2626' : scatterAmount > 0.15 ? '#34D374' : REST_SHADES[pt.row]!;
            paintCell(ox, oy, col);
          }
          break;
        }
        case 'vhstape': {
          const step = Math.floor(elapsed / 55);
          for (const pt of BITMAP_POINTS) {
            const band = Math.floor(pt.y / 2);
            const burst = (step + band * 5) % 4 === 0 ? ((band % 2 === 0 ? 1 : -1) * (1 - t) * 2.0) : 0;
            if (Math.abs(burst) > 0.5) {
              paintCell(pt.x + burst + 1, pt.y, '#DC2626');
              paintCell(pt.x + burst - 1, pt.y, '#34D374');
            }
            paintCell(pt.x + burst, pt.y, REST_SHADES[pt.row]!);
          }
          break;
        }
        case 'laseretch': {
          const beamX = PAD_X + easeOut * (COLS + 1);
          ctx.fillStyle = '#34D374';
          ctx.fillRect(Math.round(beamX) * pixelSize, 0, pixelSize, height);
          for (const pt of BITMAP_POINTS) {
            if (pt.x <= beamX) {
              paintCell(pt.x, pt.y, beamX - pt.x < 3 ? '#FFFFFF' : REST_SHADES[pt.row]!);
            }
          }
          break;
        }
        case 'slice': {
          const offset = (1 - easeOut) * 4;
          for (const pt of BITMAP_POINTS) {
            const dir = pt.row % 2 === 0 ? -1 : 1;
            const x = pt.x + dir * offset;
            paintCell(x, pt.y, offset > 1.2 ? '#34D374' : REST_SHADES[pt.row]!);
          }
          break;
        }
        case 'rain': {
          for (const pt of BITMAP_POINTS) {
            const progress = Math.max(0, Math.min(1, t * 1.4 - ((pt.x - PAD_X) / COLS) * 0.35));
            const curY = pt.y + pt.rainOffset * (1 - Math.pow(progress, 2));
            if (curY >= 0) {
              paintCell(pt.x, curY, progress < 0.92 ? '#34D374' : REST_SHADES[pt.row]!);
            }
          }
          break;
        }
      }

      rafRef.current = requestAnimationFrame(draw);
    };

    drawFrameRef.current = draw;
    draw(performance.now());

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [pixelSize, reduced]);

  function triggerEffect() {
    onTrigger?.();
    if (reduced || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let nextIdx = Math.floor(Math.random() * EFFECTS.length);
    if (nextIdx === effectIndexRef.current) {
      nextIdx = (nextIdx + 1) % EFFECTS.length;
    }
    effectIndexRef.current = nextIdx;
    activeAnimRef.current = {
      effect: EFFECTS[nextIdx]!,
      start: performance.now(),
      duration: 680,
      settleMs: 220,
    };
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame((ts) => drawFrameRef.current(ts));
    }
  }

  return (
    <canvas
      ref={canvasRef}
      width={GRID_W * pixelSize}
      height={GRID_H * pixelSize}
      className={`pixel-wordmark ${className}`.trim()}
      role="img"
      aria-label="Krono"
      onMouseMove={(event) => {
        if (reduced) return;
        const rect = event.currentTarget.getBoundingClientRect();
        pointerRef.current = {
          x: ((event.clientX - rect.left) / rect.width) * GRID_W,
          y: ((event.clientY - rect.top) / rect.height) * GRID_H,
        };
        if (!activeAnimRef.current && rafRef.current === null) {
          drawFrameRef.current(performance.now());
        }
      }}
      onMouseLeave={() => {
        pointerRef.current = null;
        if (!activeAnimRef.current && rafRef.current === null) {
          drawFrameRef.current(performance.now());
        }
      }}
      onClick={() => {
        triggerEffect();
      }}
    />
  );
}
