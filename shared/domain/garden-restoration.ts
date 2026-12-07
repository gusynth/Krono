import { gardenChapters, gardenProgress, type GardenChapter } from './garden';

const milestones = {
  garden: [
    [25, 'Primeira muda'],
    [50, 'Canteiro cuidado'],
    [75, 'Colunas restauradas'],
    [150, 'Caminho de pedra'],
    [210, 'Oliveiras e vasos'],
    [300, 'Jardim restaurado'],
  ],
  courtyard: [
    [350, 'Mosaico iniciado'],
    [420, 'Bancos de pedra'],
    [450, 'Colunata erguida'],
    [600, 'Fonte em movimento'],
    [720, 'Pátio iluminado'],
    [900, 'Pátio restaurado'],
  ],
  library: [
    [950, 'Primeiros pergaminhos'],
    [1050, 'Mesa de leitura'],
    [1125, 'Estantes organizadas'],
    [1350, 'Arquivo de mapas'],
    [1530, 'Sala iluminada'],
    [1800, 'Biblioteca restaurada'],
  ],
  observatory: [
    [1850, 'Primeiro mapa do céu'],
    [1950, 'Instrumentos preparados'],
    [2100, 'Telescópio montado'],
    [2400, 'Carta celeste'],
    [2640, 'Terraço iluminado'],
    [3000, 'Observatório restaurado'],
  ],
} as const;

/** Cada descoberta vem do histórico confirmado; visitas e animações não escrevem progresso. */
export function gardenRestoration(eligibleMs: number, id: GardenChapter['id']) {
  const progress = gardenProgress(eligibleMs);
  const chapter = gardenChapters.find((chapter) => chapter.id === id)!;
  const unlocked = progress.minutes >= chapter.minutes;
  const discoveries = milestones[id].map(([minutes, name]) => ({
    id: `${id}:${minutes}`,
    name,
    minutes,
    completed: unlocked && progress.minutes >= minutes,
  }));
  const completed = discoveries.filter((item) => item.completed);
  const next = discoveries.find((item) => !item.completed);
  const study = Math.max(0, Math.floor((progress.minutes - 3000) / 600));
  return {
    chapter,
    unlocked,
    discoveries,
    completed,
    next,
    detail: completed.length,
    stage:
      progress.minutes >= chapter.endMinutes ? 2 : progress.chapter.id === id ? progress.stage : 0,
    fraction: unlocked
      ? Math.min(1, (progress.minutes - chapter.minutes) / (chapter.endMinutes - chapter.minutes))
      : 0,
    remainingMinutes: next ? Math.max(0, next.minutes - progress.minutes) : 0,
    study,
    studyRemainingMinutes: 600 - (Math.max(0, progress.minutes - 3000) % 600),
  };
}
