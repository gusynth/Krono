import { useEffect, useRef } from 'react';
import { Check, Circle, LockKeyhole } from 'lucide-react';
import { gardenRestoration } from '../../../shared/domain/garden-restoration';
import type { GardenChapter } from '../../../shared/domain/garden';
import { durationLabel } from '../production/format';

export function GardenDiscoveries({
  eligibleMs,
  chapter,
  reduce,
}: {
  eligibleMs: number;
  chapter: GardenChapter['id'];
  reduce: boolean;
}) {
  const view = gardenRestoration(eligibleMs, chapter);
  const prior = useRef({ eligibleMs, chapter, count: view.completed.length });
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = prior.current;
    prior.current = { eligibleMs, chapter, count: view.completed.length };
    if (
      reduce ||
      previous.chapter !== chapter ||
      eligibleMs <= previous.eligibleMs ||
      view.completed.length <= previous.count
    )
      return;
    const animation = heading.current?.animate(
      [
        { opacity: 0.4, transform: 'translateY(5px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 420, easing: 'ease-out' },
    );
    return () => animation?.cancel();
  }, [eligibleMs, chapter, view.completed.length, reduce]);
  return (
    <section className="garden-discoveries" aria-label="Marcos de restauração">
      <div className="garden-discoveries-heading" ref={heading}>
        <div>
          <h4>Restauração</h4>
          <p>
            {view.next
              ? `Próximo: ${view.next.name}`
              : 'Todos os marcos deste capítulo foram restaurados.'}
          </p>
        </div>
        <span>
          {view.completed.length} de {view.discoveries.length}
        </span>
      </div>
      <ol>
        {view.discoveries.map((item) => (
          <li
            key={item.id}
            data-completed={item.completed}
            aria-label={`${item.name}: ${item.completed ? 'restaurado' : durationLabel((item.minutes - Math.floor(eligibleMs / 60000)) * 60000) + ' restantes'}`}
          >
            {item.completed ? (
              <Check size={15} aria-hidden="true" />
            ) : item === view.next ? (
              <Circle size={15} aria-hidden="true" />
            ) : (
              <LockKeyhole size={14} aria-hidden="true" />
            )}
            <span>
              {item.name}
              <small>
                {item.completed
                  ? 'Restaurado'
                  : `Em ${durationLabel(item.minutes * 60000)} de foco acumulado`}
              </small>
            </span>
          </li>
        ))}
      </ol>
      {view.chapter.id === 'observatory' && !view.next && (
        <p className="garden-study">
          Estudo celeste {view.study + 1} · próxima variação do céu em{' '}
          {durationLabel(view.studyRemainingMinutes * 60000)}. Os quatro capítulos estão completos;
          as cartas celestes se alternam a cada 10 horas adicionais.
        </p>
      )}
    </section>
  );
}
