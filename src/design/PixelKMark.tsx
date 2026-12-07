import { memo } from 'react';

/*
 * Monograma K gótico canônico (idêntico à logo principal da barra de tarefas):
 * glifo 10x12 com esporas góticas e degradê vertical osso -> cinza centralizado
 * em grade 16x16 com moldura quadrada fina em branco osso sobre preto absoluto.
 */
export const K_GLYPH = [
  '11111..111',
  '.111..111.',
  '.111.111..',
  '.111111...',
  '.11111....',
  '111111....',
  '.111111...',
  '.111.111..',
  '.111..111.',
  '.111...111',
  '.111...111',
  '11111..111',
] as const;

const ROW_SHADES = [
  '#f5f5f5',
  '#ececec',
  '#e0e0e0',
  '#d0d0d0',
  '#bebebe',
  '#acacac',
  '#9a9a9a',
  '#949494',
  '#888888',
  '#7c7c7c',
  '#707070',
  '#646464',
] as const;

const K_ROW_PATHS = K_GLYPH.map((row, y) => ({
  y,
  fill: ROW_SHADES[y],
  d: Array.from(row)
    .flatMap((cell, x) => (cell === '1' ? [`M${x + 3} ${y + 2}h1v1h-1z`] : []))
    .join(''),
}));

export const PixelKMark = memo(function PixelKMark({
  size = 24,
  framed = true,
  className = '',
}: {
  size?: number;
  framed?: boolean;
  className?: string;
}) {
  const px = Math.max(16, Math.round(size / 8) * 8);
  return (
    <svg
      className={`pixel-k-mark ${className}`.trim()}
      width={px}
      height={px}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {framed && (
        <>
          <rect x="0" y="0" width="16" height="16" fill="#000000" />
          <path d="M0 0h16v16h-16z M1 1v14h14v-14z" fill="#e5e5e5" fillRule="evenodd" />
        </>
      )}
      {K_ROW_PATHS.map((row) => (
        <path key={row.y} d={row.d} fill={row.fill} />
      ))}
    </svg>
  );
});
