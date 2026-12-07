import { useDialogDismiss } from '../../design/useDialogDismiss';
import { AppDialog } from '../../design/AppDialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { horologyMotion } from '../../design/motion';
import { PixelIcon } from '../../design/PixelIcons';
import { DateField } from '../../design/DateField';
import { HabitGlyph, HabitIconPicker } from '../../design/HabitIconPicker';
import type { HabitIconId } from '../../../shared/contracts/habit-icon';
import { HistoryDisclosure } from '../../design/HistoryDisclosure';
import { CompactSelect } from '../../design/CompactSelect';
import type { Frequency, HabitInput, HabitView } from '../../../shared/contracts/habits';
import { useDesktop } from '../settings/useDesktop';
import { orderedHabits, moveHabit } from '../../../shared/domain/habit-order';
import type { HabitsModel } from './useHabits';
import { habitDashboard, timeHabitProgress } from '../../../shared/domain/habit-dashboard';

const dateLabel = (value: string) => value.split('-').reverse().join('/');
const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const states = {
  completed: 'concluído',
  pending: 'pendente hoje',
  missed: 'não concluído',
  rest: 'descanso',
  future: 'futuro',
  'not-applicable': 'não aplicável',
};
const frequencyName = (frequency: Frequency) =>
  frequency.kind === 'daily'
    ? 'diário'
    : frequency.kind === 'weekdays'
      ? 'dias úteis'
      : frequency.kind === 'alternate'
        ? 'dia sim, dia não'
        : frequency.days.map((day) => weekdays[day]).join(', ');

function HabitRecovery({ model, onRecovered }: { model: HabitsModel; onRecovered: () => void }) {
  if (!model.error) return null;
  return (
    <div className="focus-message habit-recovery" role="alert">
      <p>{model.error}</p>
      <button
        type="button"
        disabled={model.busy}
        onClick={() => {
          if (model.blocked)
            void model.retry().then((ok) => {
              if (ok) onRecovered();
            });
          else void model.refresh();
        }}
      >
        tentar novamente
      </button>
    </div>
  );
}

