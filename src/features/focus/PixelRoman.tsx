import { memo } from 'react';

/* Glifos romanos bitmap 5x7 com serifas quadradas (crispEdges). */
const GLYPHS: Record<string, readonly string[]> = {
  I: ['111', '.1.', '.1.', '.1.', '.1.', '.1.', '111'],
  V: ['1...1', '1...1', '1...1', '.1.1.', '.1.1.', '.1.1.', '..1..'],
  X: ['1...1', '1...1', '.1.1.', '..1..', '.1.1.', '1...1', '1...1'],
};

const ROWS = 7;
const GAP = 1;

function layout(numeral: string) {
  let cursor = 0;
  const parts: string[] = [];
  for (const char of numeral) {
    const glyph = GLYPHS[char];
    if (!glyph) continue;
    glyph.forEach((row, y) => {
      Array.from(row).forEach((cell, x) => {
        if (cell === '1') parts.push(`M${cursor + x} ${y}h1v1h-1z`);
      });
    });
    cursor += (glyph[0]?.length ?? 0) + GAP;
  }
  return { d: parts.join(''), width: Math.max(1, cursor - GAP) };
}

const cache = new Map<string, { d: string; width: number }>();

export const PixelRoman = memo(function PixelRoman({
  value,
  scale = 2,
  className = '',
}: {
  value: string;
  scale?: number;
  className?: string;
}) {
  let shape = cache.get(value);
  if (!shape) {
    shape = layout(value);
    cache.set(value, shape);
  }
  return (
    <svg
      className={`pixel-roman ${className}`.trim()}
      width={shape.width * scale}
      height={ROWS * scale}
      viewBox={`0 0 ${shape.width} ${ROWS}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <path d={shape.d} style={{ fill: 'currentColor' }} />
    </svg>
  );
});
