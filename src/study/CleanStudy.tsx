import { useBrandMotion } from '../design/useBrandMotion';
import { Profile } from '../features/profile/Profile';
import { Backup } from '../features/backup/Backup';
import { DriveBackupNotice } from '../features/backup/DriveBackupNotice';
import { ShellDialog } from '../features/settings/ShellDialog';
import { KronoContextMenu } from '../design/KronoContextMenu';
import { AmbientBackground } from '../design/AmbientBackground';
import { WindowTitlebar } from '../design/WindowTitlebar';
import { DailyGoalContext } from '../features/production/DailyGoalContext';
import { HabitContext } from '../features/habits/HabitContext';
import { useHabits } from '../features/habits/useHabits';
import { useAppShortcuts } from '../design/useAppShortcuts';
import { DesktopFeedback } from '../features/focus/DesktopFeedback';
import { FocusTimer } from '../features/focus/FocusTimer';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { usePageChoreography } from '../design/usePageChoreography';
import { useInterfaceMotion } from '../design/useInterfaceMotion';
import { LayoutGroup, MotionConfig, motion } from 'motion/react';
import { PixelIcon } from '../design/PixelIcons';
import { PixelKMark } from '../design/PixelKMark';
import { PageHeading } from '../design/PageHeading';
import { useAppearancePreferences } from '../design/useAppearancePreferences';
import { PixelWordmark } from '../design/PixelWordmark';
import { appVersion } from '../../shared/version';
import { useSystemReducedMotion } from '../design/useSystemReducedMotion';
import { usePageVisibility } from './usePageVisibility';
import {
  StudyNavigation,
  studyDestinations,
  type StudyDestination as Destination,
} from './StudyNavigation';
import { HabitExample } from './HabitExample';
import type { StorageStatus } from '../app/useFoundationStatus';

const loadHabits = () =>
  import('../features/habits/Habits').then((module) => ({ default: module.Habits }));
const loadProduction = () =>
  import('../features/production/Production').then((module) => ({ default: module.Production }));
const loadSettingsPanel = () =>
  import('../features/settings/SettingsPanel').then((module) => ({
    default: module.SettingsPanel,
  }));
const loadIntroduction = () =>
  import('../features/welcome/Introduction').then((module) => ({ default: module.Introduction }));

const Habits = lazy(loadHabits);
const Production = lazy(loadProduction);
const SettingsPanel = lazy(loadSettingsPanel);
const Introduction = lazy(loadIntroduction);