function HabitForm({
  habit,
  today,
  model,
  close,
}: {
  habit: HabitView | null;
  today: string;
  model: HabitsModel;
  close: () => void;
}) {
  const editableFrequency = habit?.nextFrequency ?? habit?.frequency;
  const localToday = habit?.today.date ?? today;
  const [name, setName] = useState(habit?.name ?? ''),
    [kind, setKind] = useState<'action' | 'time'>(habit?.kind ?? 'action');
  const [frequency, setFrequency] = useState<Frequency['kind']>(editableFrequency?.kind ?? 'daily');
  const [days, setDays] = useState(
    editableFrequency?.kind === 'specific' ? editableFrequency.days : [1, 2, 3, 4, 5],
  );
  const [anchor, setAnchor] = useState(
    editableFrequency?.kind === 'alternate' ? editableFrequency.anchor : localToday,
  );
  const [minutes, setMinutes] = useState(habit?.nextTargetMinutes ?? habit?.targetMinutes ?? 25),
    [applyToday, setApplyToday] = useState(false);
  const [validation, setValidation] = useState('');
  const [icon, setIcon] = useState<HabitIconId | undefined>(habit?.icon);
  const id = useRef(habit?.id ?? crypto.randomUUID());
  async function save(event: React.SubmitEvent) {
    event.preventDefault();
    if (frequency === 'specific' && !days.length) {
      setValidation('escolha pelo menos um dia.');
      return;
    }
    const input: HabitInput = {
      name,
      kind,
      icon: icon ?? (kind === 'time' ? 'timer' : 'book'),
      targetMinutes: minutes,
      frequency:
        frequency === 'specific'
          ? { kind: frequency, days }
          : frequency === 'alternate'
            ? { kind: frequency, anchor }
            : { kind: frequency },
    };
    if (await model.send(habit ? 'edit' : 'create', id.current, { input, applyToday })) close();
  }
  return (
    <form
      className="habit-form"
      aria-label={habit ? 'editar hábito' : 'criar hábito'}
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <div className="habit-name-row">
        <HabitIconPicker
          value={icon ?? (kind === 'time' ? 'timer' : 'book')}
          onChange={setIcon}
          disabled={model.busy || model.blocked}
        />
        <label className="habit-name-field">
          <span className="habit-field-label">nome</span>
          <input
            autoFocus
            required
            maxLength={80}
            placeholder="ex: ler 20 páginas, revisar anotações"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </div>
      <div className="habit-form-grid">
        <div className="form-field">
          <span className="habit-field-label">tipo</span>
          <CompactSelect
            label="tipo"
            value={kind}
            disabled={!!habit || model.busy}
            onChange={(value) => setKind(value as 'action' | 'time')}
            options={[
              { value: 'action', label: 'ação · conclusão manual' },
              { value: 'time', label: 'tempo · focos concluídos' },
            ]}
          />
        </div>
        <div className="form-field">
          <span className="habit-field-label">frequência</span>
          <CompactSelect
            label="frequência"
            value={frequency}
            disabled={model.busy}
            onChange={(value) => setFrequency(value as Frequency['kind'])}
            options={[
              { value: 'daily', label: 'diário' },
              { value: 'weekdays', label: 'dias úteis' },
              { value: 'specific', label: 'dias específicos' },
              { value: 'alternate', label: 'dia sim, dia não' },
            ]}
          />
        </div>
      </div>
      {frequency === 'specific' && (
        <fieldset>
          <legend>dias previstos</legend>
          {weekdays.map((day, index) => (
            <label key={day}>
              <input
                type="checkbox"
                checked={days.includes(index)}
                onChange={(event) =>
                  setDays(
                    event.target.checked
                      ? [...days, index].sort()
                      : days.filter((value) => value !== index),
                  )
                }
              />
              {day}
            </label>
          ))}
        </fieldset>
      )}
      {frequency === 'alternate' && (
        <div className="form-field">
          <span>data âncora (dia ativo)</span>
          <DateField
            label="data âncora (dia ativo)"
            value={anchor}
            today={localToday}
            disabled={model.busy || model.blocked}
            onChange={setAnchor}
          />
        </div>
      )}
      {kind === 'time' && (
        <label>
          meta por ocorrência (minutos)
          <input
            type="number"
            required
            min={1}
            max={480}
            value={minutes}
            onChange={(event) => setMinutes(Number(event.target.value))}
          />
        </label>
      )}
      {habit && (
        <>
          <p>nome e ícone mudam agora. frequência e meta valem a partir de amanhã.</p>
          <label className="habit-inline">
            <input
              type="checkbox"
              checked={applyToday}
              onChange={(event) => setApplyToday(event.target.checked)}
            />
            aplicar frequência e meta hoje; recalcular a ocorrência de hoje.
          </label>
        </>
      )}
      {validation && <p role="alert">{validation}</p>}
      <HabitRecovery model={model} onRecovered={close} />
      <div className="habit-actions habit-dialog-actions">
        <button type="button" disabled={model.busy || model.blocked} onClick={close}>
          cancelar
        </button>
        <button type="submit" data-primary="true" disabled={model.busy || model.blocked}>
          salvar hábito
        </button>
      </div>
    </form>
  );
}

