import { paintGardenLife } from './garden-life-scene';
import { gardenActorPose, type GardenWeather } from './garden-motion';
import { gardenPeriod, type GardenChapter, type GardenPeriod } from '../../../shared/domain/garden';

export type SceneState = {
  chapter: GardenChapter['id'];
  stage: number;
  workTime: number;
  skyTime: number;
  working: boolean;
  date: Date;
  detail?: number;
  life?: number;
  study?: number;
  weather?: GardenWeather;
};
const palettes: Record<
  GardenPeriod,
  {
    sky: string;
    far: string;
    near: string;
    cloud: string;
    light: string;
    night: boolean;
    x: number;
  }
> = {
  morning: {
    sky: '#8eaba5',
    far: '#738d83',
    near: '#667864',
    cloud: '#d5d8be',
    light: '#efdab0',
    night: false,
    x: 285,
  },
  afternoon: {
    sky: '#b2a28a',
    far: '#928d70',
    near: '#797a59',
    cloud: '#dac7a4',
    light: '#f0cf8b',
    night: false,
    x: 93,
  },
  night: {
    sky: '#222d40',
    far: '#343c49',
    near: '#39463f',
    cloud: '#4e5968',
    light: '#d2d8c3',
    night: true,
    x: 293,
  },
  late: {
    sky: '#1d2634',
    far: '#293541',
    near: '#303d39',
    cloud: '#3c4a56',
    light: '#bdc9c7',
    night: true,
    x: 105,
  },
};
/** Um quadro local de 384×202. O movimento nunca calcula nem concede experiência. */
export function paintGarden(c: CanvasRenderingContext2D, state: SceneState) {
  const { chapter, stage, workTime: t, skyTime, working, date } = state;
  const detail = state.detail ?? 0;
  const weather = state.weather ?? 'clear';
  const period = gardenPeriod(date.getHours() + date.getMinutes() / 60),
    sky = palettes[period];
  const r = (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  };
  const poly = (points: number[][], color: string) => {
    c.fillStyle = color;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x!, y!) : c.moveTo(x!, y!)));
    c.closePath();
    c.fill();
  };
  const oval = (x: number, y: number, rx: number, ry: number, color: string) => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  };
  const stone = (x: number, y: number, w = 22, h = 9) => {
    r(x, y, w, h, '#756e56');
    r(x, y, w, h - 3, '#a49a7c');
    r(x + 2, y + 1, w - 4, 1, '#c5bba0');
  };
  const column = (x: number, y: number, h: number) => {
    stone(x - 4, y, 20, 6);
    r(x, y - h, 12, h, '#756e56');
    r(x + 1, y - h, 8, h - 2, '#a49a7c');
    r(x + 2, y - h + 1, 2, h - 4, '#c5bba0');
    stone(x - 4, y - h - 5, 20, 5);
  };
  const tree = (x: number, y: number) => {
    r(x - 1, y - 30, 4, 30, '#79694d');
    for (const [dx, dy, w, h] of [
      [0, -40, 18, 12],
      [-11, -31, 17, 10],
      [12, -34, 17, 11],
      [-2, -48, 15, 10],
    ]) {
      r(x + dx! - w! / 2, y + dy!, w!, h!, '#566344');
      r(x + dx! - w! / 2 + 2, y + dy!, w! - 4, 3, '#8d9568');
    }
  };
  const pot = (x: number, y: number) => {
    r(x - 5, y - 9, 10, 3, '#a27454');
    r(x - 3, y - 6, 7, 6, '#865c42');
    r(x, y - 18, 1, 10, '#566344');
    r(x - 4, y - 16, 4, 2, '#8d9568');
    r(x + 1, y - 19, 4, 3, '#b0b981');
  };
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, 384, 202);
  r(0, 0, 384, 202, sky.sky);
  if (sky.night) {
    for (let i = 0; i < 16; i++) {
      c.globalAlpha = 0.35 + 0.25 * (0.5 + 0.5 * Math.sin(skyTime * 0.35 + i * 2));
      r((i * 67 + 29) % 376, 9 + ((i * 23) % 65), 1, 1, sky.light);
    }
    c.globalAlpha = 1;
  }
  const x = sky.x,
    y = period === 'late' ? 35 : 25;
  c.globalAlpha = 0.07;
  oval(x + 8, y + 8, 21, 21, sky.light);
  c.globalAlpha = 1;
  r(x + 3, y, 11, 17, sky.light);
  r(x, y + 3, 17, 11, sky.light);
  r(x - 1, y + 6, 19, 5, sky.light);
  if (sky.night) {
    r(x + 6, y - 2, 13, 14, sky.sky);
    r(x + 10, y + 11, 7, 3, sky.sky);
  }
  c.globalAlpha = 0.35;
  for (let i = 0; i < 3; i++) {
    const cx =
        ((i * 149 + 35 + skyTime * (i === 1 ? 0.32 : 0.5) * (weather === 'breeze' ? 2 : 1)) % 490) -
        50,
      cy = 22 + i * 16;
    r(cx, cy, 43, 3, sky.cloud);
    r(cx + 8, cy - 4, 24, 4, sky.cloud);
    r(cx + 17, cy - 7, 11, 3, sky.cloud);
  }
  c.globalAlpha = 1;
  poly(
    [
      [0, 87],
      [34, 58],
      [65, 73],
      [108, 39],
      [155, 76],
      [208, 49],
      [251, 77],
      [306, 40],
      [350, 68],
      [384, 55],
      [384, 160],
      [0, 160],
    ],
    sky.far,
  );
  poly(
    [
      [0, 112],
      [39, 89],
      [83, 104],
      [128, 70],
      [181, 108],
      [234, 79],
      [296, 98],
      [344, 76],
      [384, 100],
      [384, 160],
      [0, 160],
    ],
    sky.near,
  );
  poly(
    [
      [37, 129],
      [258, 99],
      [353, 135],
      [306, 185],
      [70, 195],
      [20, 163],
    ],
    '#3b3529',
  );
  poly(
    [
      [37, 122],
      [258, 93],
      [353, 129],
      [306, 175],
      [70, 185],
      [20, 153],
    ],
    '#554735',
  );
  poly(
    [
      [37, 122],
      [258, 93],
      [353, 129],
      [306, 167],
      [70, 177],
      [20, 153],
    ],
    '#69664a',
  );
  for (let i = 0; i < 11; i++) {
    r(53 + i * 22, 164 - (i % 3) * 3, 13, 2, '#777458');
    r(60 + i * 22, 128 + (i % 4) * 5, 10, 2, '#79785c');
  }
  for (let i = 0; i < 7; i++) stone(69 + i * 23, 171 - i * 2, 21, 7);
  const restored = chapter !== 'garden' || stage > 0;
  column(69, 118, restored ? 54 : 26);
  column(129, 109, restored ? 54 : 17);
  if (restored) {
    stone(62, 54, 83, 8);
    poly(
      [
        [59, 54],
        [100, 33],
        [148, 54],
      ],
      '#756e56',
    );
    poly(
      [
        [64, 53],
        [100, 38],
        [142, 53],
      ],
      '#a49a7c',
    );
  } else {
    stone(91, 117, 20, 6);
    stone(106, 124, 17, 7);
  }
  if (chapter === 'garden') {
    r(193, 131, 59, 24, '#342d23');
    r(195, 130, 59, 2, '#92866a');
    r(193, 154, 59, 3, '#756e56');
    for (let i = 0; i < 3; i++) {
      const px = 201 + i * 17;
      r(px, 137, 2, 8, '#566344');
      r(px - 3, 136, 4, 2, '#8d9568');
      if (stage > 0) {
        r(px + 1, 129, 2, 12, '#566344');
        r(px + 3, 128, 5, 3, '#b0b981');
      }
    }
  }
  pot(154, 124);
  pot(177, 117);
  if (stage > 0 || chapter !== 'garden') tree(292, 126);
  if (stage > 1) {
    tree(326, 144);
    tree(49, 150);
    pot(158, 151);
    pot(181, 162);
  }
  if (chapter === 'courtyard') {
    poly(
      [
        [160, 139],
        [266, 124],
        [304, 142],
        [198, 158],
      ],
      '#94896d',
    );
    poly(
      [
        [168, 139],
        [266, 127],
        [294, 142],
        [198, 154],
      ],
      '#b7a98a',
    );
    for (let row = 0; row < 3; row++)
      for (let i = 0; i < 8; i++)
        r(
          184 + i * 12 + row * 5,
          137 + row * 5 - i * 0.7,
          5,
          2,
          (i + row) % 2 ? '#776d55' : '#d0bd96',
        );

    for (let i = 0; i < 3; i++) stone(169 + i * 27, 107, 23, 7);
    stone(263, 118, 28, 7);
    stone(270, 105, 14, 14);
    r(271, 105, 12, 2, '#a2b4a0');
    r(276, 93, 2, 15, '#62756e');
    r(272, 93, 10, 2, '#a2b4a0');
    column(323, 150, stage > 0 ? 35 : 19);
  }
  if (chapter === 'library') {
    poly(
      [
        [174, 153],
        [274, 139],
        [301, 151],
        [202, 166],
      ],
      '#80624d',
    );
    poly(
      [
        [183, 153],
        [273, 142],
        [291, 151],
        [203, 162],
      ],
      '#a0815f',
    );
    for (let i = 0; i < 12; i++) r(193 + i * 7, 154 - i * 0.7, 2, 2, '#d5c299');
    column(237, 133, 47);
    column(313, 130, 48);
    stone(231, 79, 96, 7);

    stone(246, 131, 64, 8);
    r(251, 81, 51, 50, '#70563e');
    r(255, 84, 43, 43, '#342d23');
    for (let row = 0; row < 3; row++) {
      r(253, 96 + row * 14, 47, 3, '#a49a7c');
      for (let i = 0; i < (stage + 1) * 2; i++)
        r(258 + i * 6, 86 + row * 14, 4, 10, ['#a27454', '#8d9568', '#798e91'][i % 3]!);
    }
    stone(155, 143, 27, 5);
    r(159, 148, 3, 12, '#756e56');
    r(177, 148, 3, 12, '#756e56');
    r(160, 139, 18, 3, '#e0d3ad');
    if (stage > 0) {
      r(93, 80, 18, 23, '#70563e');
      r(96, 83, 12, 16, '#e0d3ad');
      r(98, 87, 8, 1, '#a99d7e');
      r(98, 91, 8, 1, '#a99d7e');
    }
  }
  if (chapter === 'observatory') {
    oval(280, 132, 39, 12, '#756e56');
    oval(280, 128, 37, 10, '#a49a7c');
    oval(280, 128, 31, 7, '#897f63');
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      r(279 + Math.cos(a) * 33, 127 + Math.sin(a) * 8, 2, 1, '#d2c29b');
    }

    stone(258, 131, 47, 8);
    r(279, 106, 3, 25, '#a49a7c');
    c.strokeStyle = '#c6a76b';
    c.lineWidth = 1;
    for (const angle of [-0.5, 0.5]) {
      c.beginPath();
      c.ellipse(280, 91, 21, 12, angle, 0, Math.PI * 2);
      c.stroke();
    }
    r(278, 89, 4, 4, '#c5bba0');
    if (stage > 0) {
      poly(
        [
          [168, 132],
          [181, 109],
          [184, 111],
          [173, 133],
        ],
        '#a49a7c',
      );
      poly(
        [
          [178, 104],
          [204, 93],
          [208, 100],
          [181, 111],
        ],
        '#b7a682',
      );
      r(168, 132, 23, 2, '#756e56');
    }
    if (stage > 1) {
      stone(93, 98, 24, 4);
      r(97, 76, 16, 21, '#313c48');
      r(104, 81, 1, 10, '#c6a76b');
      r(100, 85, 9, 1, '#c6a76b');
    }
  }
  // Detalhes cosméticos derivados apenas do crédito confirmado.
  if (chapter === 'garden') {
    if (detail >= 1) {
      r(232, 146, 1, 6, '#8da66a');
      r(229, 143, 4, 2, '#b5c78b');
      r(233, 141, 3, 2, '#9bb97c');
    }
    if (detail >= 2) {
      r(238, 152, 10, 2, '#b6a27e');
      pot(264, 153);
    }
    if (detail >= 4) for (let i = 0; i < 5; i++) stone(159 + i * 16, 164 - i * 2, 13, 4);
    if (detail >= 6) {
      stone(295, 153, 26, 5);
      for (let i = 0; i < 4; i++) {
        r(281 + i * 7, 152, 1, 4, '#566344');
        r(279 + i * 7, 150, 4, 2, '#c9b59b');
      }
    }
  }
  if (chapter === 'courtyard') {
    if (detail >= 1)
      for (let i = 0; i < 7; i++)
        r(177 + i * 10, 145 + (i % 2) * 3, 5, 2, i % 2 ? '#b7ab8b' : '#86785c');
    if (detail >= 2) {
      stone(221, 163, 30, 5);
      r(223, 168, 3, 5, '#756e56');
      r(245, 168, 3, 5, '#756e56');
    }
    if (detail >= 4) {
      for (let i = 0; i < 3; i++) {
        r(273 + i * 3, 98 + Math.floor((skyTime * 4 + i * 3) % 12), 1, 3, '#aec5bc');
      }
      oval(277, 116, 9, 2, '#839c92');
    }
    if (detail >= 5) {
      r(153, 131, 2, 17, '#65573e');
      r(150, 126, 8, 5, '#bda573');
    }
    if (detail >= 6) {
      pot(179, 114);
      pot(231, 107);
      r(166, 100, 72, 2, '#d2c29b');
    }
  }
  if (chapter === 'library') {
    if (detail >= 1) {
      r(161, 135, 10, 3, '#cbbd97');
      r(163, 132, 11, 3, '#e0d3ad');
    }
    if (detail >= 2) {
      stone(182, 159, 13, 4);
      r(185, 163, 2, 6, '#756e56');
    }
    if (detail >= 4) {
      r(311, 107, 20, 25, '#70563e');
      r(313, 109, 16, 20, '#c8b792');
      for (let i = 0; i < 3; i++) r(316, 112 + i * 5, 8 + i, 1, '#8c805e');
    }
    if (detail >= 5) {
      r(238, 119, 2, 15, '#6b5b43');
      r(234, 114, 9, 5, '#c7b275');
    }
    if (detail >= 6) {
      r(206, 155, 45, 9, '#8d6e50');
      for (let i = 0; i < 8; i++) r(208 + i * 5, 156, 2, 1, '#c6b58f');
    }
  }
  if (chapter === 'observatory') {
    if (detail >= 1) {
      stone(213, 151, 25, 4);
      r(215, 146, 20, 5, '#c9bb96');
      r(224, 147, 1, 3, '#695f49');
    }
    if (detail >= 2) {
      r(250, 146, 12, 3, '#a89a78');
      r(254, 137, 3, 9, '#756e56');
    }
    if (detail >= 4) {
      r(304, 151, 19, 10, '#35444c');
      for (let i = 0; i < 4; i++) r(307 + i * 3, 154 + (i % 2) * 3, 1, 1, '#d8c997');
    }
    if (detail >= 5) {
      pot(224, 123);
      r(242, 139, 2, 13, '#756e56');
      r(239, 134, 8, 5, '#c3ac73');
    }
    if (detail >= 6) {
      const charts = [
        [
          [0, 1],
          [6, 0],
          [10, 7],
          [16, 5],
        ],
        [
          [0, 5],
          [5, 0],
          [11, 6],
          [16, 1],
        ],
        [
          [0, 0],
          [4, 7],
          [10, 2],
          [16, 7],
        ],
        [
          [0, 7],
          [4, 0],
          [12, 0],
          [16, 6],
        ],
      ];
      const points = charts[(state.study ?? 0) % charts.length]!;
      c.strokeStyle = '#8c9c9d';
      c.lineWidth = 1;
      c.beginPath();
      points.forEach(([px, py], i) => {
        if (i) c.lineTo(304 + px!, 84 + py!);
        else c.moveTo(304 + px!, 84 + py!);
      });
      c.stroke();
      points.forEach(([px, py]) => r(303 + px!, 83 + py!, 2, 2, '#dbd3ad'));
    }
  }
  paintGardenLife(c, chapter, state.life ?? 0, skyTime, period);
  const pose = gardenActorPose(chapter, t, working);
  const ax = pose.x,
    ay = pose.y,
    dir = pose.dir,
    task = pose.task;
  const q = pose.phase;
  const step = Math.floor(t * 5) % 4,
    bend = task === 'plant' || task === 'harvest' ? Math.round(5 * pose.edge) : 0,
    bob = task === 'walk' || task === 'carry' ? step % 2 : 0;
  c.save();
  c.globalAlpha = 0.22;
  oval(Math.round(ax), Math.round(ay) + 1, 5, 1, '#24231d');
  c.restore();
  c.save();
  c.translate(Math.round(ax), Math.round(ay) + bob);
  c.scale(dir, 1);
  const head = -31 + bend;
  r(-5, head + 2, 9, 9, '#d6af7e');
  r(-6, head, 10, 3, '#42392d');
  r(-6, head + 2, 2, 5, '#42392d');
  r(1, head + 5, 1, working && t % 5.8 > 5.65 ? 1 : 2, '#2c2923');
  r(-2, head + 11, 4, 2, '#d6af7e');
  r(-5, -18 + bend, 9, 12 - bend, '#a99d7e');
  r(-5, -18 + bend, 4, 10 - bend, '#e0d3ad');
  r(-5, -8, 9, 1, '#a99d7e');
  if (task === 'plant' || task === 'harvest') {
    r(-7, -5, 8, 3, '#a99d7e');
    r(-7, -3, 4, 3, '#514333');
    r(1, -4, 5, 3, '#514333');
  } else {
    const stride = task === 'walk' || task === 'carry' ? [0, 2, 0, -2][step]! : 0;
    r(-4 + stride, -6, 3, 5, '#ae805d');
    r(1 - stride, -6, 3, 5, '#d6af7e');
    r(-5 + stride, -1, 5, 2, '#514333');
    r(1 - stride, -1, 5, 2, '#514333');
  }
  if (task === 'plant' || task === 'harvest') {
    const reach = step < 2 ? 0 : 3;
    r(3, -13, 4, 3, '#d6af7e');
    r(6, -11, 2, 5 + reach, '#d6af7e');
    r(7, -5 + reach, 4, 2, '#d6af7e');
    if (q < 5.3) r(8, -7 + reach, 2, 2, '#c6a76b');
    if (task === 'harvest') {
      r(9, -4, 7, 4, '#a4865e');
      r(10, -6, 2, 3, '#96a270');
    }
  } else if (task === 'water') {
    r(3, -16, 6, 3, '#d6af7e');
    r(8, -15, 2, 5, '#ae805d');
    r(9, -12, 7, 6, '#62756e');
    r(14, -14, 3, 3, '#a2b4a0');
    r(15, -10, 5, 2, '#a2b4a0');
    for (let i = 0; i < 3; i++) r(19 + i, -7 + ((step + i) % 4) * 2, 1, 2, '#b0c8b9');
  } else if (task === 'polish') {
    const shift = Math.round(Math.sin(q * 4) * 3);
    r(3, -15, 7, 3, '#d6af7e');
    r(9 + shift, -12, 5, 3, '#d8c9a6');
  } else if (task === 'sketch') {
    r(3, -16, 4, 3, '#d6af7e');
    r(5, -17, 11, 7, '#d5c7a3');
    r(9 + Math.round(Math.sin(q * 3) * 2), -20, 1, 6, '#78664b');
  } else if (task === 'build') {
    const stroke = (Math.sin(q * Math.PI * 1.7) + 1) / 2;
    r(3, -18, 5, 3, '#d6af7e');
    r(7, -17, 3, 5, '#ae805d');
    c.save();
    c.translate(8, -16);
    c.rotate(-1.6 + stroke * 1.6);
    r(0, -2, 13, 2, '#a68e68');
    r(10, -5, 4, 8, '#c5bba0');
    c.restore();
    if (stroke > 0.92) {
      r(19, -3, 1, 1, '#d9c8a3');
      r(22, -5, 1, 1, '#b9a77f');
    }
  } else if (task === 'sweep') {
    const shift = Math.round(Math.sin(q * 3) * 3);
    r(3, -16, 7, 3, '#d6af7e');
    r(8, -17, 2, 17, '#a68e68');
    r(6 + shift, -1, 9, 3, '#b6a077');
  } else if (task === 'shelve') {
    const lift = Math.round(3 * Math.sin(q * 2));
    r(3, -18 - lift, 7, 3, '#d6af7e');
    r(8, -24 - lift, 5, 9, '#a27454');
    r(9, -23 - lift, 1, 7, '#d8c79d');
  } else if (task === 'read') {
    r(3, -16, 4, 3, '#d6af7e');
    r(5, -17, 9, 6, '#d5c7a3');
    r(9, -17, 1, 6, '#938369');
  } else if (task === 'observe') {
    r(3, -23, 7, 3, '#d6af7e');
    r(8, -26, 9, 3, '#b7a682');
    r(15, -27, 3, 5, '#6b736d');
  } else if (task === 'carry') {
    r(3, -17, 5, 4, '#d6af7e');
    r(6, -14, 11, 6, chapter === 'library' ? '#a27454' : '#b4a486');
    r(7, -14, 9, 1, '#d7c7a2');
  } else {
    const swing = task === 'walk' ? [-2, 0, 2, 0][step]! : 0;
    r(-5, -16, 3, 4, '#e0d3ad');
    r(-6, -12 + swing, 3, 6, '#ae805d');
    r(4, -15, 3, 4, '#d6af7e');
    r(5, -12 - swing, 2, 5, '#d6af7e');
  }
  c.restore();
  if (sky.night) {
    c.save();
    c.globalAlpha = 0.2;
    poly(
      [
        [37, 122],
        [258, 93],
        [353, 129],
        [353, 135],
        [306, 185],
        [70, 195],
        [20, 163],
        [20, 153],
      ],
      '#102039',
    );
    c.restore();
    for (const lx of [149, 281]) {
      r(lx, 144, 2, 9, '#756e56');
      r(lx - 2, 139, 6, 6, '#b59152');
      r(lx - 1, 140, 4, 3, '#ead6a1');
    }
  }
  if (weather === 'rain') {
    c.globalAlpha = 0.28;
    for (let i = 0; i < 36; i++) {
      const px = (i * 53 + skyTime * 15) % 384;
      const py = (i * 31 + skyTime * 65) % 190;
      r(px, py, 1, 3, '#c1cfc4');
    }
    c.globalAlpha = 1;
  } else if (weather === 'breeze') {
    for (let i = 0; i < 5; i++) {
      const px = 260 + ((skyTime * 8 + i * 19) % 75);
      const py = 118 + Math.sin(skyTime + i) * 5 + i * 4;
      r(px, py, 2, 1, '#a5b17d');
    }
  }
}
