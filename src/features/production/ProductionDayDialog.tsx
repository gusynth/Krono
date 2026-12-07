import { useDialogDismiss } from '../../design/useDialogDismiss';
import { PixelIcon } from '../../design/PixelIcons';
import { civilDate } from '../../../shared/domain/habits';
import { useEffect, useState } from 'react';
import { AppDialog } from '../../design/AppDialog';
import {
  productionDaySchema,
  type ProductionDay,
  type ProductionDayQuery,
} from '../../../shared/contracts/production';
import { dateLabel, durationLabel, timeLabel } from './format';
import { timezoneLabel } from '../../design/timezoneLabel';
export function ProductionDayDialog({
  query,
  close: finishClose,
}: {
  query: ProductionDayQuery;
  close: () => void;
}) {
  const { surface, dismiss: close } = useDialogDismiss(finishClose);
  const [page, setPage] = useState(query),
    [result, setResult] = useState<{ page: ProductionDayQuery; value: ProductionDay } | null>(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    void window
      .krono!.production!.day(page)
      .then((input) => {
        const next = productionDaySchema.parse(input);
        if (alive) {
          setResult({ page, value: next });
          setError(false);
        }
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [page, retry]);
  const value = result?.value,
    loading = result?.page !== page;
  return (
    <AppDialog
      title={`sessões de ${dateLabel(query.date)}`}
      icon="calendar"
      surfaceRef={surface}
      className="production-day-dialog"
      onCancel={close}
    >
      <button
        data-dialog-cancel
        className="day-dialog-close"
        onClick={close}
        aria-label="fechar detalhes do dia"
      >
        <PixelIcon name="close" size={12} />
      </button>
      <div className="day-dialog-body" aria-busy={loading && !error}>
        <p className="habit-caption">
          datas dos registros preservadas. sessões que atravessam a meia-noite podem contribuir para
          mais de um dia.
        </p>
        {error ? (
          <p role="alert">
            não foi possível consultar este dia. os registros foram preservados.{' '}
            <button
              onClick={() => {
                setError(false);
                setRetry((n) => n + 1);
              }}
            >
              tentar novamente
            </button>
          </p>
        ) : !value || loading ? (
          <p role="status">consultando sessões…</p>
        ) : (
          <>
            <dl className="day-totals">
              <div>
                <dt>foco concluído neste dia</dt>
                <dd>{durationLabel(value.eligibleMs)}</dd>
              </div>
              <div>
                <dt>interrompido · sem crédito</dt>
                <dd>{durationLabel(value.interruptedMs)}</dd>
              </div>
            </dl>
            {!value.history.length ? (
              <p>nenhuma sessão neste dia.</p>
            ) : (
              <ul className="day-sessions">
                {value.history.map((item) => (
                  <li key={item.id}>
                    <strong>
                      {item.outcome === 'completed' ? 'concluído' : 'interrompido'} ·{' '}
                      {item.habitName ?? 'sem vínculo'}
                    </strong>
                    {item.intention && (
                      <span className="session-intention">“{item.intention}”</span>
                    )}
                    <span>
                      {dateLabel(civilDate(item.startedUtcMs, item.timezone))}{' '}
                      {timeLabel(item.startedUtcMs, item.timezone)} →{' '}
                      {dateLabel(item.completionDate)}{' '}
                      {timeLabel(item.completedUtcMs, item.timezone)} ·{' '}
                      {timezoneLabel(item.timezone)}
                    </span>
                    <span>
                      {item.outcome === 'completed'
                        ? `${durationLabel(item.dayCreditMs)} creditados neste dia · ${durationLabel(item.eligibleMs)} na sessão`
                        : `${durationLabel(item.activeMs)} interrompidos, sem crédito`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {(page.cursor || value.nextCursor) && (
              <nav className="session-pagination" aria-label="paginação de sessões do dia">
                <button disabled={!page.cursor || loading} onClick={() => setPage(query)}>
                  primeira página
                </button>
                <button
                  disabled={!value.nextCursor || loading}
                  onClick={() => {
                    if (value.nextCursor) setPage({ ...query, cursor: value.nextCursor });
                  }}
                >
                  próxima página
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </AppDialog>
  );
}