export function Habits({ model, onFocus }: { model: HabitsModel; onFocus: () => void }) {
  const [editing, setEditing] = useState<HabitView | null | undefined>(),
    [archived, setArchived] = useState(false);
  const [compact, setCompact] = useState(() => {
    try {
      return localStorage.getItem('krono.habits.compact') === 'true';
    } catch {
      return false;
    }
  });
  const desktop = useDesktop();
  const [organizing, setOrganizing] = useState(false),
    [filter, setFilter] = useState('all'),
    [kindFilter, setKindFilter] = useState('all'),
    [announcement, setAnnouncement] = useState('');
  const [search, setSearch] = useState(''),
    [limit, setLimit] = useState(20);
  const grid = useRef<HTMLDivElement>(null),
    previousLimit = useRef(20);
  useEffect(() => {
    if (limit > previousLimit.current)
      (grid.current?.children[previousLimit.current] as HTMLElement | undefined)?.focus();
    previousLimit.current = limit;
  }, [limit]);
  const [deleting, setDeleting] = useState(false),
    [confirmedDelete, setConfirmedDelete] = useState(false);
  const [confirm, setConfirm] = useState<HabitView | null>(null),
    opener = useRef<HTMLButtonElement | null>(null);
  const newButton = useRef<HTMLButtonElement>(null),
    returnFocus = useRef(false);
  useEffect(() => {
    if (returnFocus.current && editing === undefined && !confirm) {
      returnFocus.current = false;
      (opener.current?.isConnected ? opener.current : newButton.current)?.focus();
    }
  }, [editing, confirm]);
  const editorExit = useDialogDismiss(() => {
    returnFocus.current = true;
    setEditing(undefined);
  });
  const close = editorExit.dismiss;
  const confirmationExit = useDialogDismiss(() => {
    returnFocus.current = true;
    setConfirm(null);
  });
  const normalized = search
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
  const todaySummary = useMemo(
    () => habitDashboard(model.value?.habits ?? []),
    [model.value?.habits],
  );
  const ordered = useMemo(
    () => orderedHabits(model.value?.habits ?? [], desktop.value?.preferences.habitOrder),
    [model.value?.habits, desktop.value?.preferences.habitOrder],
  );
  const matching = useMemo(
    () =>
      ordered.filter(
        (habit) =>
          (filter === 'all' || (!habit.archived && habit.today.status === filter)) &&
          (archived || !habit.archived) &&
          (kindFilter === 'all' || habit.kind === kindFilter) &&
          habit.name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLocaleLowerCase('pt-BR')
            .includes(normalized),
      ),
    [ordered, filter, archived, kindFilter, normalized],
  );
  const displayed = matching.slice(0, limit);
  async function move(id: string, direction: -1 | 1) {
    if (desktop.busy || model.busy || model.blocked) return;
    const next = moveHabit(
      ordered.map((habit) => habit.id),
      displayed.map((habit) => habit.id),
      id,
      direction,
    );
    if (!next) return;
    const saved = await desktop.update({ habitOrder: next });
    setAnnouncement(
      saved ? 'ordem dos hábitos salva.' : 'não foi possível salvar a ordem. tente novamente.',
    );
    grid.current?.querySelector<HTMLElement>(`[data-habit-id="${id}"]`)?.focus();
  }
  if (!model.live) return null;
  return (
    <div className="habit-route real-habits">
      <div className="example-heading habits-heading">
        <div className="habits-title-block">
          <h2>seus hábitos</h2>
          {model.value && (
            <p className="habit-caption">
              {dateLabel(model.value.today)} · datas no fuso de cada hábito · consistência dos
              últimos 28 dias
            </p>
          )}
        </div>
        <button
          data-ui="primary"
          ref={newButton}
          onClick={(event) => {
            opener.current = event.currentTarget;
            setEditing(null);
          }}
          disabled={!model.value || model.busy || model.blocked}
        >
          <PixelIcon name="plus" size={12} />
          novo hábito
        </button>
      </div>
      {editing === undefined && !confirm && (
        <HabitRecovery
          model={model}
          onRecovered={() => {
            close();
            setConfirm(null);
          }}
        />
      )}
      {!model.value ? (
        <p>carregando hábitos…</p>
      ) : (
        <>
          {editing !== undefined && (
            <AppDialog
              title={editing ? 'editar hábito' : 'novo hábito'}
              icon="habit-new"
              surfaceRef={editorExit.surface}
              className="habit-editor-dialog"
              onCancel={close}
            >
              <HabitForm
                key={editing?.id ?? 'new'}
                habit={editing}
                today={model.value.today}
                model={model}
                close={close}
              />
            </AppDialog>
          )}
          <section className="habits-today" aria-label="Resumo dos hábitos de hoje">
            <div className="habits-today-copy">
              <span className="eyebrow">sua rotina hoje</span>
              <h3>
                {todaySummary.expected
                  ? `${todaySummary.completed} de ${todaySummary.expected} concluídos`
                  : 'hoje sem hábitos previstos'}
              </h3>
              <p>
                {todaySummary.expected
                  ? todaySummary.pending
                    ? 'um hábito de cada vez, no seu ritmo.'
                    : 'tudo o que estava previsto para hoje foi concluído.'
                  : 'os dias de descanso também fazem parte da rotina.'}
              </p>
              <div
                className="habits-today-track"
                role="progressbar"
                aria-label="Hábitos concluídos hoje"
                aria-valuemin={0}
                aria-valuemax={Math.max(1, todaySummary.expected)}
                aria-valuenow={todaySummary.completed}
              >
                <i
                  style={{
                    width: `${todaySummary.expected ? (todaySummary.completed / todaySummary.expected) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
            <div
              className="habits-today-filters"
              role="group"
              aria-label="Atalhos da rotina de hoje"
            >
              {[
                ['pending', 'pendentes', todaySummary.pending],
                ['completed', 'concluídos', todaySummary.completed],
                ['rest', 'em descanso', todaySummary.resting],
              ].map(([value, label, count]) => (
                <button
                  key={value}
                  aria-pressed={filter === value}
                  onClick={() => {
                    setFilter(filter === value ? 'all' : String(value));
                    setLimit(20);
                  }}
                >
                  <strong>{count}</strong>
                  <span>{label}</span>
                </button>
              ))}
              {todaySummary.remainingMs > 0 && (
                <p>
                  {Math.ceil(todaySummary.remainingMs / 60000)} min para as metas de tempo pendentes
                </p>
              )}
            </div>
          </section>
          <div className="habits-toolbar">
            <div className="habit-filter-controls">
              <label className="habit-search">
                <PixelIcon name="search" size={12} />
                <input
                  type="search"
                  aria-label="buscar hábitos"
                  placeholder="buscar hábitos"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setLimit(20);
                  }}
                />
              </label>
              <CompactSelect
                label="exibir hábitos"
                value={filter}
                onChange={(value) => {
                  setFilter(value);
                  setLimit(20);
                }}
                options={[
                  { value: 'all', label: 'todos os estados' },
                  { value: 'pending', label: 'pendentes hoje' },
                  { value: 'completed', label: 'concluídos hoje' },
                  { value: 'rest', label: 'em descanso' },
                ]}
              />
              <CompactSelect
                label="tipo de hábito"
                value={kindFilter}
                onChange={(value) => {
                  setKindFilter(value);
                  setLimit(20);
                }}
                options={[
                  { value: 'all', label: 'ação e tempo' },
                  { value: 'action', label: 'hábitos de ação' },
                  { value: 'time', label: 'hábitos de tempo' },
                ]}
              />
            </div>
            <div className="habit-view-options">
              <label className="habit-switch-chip" data-checked={compact}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={compact}
                  onChange={(event) => {
                    setCompact(event.target.checked);
                    try {
                      localStorage.setItem('krono.habits.compact', String(event.target.checked));
                    } catch {
                      /* Aparência opcional. */
                    }
                  }}
                />
                <span>lista compacta</span>
              </label>

              <label className="habit-switch-chip" data-checked={archived}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={archived}
                  onChange={(event) => {
                    setArchived(event.target.checked);
                    setLimit(20);
                  }}
                />
                <span>mostrar arquivados</span>
              </label>

              <button
                type="button"
                className="habit-organize-btn"
                aria-pressed={organizing}
                disabled={!desktop.value || desktop.busy}
                onClick={() => setOrganizing((value) => !value)}
              >
                {organizing ? (
                  <PixelIcon name="check" size={12} />
                ) : (
                  <PixelIcon name="arrow-up-down" size={12} />
                )}
                <span>{organizing ? 'concluir organização' : 'organizar'}</span>
              </button>
            </div>
          </div>
          {(normalized || filter !== 'all' || kindFilter !== 'all') && (
            <div className="habit-filter-result">
              <span role="status">
                {matching.length}{' '}
                {matching.length === 1 ? 'hábito encontrado' : 'hábitos encontrados'}
              </span>
              <button
                onClick={() => {
                  setSearch('');
                  setFilter('all');
                  setKindFilter('all');
                  setLimit(20);
                }}
              >
                <PixelIcon name="close" size={12} />
                limpar filtros
              </button>
            </div>
          )}
          {desktop.error && !model.error && <p role="alert">{desktop.error}</p>}
          <p className="habit-order-status" role="status">
            {announcement}
          </p>
          {organizing && (
            <p className="habit-caption">
              use as setas para mover os hábitos visíveis. a ordem fica salva também ao sair da
              organização.
            </p>
          )}
          {!matching.length && editing === undefined && (
            <div className="clean-empty">
              <h2>
                {normalized || filter !== 'all' || kindFilter !== 'all'
                  ? 'nenhum hábito encontrado'
                  : 'nenhum hábito cadastrado'}
              </h2>
              <p>
                {normalized || filter !== 'all' || kindFilter !== 'all'
                  ? 'tente outro nome ou altere o filtro.'
                  : 'crie um hábito de ação ou de tempo.'}
              </p>
            </div>
          )}
          {matching.length > 0 && (
            <div className="habit-legend">
              <HistoryDisclosure title="últimos 28 dias · ver legenda" icon="info">
                {() => (
                  <>
                    <div className="habit-map-legend" aria-label="legenda dos últimos 28 dias">
                      <span>últimos 28 dias</span>
                      {(
                        [
                          'completed',
                          'missed',
                          'pending',
                          'rest',
                          'future',
                          'not-applicable',
                        ] as const
                      ).map((status) => (
                        <span key={status}>
                          <i data-status={status} aria-hidden="true" />
                          {states[status]}
                        </span>
                      ))}
                    </div>
                    <p className="habit-caption">
                      a sequência conta ocorrências previstas concluídas. dias de descanso não são
                      faltas.
                    </p>
                  </>
                )}
              </HistoryDisclosure>
            </div>
          )}
          <div className="habit-grid" data-compact={compact} ref={grid}>
            {displayed.map((habit, index) => (
              <motion.article
                layout={displayed.length <= 24 ? 'position' : false}
                transition={{ layout: horologyMotion.flipSpring }}
                className="habit-record"
                tabIndex={-1}
                key={habit.id}
                data-habit-id={habit.id}
                data-state={habit.archived ? 'archived' : habit.today.status}
                aria-label={habit.name}
              >
                <div className="example-heading">
                  <span className="habit-identity">
                    <span className="habit-glyph" aria-hidden="true">
                      <HabitGlyph value={habit.icon} kind={habit.kind} />
                    </span>
                    <h2>{habit.name}</h2>
                  </span>
                  <span className="habit-status">
                    {habit.archived ? 'arquivado' : states[habit.today.status]}
                  </span>
                </div>
                {organizing && (
                  <div className="habit-order-controls" aria-label={`ordem de ${habit.name}`}>
                    <span>
                      posição {index + 1} de {displayed.length} visíveis
                    </span>
                    <button
                      aria-label={`Mover ${habit.name} para cima`}
                      disabled={index === 0 || desktop.busy || model.busy || model.blocked}
                      onClick={() => {
                        void move(habit.id, -1);
                      }}
                    >
                      <PixelIcon name="arrow-up" size={12} />
                    </button>
                    <button
                      aria-label={`Mover ${habit.name} para baixo`}
                      disabled={
                        index === displayed.length - 1 ||
                        desktop.busy ||
                        model.busy ||
                        model.blocked
                      }
                      onClick={() => {
                        void move(habit.id, 1);
                      }}
                    >
                      <PixelIcon name="arrow-down" size={12} />
                    </button>
                  </div>
                )}
                <p>
                  {frequencyName(habit.frequency)} ·{' '}
                  {habit.kind === 'time'
                    ? `${Math.floor(habit.today.durationMs / 60_000)} / ${habit.targetMinutes} min`
                    : 'ação'}
                </p>
                {habit.kind === 'time' &&
                  !habit.archived &&
                  ['pending', 'completed'].includes(habit.today.status) && (
                    <div className="habit-time-progress">
                      <div
                        role="progressbar"
                        aria-label={`meta de tempo de ${habit.name}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(timeHabitProgress(habit).fraction * 100)}
                      >
                        <i style={{ width: `${timeHabitProgress(habit).fraction * 100}%` }} />
                      </div>
                      <span>
                        {timeHabitProgress(habit).remainingMs
                          ? `faltam ${Math.ceil(timeHabitProgress(habit).remainingMs / 60000)} min de foco concluído`
                          : 'meta de hoje atingida'}
                      </span>
                    </div>
                  )}
                {habit.pendingChange && <p>mudança de frequência/meta agendada para amanhã.</p>}
                <div className="habit-actions">
                  {!habit.archived && habit.kind === 'time' && (
                    <button
                      data-ui="prepare"
                      disabled={model.busy || model.blocked}
                      onClick={() => {
                        void model.send('select', habit.id).then((ok) => {
                          if (ok) onFocus();
                        });
                      }}
                    >
                      <PixelIcon name="focus" size={12} /> preparar foco
                    </button>
                  )}
                  {!habit.archived &&
                    habit.kind === 'action' &&
                    ['pending', 'completed'].includes(habit.today.status) && (
                      <button
                        data-ui="complete"
                        aria-disabled={model.busy || model.blocked}
                        onClick={() => {
                          void model.send(
                            habit.today.status === 'completed' ? 'undo' : 'check',
                            habit.id,
                          );
                        }}
                      >
                        <PixelIcon name="check" size={12} />
                        {habit.today.status === 'completed'
                          ? 'desfazer conclusão'
                          : 'concluir hoje'}
                      </button>
                    )}
                  <details className="habit-secondary-actions" open={!compact}>
                    <summary className="detail-trigger" hidden={!compact}>ações</summary>
                    <div className="history-content">
                      {!habit.archived && (
                        <button
                          disabled={model.busy || model.blocked}
                          onClick={(event) => {
                            opener.current = event.currentTarget;
                            setEditing(habit);
                          }}
                        >
                          editar
                        </button>
                      )}
                      <button
                        disabled={model.busy || model.blocked}
                        onClick={(event) => {
                          opener.current = event.currentTarget;
                          setDeleting(false);
                          setConfirmedDelete(false);
                          setConfirm(habit);
                        }}
                      >
                        {habit.archived ? 'reativar' : 'arquivar'}
                      </button>
                      <button
                        className="habit-delete"
                        disabled={model.busy || model.blocked}
                        onClick={(event) => {
                          opener.current = event.currentTarget;
                          setDeleting(true);
                          setConfirmedDelete(false);
                          setConfirm(habit);
                        }}
                      >
                        excluir
                      </button>
                    </div>
                  </details>
                </div>
                <details className="habit-extra" open={!compact}>
                  <summary className="detail-trigger" hidden={!compact}>detalhes e histórico</summary>
                  <div className="history-content">
                    <p className="habit-consistency">
                      <span>sequência: {habit.streak}</span>
                      <span>
                        {habit.expected
                          ? `${habit.completed} de ${habit.expected} concluídas nos últimos 28 dias (${Math.round((habit.completed / habit.expected) * 100)}%)`
                          : 'nenhuma ocorrência prevista no período'}
                      </span>
                    </p>
                    <div className="habit-heatmap" aria-hidden="true">
                      {habit.history.map((day) => (
                        <i
                          key={day.date}
                          data-status={day.status}
                          title={`${dateLabel(day.date)} · ${states[day.status]}`}
                        />
                      ))}
                    </div>
                    <HistoryDisclosure title={`histórico de ${habit.name}`}>
                      {() => (
                        <>
                          <p className="habit-caption">
                            fuso horário: {timezoneLabel(habit.timezone)}. as datas seguem o
                            calendário deste hábito.
                          </p>
                          <ol className="habit-history">
                            {habit.history.map((day) => (
                              <li key={day.date} data-status={day.status}>
                                <time dateTime={day.date}>{dateLabel(day.date)}</time>
                                <span>
                                  {states[day.status]}
                                  {habit.kind === 'time' && day.durationMs > 0
                                    ? ` · ${Math.floor(day.durationMs / 60_000)} min`
                                    : ''}
                                </span>
                              </li>
                            ))}
                          </ol>
                        </>
                      )}
                    </HistoryDisclosure>
                  </div>
                </details>
              </motion.article>
            ))}
          </div>
          {matching.length > 20 && (
            <div className="habits-pagination">
              <span role="status">
                mostrando {displayed.length} de {matching.length} hábitos
              </span>
              {displayed.length < matching.length && (
                <button onClick={() => setLimit((current) => current + 20)}>
                  mostrar mais hábitos
                </button>
              )}
            </div>
          )}
          {confirm && (
            <AppDialog
              surfaceRef={confirmationExit.surface}
              alert={deleting}
              icon={deleting ? 'alert' : 'archive'}
              title={
                deleting
                  ? 'excluir hábito permanentemente'
                  : confirm.archived
                    ? 'reativar hábito'
                    : 'arquivar hábito'
              }
              onCancel={() => {
                if (!model.busy) {
                  confirmationExit.dismiss();
                }
              }}
            >
              <p>
                {deleting
                  ? `excluir “${confirm.name}”? o hábito e suas marcações serão removidos. as sessões e o tempo de foco serão preservados, sem vínculo com este hábito. esta ação não pode ser desfeita.`
                  : confirm.archived
                    ? 'reativar a partir de hoje? o período arquivado permanece preservado.'
                    : 'arquivar a partir de hoje? o histórico anterior e as sessões serão preservados.'}
              </p>
              {deleting && (
                <>
                  <p>
                    se houver uma sessão vinculada, encerre-a no foco. se ela já terminou, selecione
                    foco ou uma pausa antes de excluir.
                  </p>
                  <label className="habit-inline">
                    <input
                      type="checkbox"
                      checked={confirmedDelete}
                      disabled={model.busy}
                      onChange={(event) => setConfirmedDelete(event.target.checked)}
                    />
                    entendo que a exclusão é permanente
                  </label>
                </>
              )}
              <HabitRecovery
                model={model}
                onRecovered={() => {
                  confirmationExit.dismiss();
                }}
              />
              <div className="dialog-actions">
                <button
                  data-dialog-cancel
                  autoFocus
                  disabled={model.busy}
                  onClick={() => {
                    confirmationExit.dismiss();
                  }}
                >
                  cancelar
                </button>
                <button
                  data-primary={!deleting ? 'true' : undefined}
                  data-danger={deleting ? 'true' : undefined}
                  disabled={model.busy || model.blocked || (deleting && !confirmedDelete)}
                  onClick={() => {
                    void model
                      .send(
                        deleting ? 'delete' : confirm.archived ? 'restore' : 'archive',
                        confirm.id,
                        deleting ? { confirmPermanent: confirmedDelete } : {},
                      )
                      .then((ok) => {
                        if (ok) {
                          confirmationExit.dismiss();
                        }
                      });
                  }}
                >
                  {deleting ? 'excluir permanentemente' : 'confirmar'}
                </button>
              </div>
            </AppDialog>
          )}
        </>
      )}
    </div>
  );
}

export { HabitContext } from './HabitContext';
import { timezoneLabel } from '../../design/timezoneLabel';
