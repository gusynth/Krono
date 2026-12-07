import { gardenChapters, gardenProgress, type GardenChapter } from './garden';

/** Additive scenery discoveries, never a second XP balance or a reward for visiting. */
export const gardenLifeDiscoveries = [
  {
    id: 'butterflies',
    chapter: 'garden',
    minutes: 25,
    name: 'Borboletas no canteiro',
    description: 'Pequenas visitas entre as primeiras mudas.',
  },
  {
    id: 'cat',
    chapter: 'garden',
    minutes: 100,
    name: 'Um gato no caminho',
    description: 'Um novo companheiro encontra um lugar ao sol.',
  },
  {
    id: 'lavender',
    chapter: 'garden',
    minutes: 200,
    name: 'Canteiro em flor',
    description: 'Flores passam a acompanhar o caminho de pedra.',
  },
  {
    id: 'doves',
    chapter: 'courtyard',
    minutes: 400,
    name: 'Pássaros no pátio',
    description: 'O movimento da fonte começa a atrair visitantes.',
  },
  {
    id: 'basin',
    chapter: 'courtyard',
    minutes: 650,
    name: 'Água para os visitantes',
    description: 'Uma pequena bacia ganha espaço perto da fonte.',
  },
  {
    id: 'vine',
    chapter: 'courtyard',
    minutes: 800,
    name: 'Folhas entre as colunas',
    description: 'A trepadeira encontra apoio nas pedras restauradas.',
  },
  {
    id: 'owl',
    chapter: 'library',
    minutes: 1000,
    name: 'A guardiã dos livros',
    description: 'Uma coruja se acomoda perto das estantes.',
  },
  {
    id: 'herbs',
    chapter: 'library',
    minutes: 1250,
    name: 'Ervas na janela',
    description: 'Pequenos vasos dividem espaço com os pergaminhos.',
  },
  {
    id: 'lamp',
    chapter: 'library',
    minutes: 1650,
    name: 'Luz de leitura',
    description: 'Uma luminária acompanha as leituras mais longas.',
  },
  {
    id: 'moths',
    chapter: 'observatory',
    minutes: 1900,
    name: 'Visitantes do terraço',
    description: 'Pequenas mariposas encontram os instrumentos celestes.',
  },
  {
    id: 'moonflowers',
    chapter: 'observatory',
    minutes: 2250,
    name: 'Flores do terraço',
    description: 'Um canteiro nasce junto ao observatório.',
  },
  {
    id: 'nest',
    chapter: 'observatory',
    minutes: 2800,
    name: 'Um abrigo nas alturas',
    description: 'A coruja ganha um lugar para observar o horizonte.',
  },
] as const;

export function gardenLife(eligibleMs: number, chapter: GardenChapter['id']) {
  const progress = gardenProgress(eligibleMs);
  const entries = gardenLifeDiscoveries.map((item) => ({
    ...item,
    unlocked: progress.minutes >= item.minutes,
  }));
  const local = entries.filter((item) => item.chapter === chapter);
  const next = entries.find((item) => !item.unlocked) ?? null;
  const previousMinutes = [...entries].reverse().find((item) => item.unlocked)?.minutes ?? 0;
  return {
    entries,
    local,
    localCount: local.filter((item) => item.unlocked).length,
    total: entries.filter((item) => item.unlocked).length,
    next,
    fraction: next
      ? Math.min(1, (eligibleMs / 60000 - previousMinutes) / (next.minutes - previousMinutes))
      : 1,
    remainingMs: next ? Math.max(0, next.minutes * 60000 - eligibleMs) : 0,
    chapters: gardenChapters,
  };
}
