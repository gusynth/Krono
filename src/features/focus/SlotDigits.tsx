import { useLayoutEffect, useRef } from 'react';

const PIXEL_DIGITS: Record<string, readonly string[]> = {
  '0': ['.111.', '1...1', '1..11', '1.1.1', '11..1', '1...1', '.111.'],
  '1': ['..1..', '.11..', '..1..', '..1..', '..1..', '..1..', '.111.'],
  '2': ['.111.', '1...1', '....1', '..11.', '.1...', '1....', '11111'],
  '3': ['1111.', '....1', '....1', '.111.', '....1', '....1', '1111.'],
  '4': ['...1.', '..11.', '.1.1.', '1..1.', '11111', '...1.', '...1.'],
  '5': ['11111', '1....', '1111.', '....1', '....1', '1...1', '.111.'],
  '6': ['.111.', '1....', '1....', '1111.', '1...1', '1...1', '.111.'],
  '7': ['11111', '....1', '...1.', '..1..', '..1..', '.1...', '.1...'],
  '8': ['.111.', '1...1', '1...1', '.111.', '1...1', '1...1', '.111.'],
  '9': ['.111.', '1...1', '1...1', '.1111', '....1', '....1', '.111.'],
};

function PixelDigitGlyph({ char }: { char: string }) {
  const rows = PIXEL_DIGITS[char];
  if (!rows) return <span>{char}</span>;
  const rects: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < rows.length; y++) {
    const line = rows[y]!;
    for (let x = 0; x < line.length; x++) {
      if (line[x] === '1') rects.push({ x, y });
    }
  }
  return (
    <svg
      className="pixel-digit-svg"
      viewBox="0 0 5 7"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {rects.map(({ x, y }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" />
      ))}
    </svg>
  );
}

function DigitWheel({ char, reduced }: { char: string; reduced: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prevChar = useRef(char);
  const lastAt = useRef(0);
  const animRef = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const prev = prevChar.current;
    prevChar.current = char;
    if (prev === char || reduced || document.hidden || !ref.current) return;
    if (matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches) return;

    const now = performance.now();
    const rapid = now - lastAt.current < 160;
    lastAt.current = now;

    animRef.current?.cancel();
    animRef.current = ref.current.animate(
      [
        {
          opacity: rapid ? 0.78 : 0.45,
          transform: rapid ? 'translateY(14%)' : 'translateY(28%)',
        },
        {
          opacity: 1,
          transform: 'translateY(0)',
        },
      ],
      {
        duration: rapid ? 60 : 120,
        easing: 'steps(3, end)',
      },
    );
    return () => animRef.current?.cancel();
  }, [char, reduced]);

  return (
    <span className="digit-slot" aria-hidden="true">
      <span ref={ref} className="digit-wheel">
        <PixelDigitGlyph char={char} />
      </span>
    </span>
  );
}

/**
 * Renderiza MM:SS em dígitos pixel art 16-bit (grade 5×7) com ':' piscando seco a 1 Hz
 * quando o temporizador está em andamento, preservando leitura acessível e anti-spam.
 */
export function SlotDigits({
  minutesText,
  secondsText,
  running = false,
  reduced = false,
  className = 'clean-digits',
}: {
  minutesText: string;
  secondsText: string;
  running?: boolean;
  reduced?: boolean;
  className?: string;
}) {
  const minChars = Array.from(minutesText);
  const secChars = Array.from(secondsText);

  return (
    <span className={className} aria-live="off" aria-label={`${minutesText}:${secondsText}`}>
      {minChars.map((ch, idx) => (
        <DigitWheel key={`m-${idx}`} char={ch} reduced={reduced} />
      ))}
      <span
        className="digit-separator pixel-colon-slot"
        data-running={running && !reduced ? 'true' : undefined}
        aria-hidden="true"
      >
        <svg
          className="pixel-colon-svg"
          viewBox="0 0 2 7"
          shapeRendering="crispEdges"
          aria-hidden="true"
          focusable="false"
        >
          <rect x="0" y="1" width="1" height="2" fill="currentColor" />
          <rect x="0" y="4" width="1" height="2" fill="currentColor" />
        </svg>
      </span>
      {secChars.map((ch, idx) => (
        <DigitWheel key={`s-${idx}`} char={ch} reduced={reduced} />
      ))}
    </span>
  );
}
