export const horologyMotion = {
  /** Degraus secos de construção 16-bit para transições de interface. */
  stepEase: 'steps(4, end)',
  /** Desaceleração criticamente amortecida: reservada para transições que exigem continuidade. */
  settleEase: 'cubic-bezier(0.16, 1, 0.3, 1)',
  /** Detente mecânico curto para seletores e travas de estado. */
  snapEase: 'steps(3, end)',
  /** Saída limpa e rápida sem arrasto. */
  exitEase: 'steps(2, end)',
  /** Mola criticamente amortecida para FLIP de listas — preserva velocidade em spam. */
  flipSpring: {
    type: 'spring' as const,
    stiffness: 440,
    damping: 38,
    mass: 0.85,
  },
  spamThresholdMs: 180,
} as const;

export const motionPresets = {
  page: {
    initial: { opacity: 0.35 },
    animate: { opacity: 1 },
    exit: { opacity: 0.5 },
    transition: { duration: 0.135, ease: 'linear' as const },
  },
  reduced: {
    initial: { opacity: 1 },
    animate: { opacity: 1 },
    exit: { opacity: 1 },
    transition: { duration: 0 },
  },
};

export const interfaceMotion = {
  enter: {
    from: { opacity: 0.35, clipPath: 'inset(0 0 100% 0)' },
    to: { opacity: 1, clipPath: 'inset(0 0 0% 0)' },
    frames: [
      { opacity: 0.35, clipPath: 'inset(0 0 100% 0)' },
      { opacity: 1, clipPath: 'inset(0 0 0% 0)' },
    ],
    duration: 130,
  },
  feedback: {
    from: { opacity: 0.65 },
    to: { opacity: 1 },
    frames: [{ opacity: 0.65 }, { opacity: 1 }],
    duration: 100,
  },
  complete: {
    frames: [
      { filter: 'brightness(1.45)' },
      { filter: 'brightness(0.92)' },
      { filter: 'brightness(1)' },
    ] as Keyframe[],
    duration: 180,
  },
  easing: 'steps(4, end)',
};

export const settingsMotion = { selection: 120, exit: 0, enter: 125, distance: 0 } as const;

interface FlightRecord {
  animation: Animation;
  triggeredAt: number;
}

const flights = new WeakMap<Element, FlightRecord>();
const constructFlights = new WeakMap<Element, FlightRecord>();

/**
 * Construção discreta em fatias horizontais de pixel (`steps`):
 * - Cancela instantaneamente voo anterior e limpa `clipPath` residual.
 * - Comprime de 135 ms (`steps(4)`) para 70 ms (`steps(2)`) sob spam de cliques (< 180 ms).
 */
export function pixelConstructAnimate(
  element: HTMLElement | SVGElement,
  options: { duration?: number; id?: string } = {},
): Animation {
  const now = performance.now();
  const previous = constructFlights.get(element);
  const rapid =
    previous !== undefined &&
    (previous.animation.playState === 'running' ||
      now - previous.triggeredAt < horologyMotion.spamThresholdMs);

  previous?.animation.cancel();

  const baseDuration = options.duration ?? 135;
  const duration = rapid ? Math.max(55, Math.round(baseDuration * 0.52)) : baseDuration;
  const easing = rapid ? 'steps(2, end)' : 'steps(4, end)';

  const anim = element.animate(
    [
      { opacity: rapid ? 0.65 : 0.35, clipPath: 'inset(0 0 100% 0)' },
      { opacity: 1, clipPath: 'inset(0 0 0% 0)' },
    ],
    { duration, easing },
  );
  if (options.id) anim.id = options.id;

  const record: FlightRecord = { animation: anim, triggeredAt: now };
  constructFlights.set(element, record);

  const clearClip = () => {
    if (constructFlights.get(element) === record) {
      element.style.clipPath = '';
    }
  };
  anim.onfinish = clearClip;
  anim.oncancel = clearClip;
  return anim;
}

/**
 * Animação retargetável à prova de spam de cliques:
 * - Parte exatamente da opacidade/transform atuais em voo e comprime a duração sob cliques rápidos.
 */
export function retargetAnimate(
  element: HTMLElement | SVGElement,
  fromFallback: Keyframe,
  toTarget: Keyframe,
  options: { duration: number; delay?: number; easing?: string; id?: string },
): Animation {
  const now = performance.now();
  const previous = flights.get(element);
  const inFlight = previous?.animation.playState === 'running';
  const rapidSpam =
    previous !== undefined && now - previous.triggeredAt < horologyMotion.spamThresholdMs;

  let startFrame: Keyframe = fromFallback;
  if (inFlight) {
    const live = getComputedStyle(element);
    startFrame = {
      ...(fromFallback.opacity !== undefined ? { opacity: Number(live.opacity) || 0.85 } : {}),
      ...(fromFallback.transform !== undefined
        ? { transform: live.transform === 'none' ? 'translateY(0)' : live.transform }
        : {}),
    };
  } else if (rapidSpam) {
    startFrame = {
      ...(fromFallback.opacity !== undefined ? { opacity: 0.9 } : {}),
      ...(fromFallback.transform !== undefined ? { transform: 'translateY(0)' } : {}),
    };
  }

  previous?.animation.cancel();

  const duration = rapidSpam
    ? Math.max(60, Math.round(options.duration * 0.52))
    : inFlight
      ? Math.max(80, Math.round(options.duration * 0.72))
      : options.duration;
  const delay = rapidSpam || inFlight ? 0 : (options.delay ?? 0);

  const animation = element.animate([startFrame, toTarget], {
    duration,
    delay,
    easing: options.easing ?? horologyMotion.stepEase,
    fill: delay > 0 ? 'backwards' : 'none',
  });
  if (options.id) animation.id = options.id;

  const record: FlightRecord = { animation, triggeredAt: now };
  flights.set(element, record);
  animation.onfinish = animation.oncancel = () => {
    element.style.clipPath = '';
  };
  return animation;
}
