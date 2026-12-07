import { useState } from 'react';
import { CompactSelect } from '../../design/CompactSelect';
import type { HabitsModel } from './useHabits';

export function HabitContext({ model }: { model: HabitsModel }) {
  const [nextFocus, setNextFocus] = useState(false);
  if (!model.live) return <strong>nenhum vínculo</strong>;
  return (
    <span className="habit-context">
      <CompactSelect
        label="Hábito para o próximo Foco"
        disabled={!model.value}
        busy={model.busy || model.blocked}
        value={model.value?.selectedId ?? ''}
        onChange={(value) => {
          void model.send('select', value || null).then(async (ok) => {
            if (ok) {
              try {
                const timer = await window.krono?.timer?.read();
                setNextFocus(
                  !!timer?.sessionId && ['running', 'paused', 'recovering'].includes(timer.state),
                );
              } catch {
                setNextFocus(true);
              }
            }
          });
        }}
        options={[
          { value: '', label: 'sem vínculo' },
          ...(model.value?.habits
            .filter((habit) => habit.kind === 'time' && !habit.archived)
            .map((habit) => ({ value: habit.id, label: habit.name })) ?? []),
        ]}
      />
      {nextFocus && <small role="status">vale para o próximo foco</small>}
    </span>
  );
}
