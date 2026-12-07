import { useDialogDismiss } from '../../design/useDialogDismiss';
import { ProductionDayDialog } from './ProductionDayDialog';
import { KairosCard } from './KairosCard';
import { AppDialog } from '../../design/AppDialog';
import { ProductionCalendar } from './ProductionCalendar';
import { timezoneLabel } from '../../design/timezoneLabel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HistoryDisclosure } from '../../design/HistoryDisclosure';
import { CompactSelect } from '../../design/CompactSelect';
import { DateField } from '../../design/DateField';
import type { GoalView, ProductionDayQuery } from '../../../shared/contracts/production';
import { useProduction, type ProductionModel } from './useProduction';
import { dateLabel, durationLabel, timeLabel } from './format';

const weekdayShort = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function shortWeekday(isoDate: string): string {
  const day = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return weekdayShort[day] ?? '';
}

function GoalEditor({
  view,
  model,
  close: finishClose,
}: {
  view: GoalView;
  model: ProductionModel;
  close: () => void;
}) {
  const { surface, dismiss: close } = useDialogDismiss(finishClose);
  const definition = view.pending ?? view.definition;
  const [none, setNone] = useState(!definition?.targetMs),
    [minutes, setMinutes] = useState(
      (definition?.targetMs ?? (view.cadence === 'daily' ? 60 : 300) * 60_000) / 60_000,
    ),
    [current, setCurrent] = useState(false);
  return (
    <AppDialog
      title={view.cadence === 'daily' ? 'editar meta diária' : 'editar meta semanal'}
      surfaceRef={surface}
      className="goal-dialog"
      onCancel={() => {
        if (!model.saving) close();
      }}
    >
      <form
        className="habit-form production-goal-form"
        aria-label={view.cadence === 'daily' ? 'editar meta diária' : 'editar meta semanal'}
        onSubmit={(event) => {
          event.preventDefault();
          void model.save(view.cadence, none ? null : minutes, current).then((ok) => {
            if (ok) close();
          });
        }}
      >
        <label className="habit-inline">
          <input
            autoFocus
            type="checkbox"
            checked={none}
            disabled={model.saving || model.blocked}
            onChange={(event) => setNone(event.target.checked)}
          />
          sem meta
        </label>
        <label>
          alvo em minutos
          <input
            type="number"
            min={1}
            max={view.cadence === 'daily' ? 1440 : 10080}
            required
            disabled={none || model.saving || model.blocked}
            value={minutes}
            onChange={(event) => setMinutes(Number(event.target.value))}
          />
        </label>
        <p>
          {view.cadence === 'daily'
            ? 'por padrão, a mudança vale a partir de amanhã.'
            : 'por padrão, a mudança vale na próxima segunda-feira.'}
        </p>
        <label className="habit-inline">
          <input
            type="checkbox"
            checked={current}
            disabled={model.saving || model.blocked}
            onChange={(event) => setCurrent(event.target.checked)}
          />
          aplicar a partir de hoje ao período atual. datas anteriores permanecem preservadas.
        </label>
        {model.goalError && (
          <div role="alert">
            {model.goalError}
            {model.blocked && (
              <button
                type="button"
                disabled={model.saving}
                onClick={() => {
                  void model.retry().then((ok) => {
                    if (ok) close();
                  });
                }}
              >
                tentar confirmar novamente
              </button>
            )}
          </div>
        )}
        <div className="habit-actions habit-dialog-actions">
          <button type="button" disabled={model.saving || model.blocked} onClick={close}>
            cancelar
          </button>
          <button type="submit" data-primary="true" disabled={model.saving || model.blocked}>
            salvar meta
          </button>
        </div>
      </form>
    </AppDialog>
  );
}

type ReportView = 'dias' | 'horarios' | 'sessoes' | 'metas';

const reportViews: readonly { command: ReportView; chip: string; label: string }[] = [
  { command: 'dias', chip: './dias', label: 'dias' },
  { command: 'horarios', chip: './horarios', label: 'horários' },
  { command: 'sessoes', chip: './sessoes', label: 'sessões' },
  { command: 'metas', chip: './metas', label: 'metas' },
];

