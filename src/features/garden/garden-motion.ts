import type { GardenChapter } from '../../../shared/domain/garden';

export type GardenTask =
  | 'harvest'
  | 'polish'
  | 'sketch'
  | 'walk'
  | 'plant'
  | 'water'
  | 'build'
  | 'sweep'
  | 'read'
  | 'shelve'
  | 'observe'
  | 'carry'
  | 'idle';
export type GardenWeather = 'clear' | 'breeze' | 'rain';
const routes: Record<
  GardenChapter['id'],
  { x: number; y: number; task: GardenTask; duration: number }[]
> = {
  garden: [
    { x: 135, y: 127, task: 'walk', duration: 4 },
    { x: 205, y: 153, task: 'plant', duration: 4 },
    { x: 205, y: 153, task: 'water', duration: 4 },
    { x: 205, y: 153, task: 'harvest', duration: 5 },
    { x: 205, y: 153, task: 'carry', duration: 5 },
    { x: 109, y: 128, task: 'build', duration: 6 },
    { x: 109, y: 128, task: 'walk', duration: 4 },
  ],
  courtyard: [
    { x: 135, y: 127, task: 'walk', duration: 5 },
    { x: 224, y: 144, task: 'sweep', duration: 5 },
    { x: 224, y: 144, task: 'carry', duration: 4 },
    { x: 307, y: 154, task: 'build', duration: 6 },
    { x: 307, y: 154, task: 'polish', duration: 5 },
    { x: 307, y: 154, task: 'walk', duration: 6 },
    { x: 267, y: 134, task: 'water', duration: 5 },
    { x: 267, y: 134, task: 'walk', duration: 6 },
  ],
  library: [
    { x: 135, y: 127, task: 'carry', duration: 6 },
    { x: 266, y: 143, task: 'shelve', duration: 6 },
    { x: 266, y: 143, task: 'walk', duration: 5 },
    { x: 165, y: 157, task: 'read', duration: 7 },
    { x: 165, y: 157, task: 'sketch', duration: 6 },
    { x: 165, y: 157, task: 'walk', duration: 4 },
  ],
  observatory: [
    { x: 135, y: 127, task: 'walk', duration: 4 },
    { x: 180, y: 145, task: 'observe', duration: 8 },
    { x: 180, y: 145, task: 'walk', duration: 5 },
    { x: 263, y: 141, task: 'build', duration: 5 },
    { x: 263, y: 141, task: 'carry', duration: 5 },
    { x: 135, y: 127, task: 'read', duration: 6 },
    { x: 135, y: 127, task: 'sketch', duration: 6 },
  ],
};
export function gardenActorPose(chapter: GardenChapter['id'], seconds: number, working: boolean) {
  const route = routes[chapter];
  const duration = route.reduce((sum, point) => sum + point.duration, 0);
  let time = ((seconds % duration) + duration) % duration;
  for (let i = 0; i < route.length; i++) {
    const point = route[i]!;
    if (time >= point.duration) {
      time -= point.duration;
      continue;
    }
    const next = route[(i + 1) % route.length]!;
    const moving = point.task === 'walk' || point.task === 'carry';
    const f = moving ? time / point.duration : 0;
    const edge = Math.min(1, time * 2, (point.duration - time) * 2);
    return {
      x: point.x + (next.x - point.x) * f,
      y: point.y + (next.y - point.y) * f,
      dir: next.x < point.x ? -1 : 1,
      task: working ? point.task : ('idle' as GardenTask),
      phase: time,
      edge,
      duration,
    };
  }
  throw new Error('INVALID_GARDEN_ROUTE');
}
