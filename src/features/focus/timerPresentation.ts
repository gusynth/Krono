import { type TimerPhase, type TimerSnapshot } from '../../../shared/contracts/timer';
import { configuredPreset } from '../../../shared/domain/pomodoro';
import { duration } from '../../../shared/domain/timer';

const phaseNames: Record<TimerPhase, string> = {
  focus: 'foco',
  'short-break': 'pausa curta',
  'long-break': 'pausa longa',
  free: 'foco livre',
};

const isBreak = (phase: TimerPhase) => phase === 'short-break' || phase === 'long-break';

export function timerPresentation(value: TimerSnapshot, remaining: number | null, elapsed: number) {
  const awaiting = value.state === 'awaiting-next';
  const phase = awaiting ? value.nextPhase : value.phase;
  const phaseLabel = phaseNames[phase];
  const rest = isBreak(phase);
  const preset =
    rest || !value.configuration
      ? (value.activePreset ?? configuredPreset(value.configuration))
      : configuredPreset(value.configuration);
  const total = awaiting ? duration(phase, preset) : value.durationMs;
  const displayedRemaining = awaiting ? total : remaining;
  const currentMs = displayedRemaining ?? (awaiting ? 0 : elapsed);
  const progress =
    total !== null && displayedRemaining !== null
      ? Math.min(100, Math.max(0, ((total - displayedRemaining) / total) * 100))
      : 0;
  const completedFocus =
    (awaiting && !isBreak(value.phase)) || (value.state === 'idle' && value.focusCompleted);

  switch (value.state) {
    case 'running':
      return presentation('pause', 'pausar', rest ? 'em pausa' : 'em foco');
    case 'paused':
      return presentation('resume', 'retomar', 'pausado');
    case 'recovering':
      return presentation('recover', 'recuperar sessão', 'aguardando recuperação');
    case 'storage-error':
      return presentation(
        'retry',
        'tentar salvar novamente',
        'contagem suspensa · falha ao salvar',
      );
    case 'awaiting-next': {
      const finished = phaseNames[value.phase];
      const completed = isBreak(value.phase) ? 'concluída' : 'concluído';
      const ready = rest ? 'pronta' : 'pronto';
      return presentation(
        'start',
        startLabel(),
        `${finished} ${completed} · ${phaseLabel} ${ready}`,
      );
    }
    case 'idle':
      return presentation(
        'start',
        startLabel(),
        completedFocus ? 'ciclo concluído · pronto para outro foco' : 'pronto para iniciar',
      );
  }

  function startLabel() {
    return `iniciar ${phaseLabel.toLowerCase()}`;
  }

  function presentation(
    action: 'start' | 'pause' | 'resume' | 'recover' | 'retry',
    actionLabel: string,
    status: string,
  ) {
    return {
      action,
      actionLabel,
      status,
      phase,
      phaseLabel,
      rest,
      currentMs,
      progress,
      completedFocus,
    };
  }
}
