import { useDialogDismiss, useSurfaceDismiss } from '../../design/useDialogDismiss';
import { lazy, Suspense, useRef, useState } from 'react';
import { Sprout, X, Maximize2, PanelRight } from 'lucide-react';
import { gardenChapters, gardenProgress } from '../../../shared/domain/garden';
import { useContentMotion } from '../../design/useContentMotion';
import { AppDialog } from '../../design/AppDialog';
import { usePageVisibility } from '../../study/usePageVisibility';
import { useDesktop } from '../settings/useDesktop';
import { durationLabel } from '../production/format';
import { useGarden } from './useGarden';
import { gardenRestoration } from '../../../shared/domain/garden-restoration';
import { GardenDiscoveries } from './GardenDiscoveries';
import { gardenLife } from '../../../shared/domain/garden-life';
import { GardenJournal } from './GardenJournal';
import { CompactSelect } from '../../design/CompactSelect';
import type { GardenWeather } from './garden-motion';
const GardenCanvas = lazy(() =>
  import('./GardenCanvas').then((module) => ({ default: module.GardenCanvas })),
);
export function Garden({ available, reduce }: { available: boolean; reduce: boolean }) {
  const desktop = useDesktop(),
    visible = usePageVisibility();
  const [journalOpen, setJournalOpen] = useState(false);
  const journalToggle = useRef<HTMLButtonElement>(null);
  const closeJournal = () => {
    setJournalOpen(false);
    journalToggle.current?.focus();
  };
  const journalExit = useSurfaceDismiss<HTMLElement>(closeJournal);
  const [weather, setWeather] = useState<GardenWeather>('clear');
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false),
    [help, setHelp] = useState(false),
    [visited, setVisited] = useState<string | null>(null),
    [paused, setPaused] = useState(false);
  const [wasAvailable, setWasAvailable] = useState(available);
  if (wasAvailable !== available) {
    setWasAvailable(available);
    if (!available) setOpen(false);
  }
  const introduced = desktop.value?.preferences.garden?.introductionSeen === true;
  const introduction = help || !introduced;
  const preferences = desktop.value?.preferences.garden;
  const enabled = preferences?.enabled ?? preferences?.introductionSeen ?? false;
  const model = useGarden(available && enabled && visible);
  const progress = model.value ? gardenProgress(model.value.eligibleMs) : null;
  const chapter = progress?.unlocked.find((chapter) => chapter.id === visited) ?? progress?.chapter;
  const chapterRoman = ['I', 'II', 'III', 'IV'][
    Math.max(
      0,
      gardenChapters.findIndex((item) => item.id === (progress?.chapter.id ?? 'garden')),
    )
  ];
  const restoration =
    model.value && chapter ? gardenRestoration(model.value.eligibleMs, chapter.id) : null;
  const stage = restoration?.stage ?? 0;
  const life = model.value && chapter ? gardenLife(model.value.eligibleMs, chapter.id) : null;
  const bodyMotion = useContentMotion<HTMLDivElement>(
    introduction ? 'introduction' : 'scene',
    reduce || !visible || !open,
  );
  const headingMotion = useContentMotion<HTMLDivElement>(
    chapter?.id ?? 'loading',
    reduce || !visible || !open,
  );
  const lifeMotion = useContentMotion<HTMLElement>(
    `${life?.next?.id ?? 'complete'}`,
    reduce || !visible || paused || !open,
  );
  const close = () => {
    setOpen(false);
    setHelp(false);
  };
  const exit = useDialogDismiss(close);
  if (!available || !enabled || !window.krono?.production) return null;
  return (
    <section className="garden-entry" aria-label="Jardim de foco">
      <div className="garden-entry-copy">
        <Sprout size={24} aria-hidden="true" />
        <div>
          <div className="sanctuary-entry-heading">
            <h2>Jardim de foco</h2>
            {progress && (
              <span className="sanctuary-chapter-pill">
                Cap. {chapterRoman} · {progress.chapter.name} · Nv. {progress.level}
              </span>
            )}
          </div>
          <p>
            {progress
              ? `${progress.minutes.toLocaleString('pt-BR')} XP acumulados · Suas sessões concluídas restauram os quatro capítulos.`
              : 'Suas sessões concluídas restauram o jardim, o pátio, a biblioteca e o observatório.'}
          </p>
          {progress && (
            <div className="sanctuary-mini-track" aria-hidden="true">
              <i style={{ width: `${Math.max(4, Math.round(progress.fraction * 100))}%` }} />
            </div>
          )}
        </div>
      </div>
      <button
        className="garden-launch"
        disabled={!desktop.value}
        onClick={() => {
          setHelp(false);
          setOpen(true);
        }}
      >
        <Sprout size={16} aria-hidden="true" />
        Abrir jardim
      </button>
      {open && (
        <AppDialog
          title="Jardim de foco"
          className="garden-dialog"
          surfaceRef={exit.surface}
          onCancel={exit.dismiss}
        >
          <button className="garden-close" aria-label="Fechar jardim" onClick={exit.dismiss}>
            <X size={18} aria-hidden="true" />
          </button>
          <div ref={bodyMotion} className="garden-body">
            {introduction ? (
              <div className="garden-introduction">
                <h3>Seu tempo de estudo faz o jardim crescer</h3>
                <p>
                  Cada minuto de foco concluído vale 1 XP. Seu progresso fica guardado mesmo quando
                  você passa um tempo sem estudar.
                </p>
                <details open={help || undefined}>
                  <summary className="detail-trigger">Como funciona</summary>
                  <p>
                    Enquanto você estuda, o guardião planta, cuida das colunas e organiza os
                    instrumentos. Ao concluir a sessão, o tempo registrado faz o lugar evoluir.
                  </p>
                  <p>
                    Cada minuto de foco concluído vale 1 XP. Os focos que você já registrou no Krono
                    também entram na conta. Pausas, sessões interrompidas e tempo com o aplicativo
                    fechado não rendem experiência.
                  </p>
                  <p>
                    O caderno reúne 12 descobertas: visitantes, espécies e instrumentos clássicos.
                    Eles chegam com o foco concluído, sem coleta por cliques. As primeiras mudas
                    aparecem após 25 minutos concluídos. Pode passar um tempo sem usar: nada murcha
                    e você não perde o que construiu.
                  </p>
                  <h4>Os quatro capítulos do jardim</h4>
                  <ol className="garden-chapter-guide">
                    {gardenChapters.map((chapter) => (
                      <li key={chapter.id}>
                        <div>
                          <strong>{chapter.name}</strong>
                          <span>
                            {chapter.minutes
                              ? `${durationLabel(chapter.minutes * 60_000)} acumulados`
                              : 'Disponível desde o início'}
                          </span>
                        </div>
                        <p>{chapter.description}</p>
                      </li>
                    ))}
                  </ol>
                  <p>
                    Depois de terminar o observatório, seu nível continua subindo e novas cartas
                    celestes se alternam a cada 10 horas adicionais. Os cenários continuam sendo
                    esses quatro capítulos.
                  </p>
                </details>
                {desktop.error && <p role="alert">{desktop.error}</p>}
                <div className="dialog-actions">
                  <button data-dialog-cancel onClick={exit.dismiss}>
                    Agora não
                  </button>
                  <button
                    data-primary="true"
                    disabled={desktop.busy}
                    onClick={() => {
                      if (introduced) setHelp(false);
                      else
                        void desktop
                          .update({ garden: { version: 1, introductionSeen: true, enabled: true } })
                          .then((ok) => {
                            if (ok) setHelp(false);
                          });
                    }}
                  >
                    {desktop.busy ? 'Salvando…' : 'Entrar no jardim'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {model.error ? (
                  <div className="garden-error" role="alert">
                    <p>{model.error}</p>
                    <button
                      onClick={() => {
                        void model.refresh();
                      }}
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : !progress || !chapter ? (
                  <p role="status">Abrindo seu jardim…</p>
                ) : (
                  <>
                    <div className="garden-content-grid" data-expanded={expanded}>
                      <div className="garden-landscape">
                        <div
                          className="garden-scene-toolbar"
                          role="group"
                          aria-label="Ferramentas do cenário"
                        >
                          <div className="garden-weather-control">
                            <span>Ambiente</span>
                            <CompactSelect
                              label="Ambiente ilustrado"
                              value={weather}
                              onChange={(value) => setWeather(value as GardenWeather)}
                              options={[
                                { value: 'clear', label: 'Natural' },
                                { value: 'breeze', label: 'Brisa' },
                                { value: 'rain', label: 'Chuva leve' },
                              ]}
                            />
                          </div>
                          <button
                            aria-pressed={expanded}
                            onClick={() => setExpanded((value) => !value)}
                          >
                            {expanded ? (
                              <PanelRight size={14} aria-hidden="true" />
                            ) : (
                              <Maximize2 size={14} aria-hidden="true" />
                            )}
                            {expanded ? 'Ver marcos' : 'Ampliar cenário'}
                          </button>
                        </div>
                        <Suspense fallback={<p role="status">Preparando o cenário…</p>}>
                          <GardenCanvas
                            chapter={chapter.id}
                            stage={stage}
                            detail={restoration?.detail ?? 0}
                            study={restoration?.study ?? 0}
                            weather={weather}
                            life={life?.localCount ?? 0}
                            working={model.working}
                            animate={visible && !reduce && !paused && !journalOpen}
                          />
                        </Suspense>
                        <div ref={headingMotion} className="garden-heading">
                          <h3>{chapter.name}</h3>
                          <span>
                            Nível {progress.level} · {progress.minutes.toLocaleString('pt-BR')} XP
                          </span>
                        </div>
                        <p className="garden-restoration-summary">
                          {restoration?.completed.length ?? 0} marcos restaurados neste capítulo
                        </p>
                        <div
                          className="garden-chapters"
                          role="group"
                          aria-label="Visitar capítulos"
                        >
                          {gardenChapters.map((item, idx) => {
                            const numerals = ['I', 'II', 'III', 'IV'] as const;
                            const numeral = numerals[idx] ?? String(idx + 1);
                            const unlocked = progress.unlocked.some(
                              (unlockedChapter) => unlockedChapter.id === item.id,
                            );
                            const active = chapter.id === item.id;
                            return (
                              <button
                                key={item.id}
                                disabled={!unlocked}
                                aria-pressed={active}
                                onClick={() => setVisited(item.id)}
                              >
                                <span className="garden-chapter-title">{item.name}</span>
                                <small className="garden-chapter-sub">
                                  {active
                                    ? `Cap. ${numeral} · Atual`
                                    : unlocked
                                      ? `Cap. ${numeral} · Liberado`
                                      : `Cap. ${numeral} · ${durationLabel(item.minutes * 60_000)}`}
                                </small>
                              </button>
                            );
                          })}
                        </div>
                        <p className="garden-work-state">
                          {model.working
                            ? 'Foco em andamento. O personagem está cuidando do lugar.'
                            : 'O jardim está em descanso. Continue quando quiser iniciar outro foco.'}
                        </p>
                      </div>
                      <div className="garden-restoration-panel" hidden={expanded}>
                        <GardenDiscoveries
                          eligibleMs={model.value!.eligibleMs}
                          chapter={chapter.id}
                          reduce={reduce || !visible || paused || expanded}
                        />
                      </div>
                    </div>
                    <div className="garden-progress-label">
                      <span>
                        {progress.complete
                          ? 'Capítulos disponíveis concluídos'
                          : progress.chapter.id === 'observatory'
                            ? 'Restaurando o observatório'
                            : `Próximo capítulo: ${gardenChapters[progress.unlocked.length]!.name}`}
                      </span>
                      <span>
                        {progress.complete
                          ? 'O nível continua crescendo'
                          : `Faltam ${durationLabel(progress.remainingMinutes * 60_000)}`}
                      </span>
                    </div>
                    <div
                      className="garden-track"
                      role="progressbar"
                      aria-label="Restauração do capítulo atual"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(progress.fraction * 100)}
                    >
                      <i style={{ width: `${progress.fraction * 100}%` }} />
                    </div>
                    {life && (
                      <section
                        ref={lifeMotion}
                        className="garden-life-next"
                        aria-label="Próxima descoberta"
                      >
                        <div>
                          <span>Vida no cenário · {life.total} de 12</span>
                          <strong>
                            {life.next
                              ? life.next.name
                              : 'Todas as descobertas disponíveis chegaram'}
                          </strong>
                        </div>
                        <span>
                          {life.next
                            ? `Faltam ${durationLabel(life.remainingMs)}`
                            : 'Seu nível continua crescendo'}
                        </span>
                        <button
                          ref={journalToggle}
                          className="garden-journal-toggle"
                          aria-expanded={journalOpen}
                          onClick={() =>
                            journalOpen ? journalExit.dismiss() : setJournalOpen(true)
                          }
                        >
                          {journalOpen ? 'Fechar caderno' : 'Caderno do jardim'}
                        </button>
                        <progress
                          max={1}
                          value={life.fraction}
                          aria-label="Progresso da próxima descoberta"
                        />
                      </section>
                    )}
                    {journalOpen && model.value && (
                      <GardenJournal
                        eligibleMs={model.value.eligibleMs}
                        chapter={chapter.id}
                        surfaceRef={journalExit.surface}
                        onClose={journalExit.dismiss}
                      />
                    )}
                  </>
                )}
              </>
            )}
          </div>
          {!introduction && (
            <div className="garden-footer">
              <button onClick={() => setHelp(true)}>Como funciona</button>
              <button
                disabled={reduce}
                aria-pressed={paused || reduce}
                onClick={() => setPaused((value) => !value)}
              >
                {reduce ? 'Movimento reduzido' : paused ? 'Retomar animação' : 'Pausar animação'}
              </button>
              <button data-primary="true" onClick={exit.dismiss}>
                Voltar ao Krono
              </button>
            </div>
          )}
        </AppDialog>
      )}
    </section>
  );
}
