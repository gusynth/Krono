import { useDialogDismiss } from '../../design/useDialogDismiss';
import { useRef, useState, lazy, Suspense } from 'react';
import { PixelIcon } from '../../design/PixelIcons';
import { dungeonAvatarIds, type LocalProfile } from '../../../shared/contracts/profile';
import type { HabitsModel } from '../habits/useHabits';
import { useProduction } from '../production/useProduction';
import { durationLabel } from '../production/format';
import { useLocalProfile } from './useLocalProfile';
import { DailyReview } from './DailyReview';
const RoutineStep = lazy(() =>
  import('./RoutineStep').then((module) => ({ default: module.RoutineStep })),
);
import { AppDialog } from '../../design/AppDialog';
type AvatarId = (typeof dungeonAvatarIds)[number];
const names: Record<AvatarId, string> = {
  trinco: 'Trinco',
  cocheira: 'Cocheira',
  rosacea: 'Rosácea',
  calha: 'Calha',
  contraforte: 'Contraforte',
  goblin: 'Goblin',
  fuso: 'Fuso',
  umbal: 'Umbal',
  gonzal: 'Gonzal',
  estante: 'Estante',
  sarrafo: 'Sarrafo',
  lacuna: 'Lacuna',
  roldana: 'Roldana',
  palimpsesto: 'Palimpsesto',
  'mao-fria': 'Mão-Fria',
  'vao-cego': 'Vão-Cego',
};

const dungeonImages = import.meta.glob<string>('../../../assets/avatars/*.png', {
  eager: true,
  import: 'default',
  query: '?url',
});