export function Production({ active }: { active: boolean }) {
  const model = useProduction(active),
    value = model.value;
  const [report, setReport] = useState<ReportView>('dias');
  const [command, setCommand] = useState('');
  const [terminalNote, setTerminalNote] = useState<string>('');
  const [terminalError, setTerminalError] = useState(false);
  const [selectedBarDate, setSelectedBarDate] = useState<string | null>(null);
  const [day, setDay] = useState<ProductionDayQuery | null>(null);
  const [editing, setEditing] = useState<'daily' | 'weekly' | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null),
    returnFocus = useRef(false);
  const historyHeading = useRef<HTMLHeadingElement>(null),
    previousPage = useRef(1);

  useEffect(() => {
    if (previousPage.current !== model.pageNumber) {
      previousPage.current = model.pageNumber;
      historyHeading.current?.focus({ preventScroll: true });
    }
  }, [model.pageNumber]);

  useEffect(() => {
    if (!editing && !model.loading && !model.saving && !model.blocked && returnFocus.current) {
      returnFocus.current = false;
      opener.current?.focus();
    }
  }, [editing, model.loading, model.saving, model.blocked]);

  const reportDays = value?.daysData;
  const recent7 = useMemo(() => reportDays?.slice(-7) ?? [], [reportDays]);

  const activeBarDay = useMemo(() => {
    if (!recent7.length) return null;
    if (selectedBarDate) {
      const found = recent7.find((item) => item.date === selectedBarDate);
      if (found) return found;
    }
    return recent7[recent7.length - 1] ?? null;
  }, [recent7, selectedBarDate]);

  const maxRecentMs = useMemo(
    () => Math.max(1, ...recent7.map((item) => item.durationMs)),
    [recent7],
  );

  const close = () => {
    returnFocus.current = true;
    setEditing(null);
  };

  function runTerminalCommand(raw: string) {
    const cleaned = raw
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/^\.\//, '');

    if (!cleaned) return;

    if (cleaned === 'help' || cleaned === 'ajuda' || cleaned === '?') {
      setTerminalError(false);
      setTerminalNote(
        'comandos: dias · horarios · sessoes · metas · 1d · 7d · 30d · 90d · hoje · atualizar',
      );
      setCommand('');
      return;
    }

    if (cleaned === 'hoje') {
      setTerminalError(false);
      setTerminalNote('voltando para hoje');
      model.filter({ days: model.query.days, habitId: model.query.habitId });
      setCommand('');
      return;
    }

    if (cleaned === 'atualizar' || cleaned === 'refresh') {
      setTerminalError(false);
      setTerminalNote('consultando registros locais...');
      void model.refresh();
      setCommand('');
      return;
    }

    const periodMatch = cleaned.match(/^(1|7|30|90|365)d?$/);
    if (periodMatch) {
      const days = Number(periodMatch[1]);
      setTerminalError(false);
      setTerminalNote(`recorte ajustado para ${days === 1 ? 'hoje (1 dia)' : `${days} dias`}`);
      model.filter({ ...model.query, days });
      setCommand('');
      return;
    }

    const aliasMap: Record<string, ReportView> = {
      dias: 'dias',
      dia: 'dias',
      resumo: 'dias',
      horarios: 'horarios',
      horario: 'horarios',
      kairos: 'horarios',
      sessoes: 'sessoes',
      sessao: 'sessoes',
      historico: 'sessoes',
      metas: 'metas',
      meta: 'metas',
    };

    const target = aliasMap[cleaned];
    if (target) {
      setTerminalError(false);
      setTerminalNote('');
      setReport(target);
      setCommand('');
      return;
    }

    setTerminalError(true);
    setTerminalNote(
      `comando não encontrado: "${raw.trim()}". digite help ou use dias, horarios, sessoes, metas, 7d, 30d, hoje.`,
    );
  }

  if (!model.live) return null;
  const controlsBlocked = !!day || !!editing || model.saving || model.blocked;
  const readOnly =
    value &&
    (value.endDate !== value.today ||
      value.habits.find((habit) => habit.id === value.habitId)?.archived);

  return (
    <div
      className="production-route real-habits"
      aria-busy={model.loading}
      data-refresh={model.refreshSequence}
    >
      <div className="production-filters">
        <div className="form-field">
          <span>período</span>
          <CompactSelect
            label="período de produção"
            disabled={controlsBlocked}
            value={String(model.query.days)}
            onChange={(val) => model.filter({ ...model.query, days: Number(val) })}
            options={[
              { value: '1', label: 'hoje / um dia' },
              ...[7, 30, 90, 365].map((days) => ({ value: String(days), label: `${days} dias` })),
            ]}
          />
        </div>
        <div className="form-field">
          <span>até</span>
          <DateField
            label="data final de produção"
            disabled={controlsBlocked || !model.today}
            today={model.today}
            max={model.today}
            value={model.query.endDate ?? model.today}
            onChange={(date) => model.filter({ ...model.query, endDate: date })}
          />
        </div>
        <div className="form-field">
          <span>recorte</span>
          <CompactSelect
            label="hábito em produção"
            disabled={controlsBlocked}
            value={model.query.habitId ?? ''}
            onChange={(val) => model.filter({ ...model.query, habitId: val || null })}
            options={[
              { value: '', label: 'todos os focos' },
              ...model.options.map((habit) => ({
                value: habit.id,
                label: `${habit.name}${habit.archived ? ' (arquivado)' : ''}`,
              })),
            ]}
          />
        </div>
        <button
          disabled={model.loading || controlsBlocked}
          onClick={() => model.filter({ days: model.query.days, habitId: model.query.habitId })}
        >
          voltar a hoje
        </button>
        <button
          disabled={model.loading || controlsBlocked}
          onClick={() => {
            void model.refresh();
          }}
        >
          atualizar
        </button>
      </div>

      {model.error && (
        <div className="focus-message" role="alert">
          {model.error}
        </div>
      )}
      {model.updateAvailable && (
        <p role="status" className="habit-caption">
          há mudanças para consultar. use atualizar para abrir uma nova lista.
        </p>
      )}
      {model.loading && (
        <p role="status" className="habit-caption">
          consultando registros locais…
        </p>
      )}

      {value && (
        <>
          <dl className="production-kpi-grid" aria-label="resumo de produção">
            <div className="production-kpi-card" data-accent="green">
              <dt>foco concluído ({model.query.days === 1 ? 'hoje' : `${model.query.days}d`})</dt>
              <dd>{durationLabel(value.metrics.eligibleMs)}</dd>
            </div>
            <div className="production-kpi-card">
              <dt>sessões concluídas</dt>
              <dd>
                {value.metrics.sessions} {value.metrics.sessions === 1 ? 'bloco' : 'blocos'}
              </dd>
            </div>
            <div className="production-kpi-card">
              <dt>{value.streaks ? 'ritmo recente' : 'média por dia'}</dt>
              <dd>
                {value.streaks
                  ? `${value.streaks.currentDays} ${value.streaks.currentDays === 1 ? 'dia seguido' : 'dias seguidos'}`
                  : durationLabel(value.metrics.averagePerDayMs)}
              </dd>
            </div>
            <div className="production-kpi-card">
              <dt>média por dia com foco</dt>
              <dd data-empty={value.metrics.averagePerActiveDayMs === null}>
                {value.metrics.averagePerActiveDayMs === null
                  ? 'sem registro'
                  : durationLabel(value.metrics.averagePerActiveDayMs)}
              </dd>
            </div>
          </dl>

          <section className="production-terminal" aria-label="navegação por terminal">
            <div className="production-terminal-bar">
              <span className="production-terminal-title">producao.sh</span>
              <span className="production-terminal-range">
                {dateLabel(value.startDate)} a {dateLabel(value.endDate)}
                {value.endDate === value.today ? ' · hoje em andamento' : ''}
              </span>
            </div>

            <div className="production-terminal-chips" role="toolbar" aria-label="atalhos de comando">
              {reportViews.map(({ command: name, chip }) => (
                <button
                  key={name}
                  type="button"
                  className="terminal-chip"
                  aria-pressed={report === name}
                  onClick={() => {
                    setTerminalError(false);
                    setTerminalNote('');
                    setReport(name);
                  }}
                >
                  {chip}
                </button>
              ))}
              <span className="terminal-chip-sep" aria-hidden="true">
                |
              </span>
              {[7, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  className="terminal-chip terminal-chip-filter"
                  aria-pressed={model.query.days === d}
                  disabled={controlsBlocked}
                  onClick={() => runTerminalCommand(`${d}d`)}
                >
                  {d}d
                </button>
              ))}
              <button
                type="button"
                className="terminal-chip terminal-chip-filter"
                disabled={controlsBlocked}
                onClick={() => runTerminalCommand('hoje')}
              >
                hoje
              </button>
              <button
                type="button"
                className="terminal-chip terminal-chip-filter"
                onClick={() => runTerminalCommand('help')}
              >
                help
              </button>
            </div>

            <form
              className="production-terminal-prompt"
              onSubmit={(event) => {
                event.preventDefault();
                runTerminalCommand(command);
              }}
            >
              <label>
                <span className="terminal-ps1" aria-hidden="true">
                  krono@producao:~$
                </span>
                <input
                  aria-label="comando de produção"
                  value={command}
                  placeholder="digite dias, horarios, sessoes, metas, 7d, 30d ou help..."
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => {
                    setCommand(event.target.value);
                    if (terminalError) setTerminalError(false);
                  }}
                />
              </label>
              <button type="submit">executar</button>
            </form>

            <p
              className="production-terminal-output"
              data-error={terminalError || undefined}
              key={`${report}-${terminalNote}`}
              role="status"
            >
              &gt; {terminalNote || `./${report} · ${value.metrics.sessions} sessões · ${durationLabel(value.metrics.eligibleMs)}`}
            </p>
          </section>

          {report === 'dias' && (
            <div className="production-stage">
              <div className="production-charts-grid">
                <div className="production-left-stack">
                  <section className="production-panel production-bars-panel" aria-label="últimos 7 dias">
                    <header className="production-panel-head">
                      <h2>últimos 7 dias (clique na barra)</h2>
                      <span>{durationLabel(recent7.reduce((sum, item) => sum + item.durationMs, 0))}</span>
                    </header>
                    <ol className="production-bars-chart">
                      {recent7.map((item) => {
                        const pct = item.durationMs
                          ? Math.max(12, Math.round((item.durationMs / maxRecentMs) * 100))
                          : 0;
                        const isSelected = activeBarDay?.date === item.date;
                        const isToday = item.date === value.today;
                        return (
                          <li key={item.date}>
                            <button
                              type="button"
                              className="production-bar-btn"
                              data-selected={isSelected || undefined}
                              data-today={isToday || undefined}
                              data-empty={!item.durationMs || undefined}
                              onClick={() => setSelectedBarDate(item.date)}
                              onDoubleClick={() =>
                                setDay({ date: item.date, habitId: value.habitId, ceiling: value.ceiling })
                              }
                              aria-pressed={isSelected}
                              aria-label={`${dateLabel(item.date)}: ${durationLabel(item.durationMs)}`}
                              title={`${dateLabel(item.date)} · ${durationLabel(item.durationMs)}`}
                            >
                              <span className="production-bar-track" aria-hidden="true">
                                <i style={{ height: `${pct}%` }} />
                              </span>
                              <span className="production-bar-day">
                                {shortWeekday(item.date)}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </section>

                  {activeBarDay && (
                    <section className="production-panel production-day-log-card" aria-label="resumo do dia selecionado">
                      <div className="production-day-log-head">
                        <span className="production-day-log-tag">:: dia selecionado</span>
                        <span className="production-day-log-date">
                          {activeBarDay.date === value.today ? 'hoje' : dateLabel(activeBarDay.date)}
                        </span>
                      </div>
                      <div className="production-day-log-main">
                        <p>
                          <strong>{durationLabel(activeBarDay.durationMs)}</strong>{' '}
                          <span>
                            {activeBarDay.durationMs > 0
                              ? 'de foco registrado neste dia.'
                              : 'nenhum foco concluído neste dia.'}
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setDay({
                              date: activeBarDay.date,
                              habitId: value.habitId,
                              ceiling: value.ceiling,
                            })
                          }
                        >
                          inspecionar dia
                        </button>
                      </div>
                      <dl className="production-week-mini">
                        <div>
                          <dt>pico 7d</dt>
                          <dd>{durationLabel(Math.max(0, ...recent7.map((item) => item.durationMs)))}</dd>
                        </div>
                        <div>
                          <dt>média/dia</dt>
                          <dd>
                            {durationLabel(
                              recent7.length
                                ? Math.round(
                                    recent7.reduce((sum, item) => sum + item.durationMs, 0) /
                                      recent7.length,
                                  )
                                : 0,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>dias ativos</dt>
                          <dd>
                            {recent7.filter((item) => item.durationMs > 0).length}/{recent7.length || 7}
                          </dd>
                        </div>
                      </dl>
                    </section>
                  )}
                </div>

                <div className="production-panel production-heatmap-panel">
                  <ProductionCalendar
                    days={value.daysData}
                    selectedDate={activeBarDay?.date}
                    onDay={(date) => {
                      setSelectedBarDate(date);
                      setDay({ date, habitId: value.habitId, ceiling: value.ceiling });
                    }}
                  />
                </div>
              </div>

              <div className="production-insights">
                <HistoryDisclosure title="sobre estes totais" icon="info">
                  {() => (
                    <dl className="totals-explainer-grid">
                      <div className="totals-explainer-item">
                        <dt>
                          <span>regra de contagem</span>
                          <span className="totals-explainer-badge">sessões concluídas</span>
                        </dt>
                        <dd>
                          soma apenas ciclos de foco concluídos. pausas e tempo offline não entram
                          nos totais.
                        </dd>
                      </div>
                      <div className="totals-explainer-item">
                        <dt>
                          <span>tempo interrompido</span>
                          <span className="totals-explainer-badge" data-tone="muted">
                            {durationLabel(value.metrics.interruptedMs)}
                          </span>
                        </dt>
                        <dd>registrado separadamente e não incluído em foco concluído.</dd>
                      </div>
                      <div className="totals-explainer-item">
                        <dt>
                          <span>comparativo do período</span>
                          <span className="totals-explainer-badge">
                            {value.previous.days
                              ? `${value.previous.days} ${value.previous.days === 1 ? 'dia' : 'dias'}`
                              : 'em formação'}
                          </span>
                        </dt>
                        <dd>
                          {value.previous.days
                            ? `atual: ${durationLabel(value.previous.currentMs)} · período anterior: ${durationLabel(value.previous.previousMs)}.`
                            : 'comparação disponível após encerrar o primeiro dia completo.'}
                        </dd>
                      </div>
                      <div className="totals-explainer-item">
                        <dt>
                          <span>fuso horário</span>
                          <span className="totals-explainer-badge" data-tone="gold">
                            {timezoneLabel(value.timezone)}
                          </span>
                        </dt>
                        <dd>as datas originais de cada registro permanecem preservadas.</dd>
                      </div>
                    </dl>
                  )}
                </HistoryDisclosure>
              </div>
            </div>
          )}

          {report === 'horarios' && (
            <div className="production-stage">
              {value.kairos ? (
                <KairosCard kairos={value.kairos} streaks={value.streaks} />
              ) : (
                <p className="habit-caption">sem dados horários neste período.</p>
              )}
            </div>
          )}

          {report === 'metas' && (
            <div className="production-stage">
              <div className="production-goals" aria-label="metas de foco">
                {[value.goals.daily, value.goals.weekly].map((goal) => (
                  <article
                    key={goal.cadence}
                    className="production-goal"
                    data-unset={!goal.definition?.targetMs}
                    aria-label={goal.cadence === 'daily' ? 'meta diária' : 'meta semanal'}
                  >
                    <div
                      className="production-ring"
                      aria-hidden="true"
                      style={
                        {
                          '--goal-ring-pct': goal.ringPercent,
                        } as import('react').CSSProperties
                      }
                    >
                      <i />
                    </div>
                    <div>
                      <h2>{goal.cadence === 'daily' ? 'meta diária' : 'meta semanal'}</h2>
                      <p>
                        {goal.definition?.targetMs
                          ? `${durationLabel(goal.actualMs)} / ${durationLabel(goal.definition.targetMs)} · ${goal.percent!.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
                          : 'sem meta'}
                      </p>
                      <small>
                        {dateLabel(goal.startDate)} a {dateLabel(goal.endDate)}
                        {goal.definition ? ` · ${timezoneLabel(goal.definition.timezone)}` : ''}
                      </small>
                      {goal.pending && (
                        <p className="habit-caption">
                          a partir de {dateLabel(goal.pending.effectiveDate)}:{' '}
                          {goal.pending.targetMs
                            ? durationLabel(goal.pending.targetMs)
                            : 'sem meta'}
                        </p>
                      )}
                      <button
                        className="goal-edit-action"
                        disabled={!!readOnly || model.loading || controlsBlocked}
                        onClick={(event) => {
                          opener.current = event.currentTarget;
                          setEditing(goal.cadence);
                        }}
                      >
                        editar {goal.cadence === 'daily' ? 'meta diária' : 'meta semanal'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {readOnly && (
                <p className="habit-caption">
                  metas de datas passadas ou de hábitos arquivados são somente leitura.
                </p>
              )}
            </div>
          )}

          {editing && (
            <GoalEditor key={editing} view={value.goals[editing]} model={model} close={close} />
          )}
          {day && active && <ProductionDayDialog query={day} close={() => setDay(null)} />}

          {report === 'sessoes' && (
            <section className="production-history production-stage" aria-label="histórico de sessões">
              <h2 ref={historyHeading} tabIndex={-1}>
                histórico de sessões
              </h2>
              {!value.history.length ? (
                <p>nenhuma sessão de foco neste período.</p>
              ) : (
                <ul>
                  {value.history.map((session) => (
                    <li key={session.id}>
                      <div>
                        <time dateTime={new Date(session.completedUtcMs).toISOString()}>
                          {dateLabel(session.completionDate)} ·{' '}
                          {timeLabel(session.completedUtcMs, session.timezone)}
                        </time>
                        <strong>
                          {session.phase === 'free' ? 'livre' : 'foco'} ·{' '}
                          {session.outcome === 'completed' ? 'concluído' : 'interrompido'}
                        </strong>
                        {session.intention && (
                          <span className="session-intention">“{session.intention}”</span>
                        )}
                        <small>
                          {session.habitName ?? 'sem vínculo'} · {timezoneLabel(session.timezone)}
                        </small>
                      </div>
                      <span>
                        {durationLabel(
                          session.outcome === 'completed' ? session.eligibleMs : session.activeMs,
                        )}
                        {session.outcome === 'interrupted' ? ' · sem crédito' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {(model.pageNumber > 1 || value.nextCursor) && (
                <nav className="session-pagination" aria-label="paginação do histórico">
                  <button
                    disabled={model.loading || model.pageNumber === 1 || controlsBlocked}
                    onClick={() => {
                      void model.page(true);
                    }}
                  >
                    página anterior
                  </button>
                  <span>página {model.pageNumber}</span>
                  <button
                    disabled={model.loading || !value.nextCursor || controlsBlocked}
                    onClick={() => {
                      void model.page(false);
                    }}
                  >
                    próxima página
                  </button>
                </nav>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
