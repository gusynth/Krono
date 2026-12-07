import { AnimatePresence, motion } from 'motion/react';
import { useDialogDismiss } from '../../design/useDialogDismiss';
import { FinishEstimate } from './FinishEstimate';
import { useEffect, useRef, useState } from 'react';
import { useContentMotion } from '../../design/useContentMotion';
import { PixelIcon } from '../../design/PixelIcons';
import { FocusCycleActions } from './FocusCycleActions';
import { PomodoroSettings } from './PomodoroSettings';
import { ChronosAstrolabe } from './ChronosAstrolabe';
import { SlotDigits } from './SlotDigits';
import {
  defaultTimerConfiguration,
  type TimerConfiguration,
} from '../../../shared/contracts/timer';
import { configuredPreset } from '../../../shared/domain/pomodoro';
import { useFocusTimer } from './useFocusTimer';
import { PhaseSelect } from './PhaseSelect';
import { AppDialog } from '../../design/AppDialog';

import { timerPresentation } from './timerPresentation';

export function FocusTimer({
  active,
  reduce = false,
  onRest,
  onAvailabilityError,
  onMini,
  onReview,
}: {
  active: boolean;
  reduce?: boolean;
  onMini?: () => void;
  onReview?: () => void;
  onRest: (rest: boolean) => void;
  onAvailabilityError: (error: boolean) => void;
}) {
  const timer = useFocusTimer(active);
  const [demoConfiguration, setDemoConfiguration] = useState<TimerConfiguration>({
    ...defaultTimerConfiguration,
  });
  const configuration = timer.live
    ? (timer.value.configuration ?? defaultTimerConfiguration)
    : demoConfiguration;
  const preview = configuredPreset(configuration);
  const [demoRest, setDemoRest] = useState(false);
  const [demoState, setDemoState] = useState<'idle' | 'running' | 'paused'>('idle');
  const [intentionDraft, setIntentionDraft] = useState('');
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const exit = useDialogDismiss(() => setConfirm(false));
  const state = timer.live ? timer.value.state : demoState;
  const demoPhase = demoRest ? 'short-break' : 'focus';
  const demoDuration = demoRest ? preview.shortBreakMs : preview.focusMs;
  const presentation = timer.live
    ? timerPresentation(timer.value, timer.remaining, timer.elapsed)
    : timerPresentation(
        { ...timer.value, state, phase: demoPhase, durationMs: demoDuration },
        demoDuration,
        0,
      );
  const { phase, phaseLabel, rest, completedFocus, actionLabel, status } = presentation;
  useEffect(() => onRest(rest), [onRest, rest]);
  const seconds = Math.ceil(presentation.currentMs / 1000);
  const minutesText = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secondsText = String(seconds % 60).padStart(2, '0');
  const awaiting = state === 'awaiting-next';
  const recovering = state === 'recovering';
  const blocked = state === 'storage-error';
  useEffect(
    () => onAvailabilityError(blocked || timer.unavailable),
    [onAvailabilityError, blocked, timer.unavailable],
  );
  const showIntentionInput = (state === 'idle' || awaiting) && !rest;
  const savedIntention = !showIntentionInput && !rest ? timer.value.intention : null;
  const motionKey = `${phase}:${state}`;
  const phaseMotion = useContentMotion<HTMLDivElement>(motionKey, reduce);
  const actionMotion = useContentMotion(motionKey, reduce);
  const cycle = timer.live ? timer.value.focusNumber : 1;
  const cycleLength = timer.live ? timer.value.longEvery : configuration.longEvery;
  async function primary() {
    if (!timer.live) {
      setDemoState(state === 'running' ? 'paused' : 'running');
      return;
    }
    const nextAction = presentation.action;
    if (!timer.ready || timer.busy) return;
    const trimmed = intentionDraft.trim();
    const ok = await timer.send(
      nextAction,
      undefined,
      undefined,
      undefined,
      nextAction === 'start' && !rest && trimmed ? trimmed : undefined,
    );
    if (ok && nextAction === 'start') {
      setIntentionDraft('');
    }
  }
  function select(nextRest: boolean) {
    if (nextRest === rest) return;
    if (timer.live)
      void timer.send(
        'select-phase',
        nextRest ? (phase === 'long-break' ? 'long-break' : 'short-break') : 'focus',
      );
    else {
      setDemoRest(nextRest);
      setDemoState('idle');
    }
  }
  return (
    <>
      <div className="clean-mode-row">
        <PhaseSelect
          rest={rest}
          long={phase === 'long-break'}
          reduce={reduce}
          disabled={timer.live && !['idle', 'awaiting-next'].includes(state)}
          busy={timer.live && timer.busy}
          select={select}
        />
        <PomodoroSettings
          configuration={configuration}
          busy={timer.live && (timer.busy || !timer.ready || blocked)}
          active={timer.live && state !== 'idle'}
          save={async (value) => {
            if (timer.live) return timer.send('configure', undefined, value);
            setDemoConfiguration(value);
            return true;
          }}
        />
        {onMini && (
          <button className="mini-launch" onClick={onMini}>
            <PixelIcon name="minimize" size={12} />
            <span>mini timer</span>
          </button>
        )}
      </div>
      <ChronosAstrolabe
        progress={timer.live ? presentation.progress : demoState === 'running' ? 35 : 0}
        freeMode={phase === 'free'}
        running={state === 'running'}
        rest={rest}
        cycle={cycle}
        cycleLength={cycleLength}
        singleFocus={Boolean(timer.live && timer.value.singleFocus)}
        completedFocus={completedFocus}
        reduced={reduce}
        currentSecond={seconds % 60}
      >
        <div
          ref={phaseMotion}
          className="clean-time"
          data-state={state}
          aria-label={timer.live ? phaseLabel : `${phaseLabel}, demonstração`}
        >
          <span className="time-label">{phase === 'focus' ? 'tempo de foco' : phaseLabel}</span>
          <SlotDigits
            minutesText={minutesText}
            secondsText={secondsText}
            running={state === 'running'}
            reduced={reduce}
          />
          {timer.live && (
            <FinishEstimate now={timer.civilNow} state={state} remaining={timer.remaining} />
          )}
          <span className="time-state" role={timer.live ? 'status' : undefined}>
            <i />
            {status}
          </span>
        </div>
      </ChronosAstrolabe>

      <motion.div
        className="clean-controls"
        layout={active && !reduce ? 'position' : false}
        layoutDependency={rest}
        transition={{ layout: { duration: 0.2, ease: 'easeOut' } }}
      >
        <motion.button
          ref={primaryRef}
          className="clean-primary"
          disabled={timer.live && !timer.ready}
          aria-disabled={timer.live && timer.busy}
          whileTap={
            reduce || (timer.live && (!timer.ready || timer.busy)) ? undefined : { x: 1, y: 1 }
          }
          transition={{ duration: 0.06, ease: 'linear' }}
          onClick={() => {
            void primary();
          }}
        >
          <span ref={actionMotion}>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={`${state}:${rest}:${actionLabel}`}
                className="clean-primary-content"
                initial={reduce ? false : { opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -3 }}
                transition={{ duration: reduce ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
              >
                {state === 'running' ? (
                  <PixelIcon name="pause" size={12} />
                ) : (
                  <PixelIcon name="play" size={12} />
                )}
                <span>
                  {timer.live && !timer.ready
                    ? timer.unavailable
                      ? 'temporizador indisponível'
                      : 'carregando sessão…'
                    : actionLabel}
                </span>
              </motion.span>
            </AnimatePresence>
          </span>
        </motion.button>
        <div className="focus-secondary-actions">
          <button
            className="clean-reset"
            data-available={
              timer.live
                ? !['idle', 'awaiting-next', 'storage-error'].includes(state)
                : state !== 'idle'
            }
            disabled={
              timer.live &&
              (timer.busy || ['idle', 'awaiting-next', 'storage-error'].includes(state))
            }
            aria-label={
              timer.live
                ? recovering
                  ? 'Descartar sessão'
                  : 'Encerrar sessão'
                : 'Reiniciar prévia'
            }
            onClick={() => {
              if (timer.live) setConfirm(true);
              else setDemoState('idle');
            }}
          >
            <PixelIcon name="reset" size={12} />
            {timer.live
              ? recovering
                ? 'descartar sessão'
                : 'encerrar sessão'
              : 'reiniciar prévia'}
          </button>
          <FocusCycleActions timer={timer} />
          {onReview && timer.live && completedFocus && (
            <button className="focus-routine-return" onClick={onReview}>
              ver minha rotina
            </button>
          )}
        </div>
      </motion.div>
      <AnimatePresence initial={false}>
        {(showIntentionInput || savedIntention) && (
          <motion.div
            key={showIntentionInput ? 'intention-input' : 'intention-saved'}
            className="focus-intention-slot"
            initial={reduce ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: reduce ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {showIntentionInput ? (
              <div className="focus-intention-box">
                <PixelIcon name="prompt" size={12} className="focus-intention-icon" />
                <input
                  type="text"
                  className="focus-intention-input"
                  maxLength={100}
                  value={intentionDraft}
                  disabled={timer.live && (!timer.ready || timer.busy)}
                  onChange={(event) => setIntentionDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.repeat) {
                      event.preventDefault();
                      void primary();
                    }
                  }}
                  placeholder="o que você vai estudar? (opcional)"
                  aria-label="intenção deste foco"
                />
              </div>
            ) : savedIntention ? (
              <p className="focus-intention-active" title={savedIntention}>
                <PixelIcon name="prompt" size={12} />
                <span>{savedIntention}</span>
              </p>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {timer.value.autoAdvance && !timer.value.singleFocus && (
          <motion.p
            key="advance-mode"
            className="focus-advance-mode"
            initial={reduce ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: reduce ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            ciclo automático · até {cycleLength} {cycleLength === 1 ? 'foco' : 'focos'}
          </motion.p>
        )}
      </AnimatePresence>
      {confirm && (
        <AppDialog surfaceRef={exit.surface} alert title="encerrar sessão" onCancel={exit.dismiss}>
          <p>encerrar esta sessão? o tempo parcial não será contado como foco concluído.</p>
          <div className="dialog-actions">
            <button autoFocus onClick={exit.dismiss}>
              continuar sessão
            </button>
            <button
              data-danger="true"
              onClick={() => {
                setConfirm(false);
                void timer.send(recovering ? 'discard' : 'cancel');
              }}
            >
              encerrar
            </button>
          </div>
        </AppDialog>
      )}
      {timer.live && (timer.value.message || timer.error) && (
        <div className="focus-message" role="alert">
          {timer.error ?? timer.value.message}
        </div>
      )}
    </>
  );
}
