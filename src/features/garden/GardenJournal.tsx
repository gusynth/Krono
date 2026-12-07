import { Check, LockKeyhole, Leaf } from 'lucide-react';
import { useEffect, useRef, useImperativeHandle, type RefObject } from 'react';
import { gardenLife } from '../../../shared/domain/garden-life';
import type { GardenChapter } from '../../../shared/domain/garden';
import { durationLabel } from '../production/format';

export function GardenJournal({
  eligibleMs,
  chapter,
  onClose,
  surfaceRef,
}: {
  eligibleMs: number;
  chapter: GardenChapter['id'];
  onClose: () => void;
  surfaceRef?: RefObject<HTMLElement | null>;
}) {
  const region = useRef<HTMLElement>(null);
  useImperativeHandle(surfaceRef, () => region.current!, []);
  useEffect(() => {
    region.current?.focus({ preventScroll: true });
    region.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, []);
  const life = gardenLife(eligibleMs, chapter);
  return (
    <section ref={region} tabIndex={-1} className="garden-journal" aria-label="Caderno do jardim">
      <header>
        <div>
          <h3>O lugar ganha vida</h3>
          <p>Visitantes, plantas e pequenos detalhes que chegam com seus focos concluídos.</p>
        </div>
        <span>
          {life.total} de {life.entries.length}
        </span>
      </header>
      <p className="garden-journal-rule">
        Tudo vem do mesmo histórico de foco. Você não precisa coletar nada, e nenhuma descoberta se
        perde por ficar um tempo longe.
      </p>
      <div className="garden-journal-grid">
        {life.chapters.map((place) => (
          <section key={place.id} aria-label={`Descobertas de ${place.name}`}>
            <h4>{place.name}</h4>
            <ol>
              {life.entries
                .filter((item) => item.chapter === place.id)
                .map((item) => (
                  <li key={item.id} data-unlocked={item.unlocked}>
                    {item.unlocked ? (
                      <Check size={15} aria-hidden="true" />
                    ) : (
                      <LockKeyhole size={15} aria-hidden="true" />
                    )}
                    <div>
                      <strong>{item.name}</strong>
                      <p>{item.description}</p>
                      <small>
                        {item.unlocked
                          ? 'Já faz parte do cenário'
                          : `Em ${durationLabel(item.minutes * 60000)} de foco acumulado`}
                      </small>
                    </div>
                  </li>
                ))}
            </ol>
          </section>
        ))}
      </div>
      <p className="garden-journal-rule">
        <Leaf size={14} aria-hidden="true" /> Os capítulos e seus marcos de restauração continuam
        com os mesmos limites. Estas descobertas acrescentam vida ao cenário.
      </p>
      <button onClick={onClose}>Voltar ao cenário</button>
    </section>
  );
}
