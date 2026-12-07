import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/*
 * Monograma K gótico livre 16x16 (10x12 + contorno 1px preto 8-direções, fundo transparente) —
 * mesma geometria de esporas e degradê osso->cinza da wordmark KRONO, sem quadrado branco em volta.
 */
const K_ROWS = [
  '11111..111',
  '.111..111.',
  '.111.111..',
  '.111111...',
  '.11111....',
  '111111....',
  '.111111...',
  '.111.111..',
  '.111..111.',
  '.111...111',
  '.111...111',
  '11111..111',
];

const SHADE_KEYS = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11'];

// Silhueta pura em osso claro para System Tray (16x16 com contorno 1px preto)
const TRAY_K_16 = Array.from({ length: 16 }, (_, y) =>
  Array.from({ length: 16 }, (_, x) => {
    const ky = y - 2;
    const kx = x - 3;
    if (ky >= 0 && ky < 12 && kx >= 0 && kx < 10 && K_ROWS[ky][kx] === '1') {
      return 'W';
    }
    return '.';
  }),
);

// Silhueta K livre em degradê osso->cinza sobre fundo transparente (Taskbar / Executável)
const APP_ICON_16 = Array.from({ length: 16 }, (_, y) =>
  Array.from({ length: 16 }, (_, x) => {
    const ky = y - 2;
    const kx = x - 3;
    if (ky >= 0 && ky < 12 && kx >= 0 && kx < 10 && K_ROWS[ky][kx] === '1') {
      return SHADE_KEYS[ky];
    }
    return '.';
  }),
);

const PALETTE = {
  '.': [0, 0, 0, 0],
  K: [0, 0, 0, 255],
  V: [5, 5, 5, 255], // fundo retrato (#050505)
  E: [28, 28, 28, 255], // moldura interna (#1C1C1C)
  F: [52, 52, 52, 255], // cinza carvão (#343434)
  M: [96, 96, 96, 255], // cinza médio (#606060)
  A: [156, 156, 156, 255], // cinza prata/cinza osso (#9C9C9C)
  B: [212, 212, 212, 255], // osso suave (#D4D4D4)
  W: [245, 245, 245, 255], // osso puro (#F5F5F5)
  G: [52, 211, 116, 255], // verde espectral (#34D374)
  D: [20, 83, 45, 255], // verde abissal (#14532D)
  R: [220, 38, 38, 255], // vermelho carmesim (#DC2626)
  C: [127, 29, 29, 255], // carmesim escuro (#7F1D1D)
  S0: [245, 245, 245, 255],
  S1: [236, 236, 236, 255],
  S2: [224, 224, 224, 255],
  S3: [208, 208, 208, 255],
  S4: [190, 190, 190, 255],
  S5: [172, 172, 172, 255],
  S6: [154, 154, 154, 255],
  S7: [148, 148, 148, 255],
  S8: [136, 136, 136, 255],
  S9: [124, 124, 124, 255],
  S10: [112, 112, 112, 255],
  S11: [100, 100, 100, 255],
};

/*
 * 12 Monstrinhos 16-bit Dark-Cute do Krono (sprites 24x24 montados em retrato 32x32 -> 256x256 PNG).
 * Paleta estrita: Preto/Carvão (K/V/F/M), Osso (W/B/A), Verde Espectral (G/D) e Carmesim (R/C).
 */