export function CleanStudy({ storageStatus = 'web' }: { storageStatus?: StorageStatus }) {
  const habits = useHabits();
  const [destination, setDestination] = useState<Destination>(() => {
    try {
      const appearance = JSON.parse(localStorage.getItem('krono.appearance.v1') ?? 'null'),
        last = localStorage.getItem('krono.last-page');
      return appearance?.rememberPage
        ? (studyDestinations.find(({ id }) => id === last)?.id ?? 'profile')
        : 'profile';
    } catch {
      return 'profile';
    }
  });
  const [visited, setVisited] = useState<Record<Destination, boolean>>(() => ({
    profile: destination === 'profile',
    focus: destination === 'focus',
    habits: destination === 'habits',
    production: destination === 'production',
    backup: destination === 'backup',
  }));
  const [introductionRequest, setIntroductionRequest] = useState(0);
  const [introductionActive, setIntroductionActive] = useState(false);
  const [driveReview, setDriveReview] = useState<{ id: string } | null>(null);
  const userNavigated = useRef(false);
  const navigationGeneration = useRef(0);
  useEffect(() => {
    let alive = true;
    const off = window.krono?.desktop?.onFocus(() => {
      navigationGeneration.current++;
      userNavigated.current = true;
      setVisited((prev) => (prev.focus ? prev : { ...prev, focus: true }));
      setDestination('focus');
    });
    void window.krono?.timer
      ?.read()
      .then((value) => {
        if (alive && !userNavigated.current && value.sessionId) {
          setVisited((prev) => (prev.focus ? prev : { ...prev, focus: true }));
          setDestination('focus');
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      off?.();
    };
  }, []);
  const [activation, setActivation] = useState({ target: 'focus', sequence: 0 });
  const [timerUnavailable, setTimerUnavailable] = useState(false);
  const [rest, setRest] = useState(false);
  const [done, setDone] = useState(false);
  const appearance = useAppearancePreferences();
  const { reducedMotion, reducedEffects } = appearance;
  const systemReduced = useSystemReducedMotion();
  const visible = usePageVisibility();
  const reduce = reducedMotion || systemReduced || !visible;
  const brandName = useRef<HTMLSpanElement>(null);
  const toggleBrand = useBrandMotion(
    brandName,
    appearance.navCollapsed,
    reduce || appearance.navigation !== 'side',
    (navCollapsed) => appearance.update({ navCollapsed }),
  );
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prefetch = () => {
      void loadHabits();
      void loadProduction();
      void loadSettingsPanel();
    };
    if (typeof window === 'undefined') return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(prefetch, { timeout: 900 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(prefetch, 250);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!visible)
      surface.current
        ?.querySelectorAll<HTMLElement>('[popover]:popover-open')
        .forEach((element) => element.hidePopover());
  }, [visible]);
  useInterfaceMotion(surface, reduce);
  usePageChoreography(surface, destination, reduce, visible);
  function navigate(id: Destination) {
    navigationGeneration.current++;
    try {
      localStorage.setItem('krono.last-page', id);
    } catch {
      /* Preferência opcional. */
    }
    userNavigated.current = true;
    surface.current
      ?.querySelectorAll<HTMLElement>('[popover]:popover-open')
      .forEach((element) => element.hidePopover());
    setVisited((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
    setDestination(id);
    setActivation((previous) => ({ target: id, sequence: previous.sequence + 1 }));
  }
  useAppShortcuts({
    shortcut: appearance.shortcut,
    navigate: (index) => {
      const target = studyDestinations[index];
      if (target) navigate(target.id);
    },
  });
  return (
    <MotionConfig reducedMotion={reduce ? 'always' : 'user'}>
      <div
        ref={surface}
        className="clean-study"
        data-page-motion="managed"
        data-navigation={appearance.navigation}
        data-collapsed={appearance.navCollapsed}
        data-theme={appearance.theme}
        data-mini="false"
        data-runtime={window.krono?.timer ? 'desktop' : 'web'}
        data-motion={reduce ? 'reduced' : 'full'}
        data-effects={reducedEffects ? 'reduced' : 'full'}
        data-ambient-dither={!introductionActive && appearance.ambient && !reducedEffects ? 'on' : 'off'}
        data-visible={visible}
        data-phase={rest ? 'rest' : 'focus'}
      >
        <AmbientBackground
          enabled={false}
          reduce={reducedMotion || systemReduced || !visible}
          visible={visible}
        />
        <div className="full-interface">
          <WindowTitlebar />
          <div className="shell-layout">
            <header className="clean-header">
              <div className="shell-brand-row">
                <div className="shell-brand-content">
                  <a
                    className="clean-brand"
                    href="#profile"
                    aria-label="Krono, Perfil"
                    onClick={(event) => {
                      event.preventDefault();
                      navigate('profile');
                    }}
                  >
                    <span ref={brandName} className="brand-wordmark brand-name">
                      <PixelWordmark pixelSize={3} reduced={reduce} />
                    </span>
                    <PixelKMark size={24} className="brand-symbol brand-pixel-hourglass" />
                  </a>
                </div>
              </div>
              <StudyNavigation
                destination={destination}
                activation={activation}
                reduce={reduce}
                reducedEffects={reducedEffects}
                visible={visible}
                onNavigate={navigate}
                theme={appearance.theme}
                vertical={appearance.navigation === 'side'}
              />
              <div className="clean-header-actions">
                {appearance.navigation === 'side' && (
                  <button
                    className="navigation-toggle"
                    aria-controls="primary-navigation"
                    aria-label={
                      appearance.navCollapsed ? 'Expandir navegação' : 'Recolher navegação'
                    }
                    aria-expanded={!appearance.navCollapsed}
                    onClick={toggleBrand}
                  >
                    {appearance.navCollapsed ? (
                      <PixelIcon name="panel-open" size={12} />
                    ) : (
                      <PixelIcon name="panel-close" size={12} />
                    )}
                  </button>
                )}
                <Suspense fallback={null}>
                  <SettingsPanel
                    appearance={appearance}
                    timerUnavailable={timerUnavailable}
                    storageStatus={storageStatus}
                    onIntroduction={() => setIntroductionRequest((value) => value + 1)}
                  />
                </Suspense>
                <span>{appVersion}</span>
              </div>
            </header>
            <div className="shell-content">
              <div className="clean-notice">
                <PixelIcon name="info" size={12} />
                <p>
                  {window.krono?.timer
                    ? 'foco, hábitos e produção com registro local.'
                    : 'estudo visual · controles demonstrativos, sem registrar tempo ou hábitos.'}
                </p>
              </div>
              {storageStatus === 'error' && (
                <div className="shell-storage-error" role="alert">
                  <PixelIcon name="alert" size={12} />
                  <p>
                    a base local está indisponível. os arquivos existentes foram preservados. use
                    ajustes para selecionar um backup e iniciar o resgate. se houver um resgate
                    pendente, feche e reabra para verificá-lo.
                  </p>
                </div>
              )}
              <DesktopFeedback />
              {!introductionActive && (
                <DriveBackupNotice
                  compact={destination !== 'backup'}
                  onReview={(id) => {
                    setDriveReview({ id });
                    navigate('backup');
                  }}
                />
              )}
              <main className="clean-main">
                <section
                  className="clean-page secondary-page"
                  hidden={destination !== 'profile'}
                  inert={destination !== 'profile'}
                  aria-hidden={destination !== 'profile'}
                  aria-labelledby="profile-title"
                >
                  <PageHeading id="profile-title" icon="profile">
                    perfil
                  </PageHeading>
                  {visited.profile && (
                    <Profile
                      active={destination === 'profile' && visible}
                      habits={habits}
                      onFocus={() => navigate('focus')}
                      onHabits={() => navigate('habits')}
                    />
                  )}
                </section>
                <section
                  className="clean-focus clean-page"
                  hidden={destination !== 'focus'}
                  inert={destination !== 'focus'}
                  aria-hidden={destination !== 'focus'}
                  aria-labelledby="focus-title"
                >
                  <PageHeading id="focus-title" icon="focus">
                    foco
                  </PageHeading>
                  {visited.focus && (
                    <LayoutGroup>
                      <div className="focus-workspace">
                        <div className="focus-stage">
                          <FocusTimer
                            onReview={() => navigate('profile')}
                            active={destination === 'focus' && visible}
                            reduce={reduce}
                            onRest={setRest}
                            onAvailabilityError={setTimerUnavailable}
                          />
                        </div>
                        <motion.aside
                          className="focus-details"
                          aria-label="Contexto da sessão"
                          layout={destination === 'focus' && visible && !reduce ? 'position' : false}
                          layoutDependency={rest}
                          transition={{ layout: { duration: 0.2, ease: 'easeOut' } }}
                        >
                          <div className="clean-context focus-context-terminal" aria-label="contexto de estudo">
                            <div className="focus-context-header" aria-hidden="true">
                              <span className="focus-context-prompt">:: contexto</span>
                              <span className="focus-context-tag">sessão atual</span>
                            </div>
                            <div className="focus-context-grid">
                              <div className="focus-context-cell">
                                <span className="focus-context-icon" aria-hidden="true">
                                  <PixelIcon name="habit-link" size={24} />
                                </span>
                                <span className="focus-context-body">
                                  <small>hábito</small>
                                  <HabitContext model={habits} />
                                </span>
                              </div>
                              <div className="focus-context-cell">
                                <span className="focus-context-icon" aria-hidden="true">
                                  <PixelIcon name="daily-goal" size={24} />
                                </span>
                                <span className="focus-context-body">
                                  <small>meta diária global</small>
                                  {window.krono?.production ? (
                                    <button
                                      className="goal-context-link"
                                      aria-label="editar meta diária global"
                                      onClick={() => navigate('production')}
                                    >
                                      <DailyGoalContext
                                        active={destination === 'focus' && visible}
                                      />
                                    </button>
                                  ) : (
                                    <DailyGoalContext
                                      active={destination === 'focus' && visible}
                                    />
                                  )}
                                </span>
                              </div>
                            </div>
                          </div>
                          {habits.live && habits.error && (
                            <div className="focus-message" role="alert">
                              {habits.error}{' '}
                              <button
                                disabled={habits.busy}
                                onClick={() => {
                                  void (habits.blocked ? habits.retry() : habits.refresh());
                                }}
                              >
                                tentar novamente
                              </button>
                            </div>
                          )}
                          {!habits.live && (
                            <div className="focus-habit">
                              <div className="example-heading">
                                <h2>hábito de exemplo</h2>
                                <span>1 hábito</span>
                              </div>
                              <HabitExample done={done} onChange={setDone} />
                            </div>
                          )}
                        </motion.aside>
                      </div>
                    </LayoutGroup>
                  )}
                </section>
                <section
                  className="clean-page secondary-page"
                  hidden={destination !== 'habits'}
                  inert={destination !== 'habits'}
                  aria-hidden={destination !== 'habits'}
                  aria-labelledby="habits-title"
                >
                  <PageHeading id="habits-title" icon="habits">
                    hábitos
                  </PageHeading>
                  {visited.habits &&
                    (habits.live ? (
                      <Suspense fallback={<p role="status">carregando hábitos…</p>}>
                        <Habits model={habits} onFocus={() => navigate('focus')} />
                      </Suspense>
                    ) : (
                      <div className="habit-route">
                        <h2>hábito de exemplo</h2>
                        <HabitExample done={done} onChange={setDone} />
                      </div>
                    ))}
                </section>
                <section
                  className="clean-page secondary-page"
                  hidden={destination !== 'production'}
                  inert={destination !== 'production'}
                  aria-hidden={destination !== 'production'}
                  aria-labelledby="production-title"
                >
                  <PageHeading id="production-title" icon="production">
                    produção
                  </PageHeading>
                  {visited.production &&
                    (window.krono?.production ? (
                      <Suspense fallback={<p role="status">carregando produção…</p>}>
                        <Production
                          active={destination === 'production' && visible}
                        />
                      </Suspense>
                    ) : (
                      <div className="clean-empty">
                        <PixelIcon name="production" size={36} />
                        <h2>nenhuma sessão registrada</h2>
                        <p>as métricas e o histórico ainda não estão integrados.</p>
                      </div>
                    ))}
                </section>
                <section
                  className="clean-page secondary-page"
                  hidden={destination !== 'backup'}
                  inert={destination !== 'backup'}
                  aria-hidden={destination !== 'backup'}
                  aria-labelledby="backup-page-title"
                >
                  <PageHeading id="backup-page-title" icon="backup">
                    backup
                  </PageHeading>
                  {visited.backup && (
                    <Backup
                      active={destination === 'backup' && visible}
                      review={driveReview}
                    />
                  )}
                </section>
              </main>
            </div>
          </div>
        </div>
        <Suspense fallback={null}>
          <Introduction
            request={introductionRequest}
            reduce={reduce}
            ready={storageStatus === 'ready'}
            visible={visible}
            ambient={appearance.ambient && !reducedEffects && appearance.theme !== 'original'}
            onOpenChange={setIntroductionActive}
          />
        </Suspense>
        <ShellDialog />
        <KronoContextMenu onFocus={() => navigate('focus')} inFocus={destination === 'focus'} />
      </div>
    </MotionConfig>
  );
}