function avatarSource(id: NonNullable<LocalProfile['avatar']>) {
  return dungeonImages['../../../assets/avatars/' + id + '.png'];
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase('pt-BR') || 'K';
export function Avatar({ profile }: { profile: LocalProfile }) {
  const source = profile.avatar ? avatarSource(profile.avatar) : undefined;
  return (
    <span className="profile-avatar" aria-hidden="true">
      {source ? (
        <img src={source} width="112" height="112" alt="" />
      ) : (
        <span>{initials(profile.name)}</span>
      )}
    </span>
  );
}
export function ProfileForm({
  initial,
  busy,
  save,
  skip,
  cancel,
}: {
  initial: LocalProfile;
  busy: boolean;
  save: (value: LocalProfile) => Promise<void>;
  skip?: () => void;
  cancel?: () => void;
}) {
  const [name, setName] = useState(initial.name),
    [avatar, setAvatar] = useState(initial.avatar && avatarSource(initial.avatar) ? initial.avatar : null);
  return (
    <form
      className="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save({ name: name.trim(), avatar, onboarded: true });
      }}
    >
      <label>
        como você quer ser chamado?
        <input
          autoFocus
          name="profile-name"
          autoComplete="off"
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="seu nome"
        />
      </label>
      <fieldset>
        <legend>escolha seu avatar</legend>
        <div className="avatar-options">
          {dungeonAvatarIds.map((id) => (
            <button
              type="button"
              key={id}
              aria-label={`Avatar ${names[id]}`}
              aria-pressed={avatar === id}
              onClick={() => setAvatar(id)}
              disabled={busy}
            >
              <img src={avatarSource(id)} width="72" height="72" alt="" />
              <span>{names[id]}</span>
            </button>
          ))}
          <button
            type="button"
            className="initials-option"
            aria-label={`Usar iniciais ${initials(name)}`}
            aria-pressed={avatar === null}
            onClick={() => setAvatar(null)}
            disabled={busy}
          >
            <span className="initials-preview">{initials(name)}</span>
            <span>iniciais</span>
          </button>
        </div>
      </fieldset>
      <div className="profile-form-footer">
        <div className="dialog-actions">
          {cancel && (
            <button type="button" disabled={busy} onClick={cancel}>
              cancelar
            </button>
          )}
          {skip && (
            <button type="button" disabled={busy} onClick={skip}>
              agora não
            </button>
          )}
          <button data-primary="true" type="submit" disabled={busy}>
            {busy ? 'salvando…' : 'salvar perfil'}
          </button>
        </div>
      </div>
    </form>
  );
}
export function Profile({
  active,
  habits,
  onFocus,
  onHabits,
}: {
  active: boolean;
  habits: HabitsModel;
  onFocus: () => void;
  onHabits?: () => void;
}) {
  const model = useLocalProfile(),
    production = useProduction(active, 7);
  const streaks = production.value?.streaks;
  const [editing, setEditing] = useState(false),
    edit = useRef<HTMLButtonElement>(null);
  const [wasActive, setWasActive] = useState(active);
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setEditing(false);
  }
  const value = model.value;
  const finishClose = () => {
    setEditing(false);
    edit.current?.focus();
  };
  const { surface, dismiss: close } = useDialogDismiss(finishClose);
  return (
    <div className="profile-route">
      {model.error && (
        <p className="focus-message" role="alert">
          {model.error}
        </p>
      )}
      {!value ? (
        <p role="status">carregando perfil…</p>
      ) : !value.onboarded ? (
        <div className="profile-welcome">
          <span className="eyebrow">primeiro acesso</span>
          <h2>seu perfil no krono</h2>
          <p>
            escolha um nome e um avatar. tudo fica neste dispositivo e pode ser alterado depois.
          </p>
          <ProfileForm
            initial={value}
            busy={model.busy}
            save={async (next) => {
              await model.save(next);
            }}
            skip={() => {
              void model.save({ ...value, onboarded: true });
            }}
          />
        </div>
      ) : (
        <>
          <div className="profile-identity">
            <div className="profile-identity-main">
              <Avatar profile={value} />
              <div className="profile-identity-info">
                <h2>{value.name || 'seu perfil'}</h2>
                {streaks && (streaks.currentDays > 0 || streaks.bestDays > 0) && (
                  <div className="profile-chronos-meta" aria-label="constância de estudo">
                    <span className="chronos-streak-pill" data-active={streaks.currentDays > 0}>
                      <PixelIcon name="flame" size={12} />
                      {streaks.currentDays > 0
                        ? `${streaks.currentDays} ${streaks.currentDays === 1 ? 'dia seguido' : 'dias seguidos'} · recorde ${streaks.bestDays}d`
                        : `recorde ${streaks.bestDays}d`}
                    </span>
                  </div>
                )}
              </div>
            </div>
            <div className="profile-identity-actions">
              <button ref={edit} className="profile-edit" onClick={() => setEditing(true)}>
                <PixelIcon name="pencil" size={12} />
                editar perfil
              </button>
              <button className="profile-open-focus" onClick={onFocus}>
                abrir temporizador
                <PixelIcon name="arrow-right" size={12} />
              </button>
            </div>
          </div>
          {(production.value?.today || habits.value?.today) && (
            <DailyReview
              active={active}
              today={(production.value?.today || habits.value?.today)!}
              habits={habits}
              onHabits={onHabits}
            />
          )}
          <div className="profile-launches">
            {visited && (
              <Suspense
                fallback={
                  <div className="routine-step routine-step-placeholder" role="status">
                    preparando sua rotina…
                  </div>
                }
              >
                <RoutineStep
                  active={active}
                  habits={habits}
                  onFocus={onFocus}
                  onHabits={onHabits}
                />
              </Suspense>
            )}
          </div>
          <section className="profile-week" aria-labelledby="profile-week-title">
            <div>
              <h2 id="profile-week-title">últimos 7 dias</h2>
              <span>
                {production.value && !production.error
                  ? `${durationLabel(production.value.metrics.eligibleMs)} de foco concluído`
                  : 'resumo de foco'}
              </span>
            </div>
            {production.value &&
              !production.error &&
              production.value.previous.percentChange !== null && (
                <p className="chart-scale">
                  {production.value.previous.percentChange === null
                    ? 'comparação disponível quando houver registros no período anterior.'
                    : `${production.value.previous.percentChange >= 0 ? '+' : ''}${production.value.previous.percentChange.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% nos dias encerrados, em relação ao período anterior.`}
                </p>
              )}
            {production.error ? (
              <p role="alert">
                {production.error}{' '}
                <button
                  onClick={() => {
                    void production.refresh();
                  }}
                >
                  tentar novamente
                </button>
              </p>
            ) : !production.value ? (
              <p>
                {window.krono?.production
                  ? 'carregando resumo…'
                  : 'prévia demonstrativa · sem registros locais.'}
              </p>
            ) : !production.value.metrics.eligibleMs ? (
              <div className="profile-empty">
                <strong>seu histórico começa com o primeiro foco</strong>
                <p>
                  use abrir temporizador para iniciar. as sessões concluídas aparecem aqui,
                  distribuídas por dia.
                </p>
              </div>
            ) : (
              <>
                <p className="chart-scale">altura relativa ao dia com mais foco neste período.</p>
                <ol className="profile-days">
                  {production.value.daysData.map((day, idx) => (
                    <li key={day.date}>
                      <span className="profile-day-track" aria-hidden="true">
                        <i
                          style={
                            {
                              '--bar-scale': day.durationMs
                                ? Math.max(
                                    0.06,
                                    day.durationMs /
                                      Math.max(
                                        1,
                                        ...production.value!.daysData.map(
                                          (item) => item.durationMs,
                                        ),
                                      ),
                                  )
                                : 0,
                              '--bar-idx': idx,
                            } as import('react').CSSProperties
                          }
                        />
                      </span>
                      <time dateTime={day.date}>
                        {day.date.slice(8)}/{day.date.slice(5, 7)}
                      </time>
                      <span>{durationLabel(day.durationMs)}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
          {editing && (
            <AppDialog surfaceRef={surface} icon="profile" title="editar perfil" onCancel={close}>
              <ProfileForm
                initial={value}
                busy={model.busy}
                cancel={close}
                save={async (next) => {
                  if (await model.save(next)) close();
                }}
              />
              {model.error && <p role="alert">{model.error}</p>}
            </AppDialog>
          )}
        </>
      )}
    </div>
  );
}
