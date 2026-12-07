import type { FocusStreaks, KairosSnapshot } from '../../../shared/contracts/production';
import { durationLabel } from './format';

export function KairosCard({
  kairos,
  streaks,
}: {
  kairos: KairosSnapshot;
  streaks?: FocusStreaks;
}) {
  const maxHourMs = Math.max(1, ...kairos.hourlyEligibleMs);
  const totalKairosMs = kairos.hourlyEligibleMs.reduce((acc, v) => acc + v, 0);
  const peak = kairos.periods.find((p) => p.id === kairos.peakPeriod) ?? null;

  return (
    <section className="kairos-card" aria-label="Quando você mais estuda">
      <header className="kairos-header">
        <div>
          <h2>Quando você mais estuda</h2>
        </div>
        <div className="kairos-badges">
          <span className="kairos-badge" data-highlight={Boolean(peak)}>
            {peak
              ? `Mais foco: ${peak.label.toLocaleLowerCase('pt-BR')} (${peak.rangeLabel})`
              : 'Conclua um foco para ver seu horário mais frequente.'}
          </span>
          {kairos.completionPercent !== null && (
            <span className="kairos-badge">
              Conclusão ·{' '}
              {kairos.completionPercent.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%
            </span>
          )}
          {streaks && (
            <span className="kairos-badge" data-highlight={streaks.currentDays > 0}>
              Sequência · {streaks.currentDays} {streaks.currentDays === 1 ? 'dia' : 'dias'} (máx.{' '}
              {streaks.bestDays}d)
            </span>
          )}
        </div>
      </header>

      <div className="kairos-hourly-block">
        <div className="kairos-hourly-caption">
          <span>Tempo de foco por hora</span>
          {totalKairosMs > 0 && <span>Pico horário: {durationLabel(maxHourMs)}</span>}
        </div>
        <ol className="kairos-hours" aria-label="Foco concluído por hora do dia">
          {kairos.hourlyEligibleMs.map((ms, hour) => {
            const scale = ms > 0 ? Math.max(0.08, ms / maxHourMs) : 0;
            const label = `${String(hour).padStart(2, '0')}h`;
            return (
              <li key={hour} title={`${label}: ${durationLabel(ms)}`} data-active={ms > 0}>
                <span className="kairos-hour-bar">
                  <i
                    style={
                      {
                        '--bar-scale': scale,
                        '--bar-idx': Math.min(11, Math.floor(hour / 2)),
                      } as import('react').CSSProperties
                    }
                  />
                </span>
                <span className="kairos-hour-label">
                  {hour % 6 === 0 || hour === 23 ? label : ''}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <details className="kairos-breakdown">
        <summary className="detail-trigger">Ver os quatro períodos</summary>
        <div className="kairos-periods" role="list" aria-label="Períodos do dia">
          {kairos.periods.map((period) => {
            const isPeak = kairos.peakPeriod === period.id && period.eligibleMs > 0;
            return (
              <div key={period.id} role="listitem" className="kairos-period" data-peak={isPeak}>
                <div className="kairos-period-top">
                  <strong>{period.label}</strong>
                  <span>{period.rangeLabel}</span>
                </div>
                <div className="kairos-period-value">{durationLabel(period.eligibleMs)}</div>
                <small>
                  {period.completedSessions}{' '}
                  {period.completedSessions === 1 ? 'sessão concluída' : 'sessões concluídas'}
                  {period.interruptedSessions > 0
                    ? ` · ${period.interruptedSessions} interromp.`
                    : ''}
                </small>
              </div>
            );
          })}
        </div>
      </details>
    </section>
  );
}