// CRC32 para chunks PNG
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function rasterizeGridPng(grid, size, { trayOutline = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const gSize = grid.length;
  for (let y = 0; y < size; y++) {
    const gy = Math.floor((y * gSize) / size);
    const row = grid[gy];
    for (let x = 0; x < size; x++) {
      const gx = Math.floor((x * gSize) / size);
      let ch = row[gx];
      if (trayOutline && ch === '.') {
        let nearFill = false;
        for (let dy = -1; dy <= 1 && !nearFill; dy++) {
          for (let dx = -1; dx <= 1 && !nearFill; dx++) {
            if (dx === 0 && dy === 0) continue;
            const n = grid[gy + dy]?.[gx + dx];
            if (n && n !== '.') nearFill = true;
          }
        }
        if (nearFill) ch = 'K';
      }
      const [r, g, b, a] = PALETTE[ch] ?? PALETTE['.'];
      const idx = (y * size + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = a;
    }
  }
  return encodePng(size, size, rgba);
}

function encodeIco(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICON
  header.writeUInt16LE(pngEntries.length, 4);

  const dir = Buffer.alloc(pngEntries.length * 16);
  let offset = 6 + dir.length;
  for (let i = 0; i < pngEntries.length; i++) {
    const { size, png } = pngEntries[i];
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
  }
  return Buffer.concat([header, dir, ...pngEntries.map((e) => e.png)]);
}

function softPulseOsc(phase, oddMix = 0.28) {
  return Math.sin(phase) + oddMix * Math.sin(phase * 3) + oddMix * 0.35 * Math.sin(phase * 5);
}

function generateOmniCompleteWav() {
  const sampleRate = 44100;
  const durationSec = 1.12;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(totalSamples * 2);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;

    if (t >= 0.0 && t <= 0.095) {
      const env = Math.min(1, t / 0.005) * Math.exp(-38 * t);
      sample += 0.28 * env * softPulseOsc(2 * Math.PI * 659.25 * t, 0.32);
    }

    if (t >= 0.11 && t <= 0.215) {
      const dt = t - 0.11;
      const env = Math.min(1, dt / 0.005) * Math.exp(-34 * dt);
      sample += 0.32 * env * softPulseOsc(2 * Math.PI * 987.77 * dt, 0.28);
    }

    if (t >= 0.23) {
      const dt = t - 0.23;
      const env = Math.min(1, dt / 0.018) * Math.exp(-4.4 * dt);
      const chord =
        0.48 * softPulseOsc(2 * Math.PI * 329.63 * dt, 0.14) +
        0.34 * softPulseOsc(2 * Math.PI * 493.88 * dt, 0.12) +
        0.24 * Math.sin(2 * Math.PI * 739.99 * dt) +
        0.09 * Math.sin(2 * Math.PI * 1318.5 * dt);
      sample += 0.36 * env * chord;
    }

    if (t > durationSec - 0.03) {
      sample *= Math.max(0, (durationSec - t) / 0.03);
    }

    const clamped = Math.max(-0.85, Math.min(0.85, sample));
    pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function writeAsset(relPath, buffer) {
  const abs = resolve(ROOT, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, buffer);
  console.log(`Generated ${relPath} (${buffer.length} bytes)`);
}

// 1. Ícones de Barra de Tarefas, Executável e System Tray (Silhueta K Gótica Livre com contorno 1px preto)
const png16 = rasterizeGridPng(APP_ICON_16, 16, { trayOutline: true });
const png32 = rasterizeGridPng(APP_ICON_16, 32, { trayOutline: true });
const png48 = rasterizeGridPng(APP_ICON_16, 48, { trayOutline: true });
const png128 = rasterizeGridPng(APP_ICON_16, 128, { trayOutline: true });
const png256 = rasterizeGridPng(APP_ICON_16, 256, { trayOutline: true });
const png512 = rasterizeGridPng(APP_ICON_16, 512, { trayOutline: true });
const tray32 = rasterizeGridPng(TRAY_K_16, 32, { trayOutline: true });

writeAsset('src-tauri/icons/tray-light.png', tray32);
writeAsset('src-tauri/icons/32x32.png', png32);
writeAsset('src-tauri/icons/128x128.png', png128);
writeAsset('src-tauri/icons/128x128@2x.png', png256);
writeAsset('src-tauri/icons/icon.png', png512);
writeAsset(
  'src-tauri/icons/icon.ico',
  encodeIco([
    { size: 16, png: png16 },
    { size: 32, png: png32 },
    { size: 48, png: png48 },
    { size: 128, png: png128 },
    { size: 256, png: png256 },
  ]),
);

writeAsset('assets/desktop/complete.wav', generateOmniCompleteWav());
