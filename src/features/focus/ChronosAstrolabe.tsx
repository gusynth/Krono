import { useEffect, useRef, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { PixelHourglass } from '../../design/PixelHourglass';
import { PixelRoman } from './PixelRoman';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'] as const;
const PROGRESS_BLOCKS = 20;
const SECOND_TICKS = 60;

export function toRoman(n: number): string {
  return ROMAN[Math.max(0, Math.min(ROMAN.length - 1, n - 1))] ?? String(n);
}

export function ChronosAstrolabe({
  progress,
  freeMode,
  running,
  rest,
  cycle,
  cycleLength,
  singleFocus,
  completedFocus = false,
  reduced = false,
  currentSecond,
  children,
}: {
  progress: number;
  freeMode: boolean;
  running: boolean;
  rest: boolean;
  cycle: number;
  cycleLength: number;
  singleFocus: boolean;
  completedFocus?: boolean;
  reduced?: boolean;
  currentSecond?: number;
  children: ReactNode;
}) {
  const clamped = Math.max(0, Math.min(100, progress));
  const filledBlocks = freeMode ? 0 : Math.round((clamped / 100) * PROGRESS_BLOCKS);
  const activeTick =
    typeof currentSecond === 'number'
      ? ((currentSecond % SECOND_TICKS) + SECOND_TICKS) % SECOND_TICKS
      : Math.floor((clamped / 100) * SECOND_TICKS) % SECOND_TICKS;

  const frameRef = useRef<HTMLDivElement>(null);
  const prevCompleted = useRef(completedFocus);

  useEffect(() => {
    const justCompleted = !prevCompleted.current && completedFocus;
    prevCompleted.current = completedFocus;
    if (!justCompleted || reduced || !frameRef.current) return;
    if (matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches) return;

    const anim = frameRef.current.animate(
      [
        { transform: 'translateX(0)', filter: 'none' },
        { transform: 'translateX(-2px)', filter: 'drop-shadow(2px 0 #DC2626) drop-shadow(-2px 0 #34D374)' },
        { transform: 'translateX(2px)', filter: 'drop-shadow(-2px 0 #DC2626) drop-shadow(2px 0 #34D374)' },
        { transform: 'translateX(-1px)', filter: 'drop-shadow(1px 0 #34D374)' },
        { transform: 'translateX(0)', filter: 'none' },
      ],
      { duration: 220, easing: 'steps(4, end)' },
    );
    return () => anim.cancel();
  }, [completedFocus, reduced]);

  return (
    <div
      className="chronos-astrolabe-wrap"
      data-running={running}
      data-rest={rest}
      data-free={freeMode}
      data-completed={completedFocus}
    >
      {/* Moldura técnica 1px estilo relicário sombrio */}
      <div ref={frameRef} className="chronos-pixel-frame">
        <span className="frame-corner corner-tl" aria-hidden="true" />
        <span className="frame-corner corner-tr" aria-hidden="true" />
        <span className="frame-corner corner-bl" aria-hidden="true" />
        <span className="frame-corner corner-br" aria-hidden="true" />
        <div className="chronos-frame-header" aria-hidden="true">
          <span className="chronos-frame-tag">
            {rest ? 'pausa.sys' : freeMode ? 'livre.sys' : 'krono.sys'}
          </span>
          <span className="chronos-frame-indicator">
            <PixelHourglass
              size={14}
              running={running}
              completed={completedFocus}
              reduced={reduced}
            />
            <span className="chronos-frame-state">
              {completedFocus ? 'ok' : running ? 'run' : 'idle'}
            </span>
          </span>
        </div>

        <div className="chronos-astrolabe">
          <div className="chronos-astrolabe-center">{children}</div>
        </div>

        {/* Trilho analógico de 60 ticks de segundos */}
        <div className="pixel-seconds-rail" aria-hidden="true">
          {Array.from({ length: SECOND_TICKS }, (_, tick) => {
            const isMajor = tick % 5 === 0;
            const isCurrent = tick === activeTick && (running || clamped > 0);
            return (
              <span
                key={tick}
                className="pixel-second-tick"
                data-major={isMajor ? 'true' : undefined}
                data-active={isCurrent ? 'true' : undefined}
              />
            );
          })}
        </div>

        {/* Barra de progresso em 20 blocos discretos */}
        <div className="pixel-blocks-bar" aria-hidden="true">
          {Array.from({ length: PROGRESS_BLOCKS }, (_, idx) => (
            <span
              key={idx}
              className="pixel-progress-block"
              data-filled={!freeMode && idx < filledBlocks ? 'true' : undefined}
            />
          ))}
          {freeMode && running && <span className="pixel-free-scanner" />}
        </div>
      </div>

      {/* Trilha quadrada de ciclo I · II · III · IV */}
      <div
        className="chronos-roman-cycle"
        data-single={singleFocus}
        aria-label={singleFocus ? 'Foco único' : `Ciclo ${cycle} de ${cycleLength}`}
      >
        {singleFocus ? (
          <span className="roman-single-pill">
            <PixelRoman value="I" scale={2} /> · foco único
          </span>
        ) : (
          <ol className="roman-steps" aria-hidden="true">
            {Array.from({ length: cycleLength }, (_, idx) => idx + 1).map((num) => (
              <li key={num} data-active={num === cycle} data-completed={num < cycle}>
                {num === cycle &&
                  (reduced ? (
                    <span className="roman-step-indicator" aria-hidden="true" />
                  ) : (
                    <motion.span
                      layoutId="chronos-cycle-active"
                      className="roman-step-indicator"
                      transition={{ duration: 0.14, ease: 'linear' }}
                      aria-hidden="true"
                    />
                  ))}
                <span className="roman-step-label">
                  <PixelRoman value={toRoman(num)} scale={2} />
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
