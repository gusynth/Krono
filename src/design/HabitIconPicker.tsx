import { dismissPopoverOnEscape, usePopoverPosition } from './usePopoverPosition';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { HabitIconId } from '../../shared/contracts/habit-icon';

export type ActiveHabitIconId =
  | 'book'
  | 'notebook'
  | 'dumbbell'
  | 'code'
  | 'languages'
  | 'water'
  | 'moon'
  | 'timer';

export const habitIcons = [
  { id: 'book', label: 'leitura' },
  { id: 'notebook', label: 'estudo' },
  { id: 'dumbbell', label: 'treino' },
  { id: 'code', label: 'programação' },
  { id: 'languages', label: 'idiomas' },
  { id: 'water', label: 'água' },
  { id: 'moon', label: 'sono' },
  { id: 'timer', label: 'tempo' },
] satisfies { id: ActiveHabitIconId; label: string }[];

/* Ícones 16-bit góticos 12×12 em branco puro (#FFFFFF via currentColor). */
const gothicGlyphs: Record<ActiveHabitIconId, readonly string[]> = {
  // Grimório aberto com lombada chanfrada
  book: [
    '............',
    '.####..####.',
    '##..####..##',
    '#.##.##.##.#',
    '#....##....#',
    '#.##.##.##.#',
    '#....##....#',
    '#.##.##.##.#',
    '##...##...##',
    '.##########.',
    '....####....',
    '............',
  ],
  // Tomo de estudo com fecho lateral e páginas
  notebook: [
    '............',
    '..########..',
    '.##......##.',
    '###.####..#.',
    '.#........#.',
    '###.####..#.',
    '.#........#.',
    '###.###...#.',
    '.#........#.',
    '.##......##.',
    '..########..',
    '............',
  ],
  // Haltere de ferro gótico pesado
  dumbbell: [
    '............',
    '..##....##..',
    '.###....###.',
    '.###....###.',
    '############',
    '############',
    '############',
    '.###....###.',
    '.###....###.',
    '..##....##..',
    '............',
    '............',
  ],
  // Terminal >_ limpo e nítido
  code: [
    '............',
    '............',
    '.##.........',
    '..##........',
    '...##.......',
    '....##......',
    '...##.......',
    '..##........',
    '.##...#####.',
    '......#####.',
    '............',
    '............',
  ],
  // Globo 16-bit com meridianos e paralelos
  languages: [
    '............',
    '...######...',
    '..#.#..#.#..',
    '.#..#..#..#.',
    '.##########.',
    '.#..#..#..#.',
    '.#..#..#..#.',
    '.##########.',
    '.#..#..#..#.',
    '..#.#..#.#..',
    '...######...',
    '............',
  ],
  // Gota gótica facetada
  water: [
    '.....##.....',
    '.....##.....',
    '....####....',
    '...##..##...',
    '..##....##..',
    '.##..##..##.',
    '.##.#....##.',
    '.##......##.',
    '..##....##..',
    '...######...',
    '....####....',
    '............',
  ],
  // Lua crescente gótica com estrela
  moon: [
    '............',
    '....####....',
    '..#####..#..',
    '.####...###.',
    '.###.....#..',
    '.###........',
    '.###........',
    '.####.......',
    '..#####...#.',
    '...########.',
    '....######..',
    '............',
  ],
  // Ampulheta gótica 100% branca
  timer: [
    '.##########.',
    '..########..',
    '..#......#..',
    '...#.##.#...',
    '....####....',
    '.....##.....',
    '.....##.....',
    '....#..#....',
    '...#.##.#...',
    '..#.####.#..',
    '..########..',
    '.##########.',
  ],
};

function resolveActiveIcon(value?: HabitIconId, kind: 'action' | 'time' = 'action'): ActiveHabitIconId {
  if (value && value in gothicGlyphs) return value as ActiveHabitIconId;
  return kind === 'time' ? 'timer' : 'book';
}

