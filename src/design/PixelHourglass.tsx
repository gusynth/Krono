export function PixelHourglass({
  size = 24,
  running = false,
  completed = false,
  reduced = false,
  className = '',
}: {
  size?: number;
  running?: boolean;
  completed?: boolean;
  reduced?: boolean;
  className?: string;
}) {
  const animated = running && !reduced;
  return (
    <svg
      className={`pixel-hourglass ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      data-running={running ? 'true' : undefined}
      data-completed={completed ? 'true' : undefined}
      data-animated={animated ? 'true' : undefined}
    >
      {/* Moldura superior e inferior com esporas góticas 16-bit */}
      <rect x="2" y="0" width="12" height="1" fill="currentColor" />
      <rect x="1" y="1" width="1" height="1" fill="currentColor" />
      <rect x="14" y="1" width="1" height="1" fill="currentColor" />
      <rect x="1" y="14" width="1" height="1" fill="currentColor" />
      <rect x="14" y="14" width="1" height="1" fill="currentColor" />
      <rect x="2" y="15" width="12" height="1" fill="currentColor" />

      {/* Paredes do vidro (simetria exata 16x16) */}
      <rect x="3" y="1" width="1" height="3" fill="currentColor" />
      <rect x="12" y="1" width="1" height="3" fill="currentColor" />
      <rect x="4" y="4" width="1" height="1" fill="currentColor" />
      <rect x="11" y="4" width="1" height="1" fill="currentColor" />
      <rect x="5" y="5" width="1" height="1" fill="currentColor" />
      <rect x="10" y="5" width="1" height="1" fill="currentColor" />
      <rect x="6" y="6" width="1" height="4" fill="currentColor" />
      <rect x="9" y="6" width="1" height="4" fill="currentColor" />
      <rect x="5" y="10" width="1" height="1" fill="currentColor" />
      <rect x="10" y="10" width="1" height="1" fill="currentColor" />
      <rect x="4" y="11" width="1" height="1" fill="currentColor" />
      <rect x="11" y="11" width="1" height="1" fill="currentColor" />
      <rect x="3" y="12" width="1" height="3" fill="currentColor" />
      <rect x="12" y="12" width="1" height="3" fill="currentColor" />

      {/* Câmara superior */}
      {!completed && (
        <g className="hourglass-sand-top">
          <rect x="4" y="3" width="8" height="1" fill={running ? '#34D374' : '#B8B8B8'} />
          <rect x="5" y="4" width="6" height="1" fill={running ? '#34D374' : '#A0A0A0'} />
          <rect x="6" y="5" width="4" height="1" fill={running ? '#15803D' : '#707070'} />
          <rect x="7" y="6" width="2" height="1" fill={running ? '#A7F3D0' : '#B8B8B8'} />
        </g>
      )}

      {/* Grãos em queda durante execução */}
      {running && (
        <g className="hourglass-sand-stream">
          <rect className="sand-grain-a" x="7" y="7" width="1" height="1" fill="#A7F3D0" />
          <rect className="sand-grain-b" x="8" y="9" width="1" height="1" fill="#34D374" />
          <rect className="sand-grain-c" x="7" y="11" width="1" height="1" fill="#34D374" />
        </g>
      )}

      {/* Câmara inferior */}
      {completed ? (
        <g className="hourglass-sand-bottom">
          <rect x="7" y="11" width="2" height="1" fill="#A7F3D0" />
          <rect x="5" y="12" width="6" height="1" fill="#34D374" />
          <rect x="4" y="13" width="8" height="1" fill="#34D374" />
          <rect x="4" y="14" width="8" height="1" fill="#15803D" />
        </g>
      ) : (
        <g className="hourglass-sand-bottom">
          <rect x="7" y="13" width="2" height="1" fill={running ? '#34D374' : '#B8B8B8'} />
          <rect x="5" y="14" width="6" height="1" fill={running ? '#15803D' : '#707070'} />
        </g>
      )}
    </svg>
  );
}