const glyphPathCache = new Map<ActiveHabitIconId, string>();
function glyphPath(id: ActiveHabitIconId): string {
  const cached = glyphPathCache.get(id);
  if (cached) return cached;
  const parts: string[] = [];
  gothicGlyphs[id].forEach((row, y) => {
    for (let x = 0; x < 12; x++) {
      if (row[x] === '#') parts.push(`M${x} ${y}h1v1h-1z`);
    }
  });
  const d = parts.join('');
  glyphPathCache.set(id, d);
  return d;
}

export function HabitGlyph({ value, kind }: { value?: HabitIconId; kind: 'action' | 'time' }) {
  const id = resolveActiveIcon(value, kind);
  return (
    <svg
      className="habit-pixel-glyph"
      width="24"
      height="24"
      viewBox="0 0 12 12"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path d={glyphPath(id)} fill="currentColor" />
    </svg>
  );
}

export function HabitIconPicker({
  value,
  onChange,
  disabled,
}: {
  value: HabitIconId;
  onChange: (value: HabitIconId) => void;
  disabled: boolean;
}) {
  const activeValue = resolveActiveIcon(value);
  const id = useId(),
    anchor = `--icon-${id.replace(/\W/g, '')}`,
    popup = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  usePopoverPosition(open, popup, trigger, 8);
  useLayoutEffect(() => {
    if (open) popup.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
  }, [open]);

  function keyboard(event: KeyboardEvent) {
    const buttons = Array.from(
        popup.current?.querySelectorAll<HTMLButtonElement>('[data-icon]') ?? [],
      ),
      index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const cols = 4;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % buttons.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + buttons.length) % buttons.length
          : event.key === 'ArrowDown'
            ? (index + cols) % buttons.length
            : event.key === 'ArrowUp'
              ? (index - cols + buttons.length) % buttons.length
              : event.key === 'Home'
                ? index - (index % cols)
                : event.key === 'End'
                  ? Math.min(buttons.length - 1, index - (index % cols) + (cols - 1))
                  : null;
    if (next !== null) {
      event.preventDefault();
      buttons[next]?.focus();
    }
  }

  const currentLabel = habitIcons.find((item) => item.id === activeValue)?.label ?? 'leitura';

  return (
    <div className="habit-icon-field">
      <span className="habit-field-label">ícone</span>
      <button
        ref={trigger}
        type="button"
        className="icon-picker-trigger"
        popoverTarget={id}
        disabled={disabled}
        aria-label="escolher ícone do hábito"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        style={{ anchorName: anchor }}
      >
        <HabitGlyph value={activeValue} kind="action" />
        <span className="icon-picker-sep" aria-hidden="true">
          |
        </span>
        <span className="icon-picker-label">{currentLabel}</span>
      </button>
      <div
        id={id}
        ref={popup}
        popover="auto"
        data-viewport-popover
        role="dialog"
        aria-label="ícone do hábito"
        className="icon-popover"
        style={{ positionAnchor: anchor }}
        onToggle={(event) => setOpen((event.nativeEvent as ToggleEvent).newState === 'open')}
        onKeyDown={(event) => {
          dismissPopoverOnEscape(event, trigger.current);
          if (!event.defaultPrevented) keyboard(event);
        }}
      >
        {open && (
          <>
            <h3>ícone do hábito</h3>
            <div className="icon-picker-grid">
              {habitIcons.map(({ id: iconId, label }) => (
                <button
                  type="button"
                  key={iconId}
                  data-icon={iconId}
                  aria-label={label}
                  title={label}
                  aria-pressed={activeValue === iconId}
                  onClick={() => {
                    if (!disabled) {
                      onChange(iconId);
                      popup.current?.hidePopover();
                      trigger.current?.focus();
                    }
                  }}
                >
                  <HabitGlyph value={iconId} kind="action" />
                  <small>{label}</small>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
