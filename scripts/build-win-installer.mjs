import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const payloadDir = resolve(root, 'src-tauri/installer/.generated-payload');
await mkdir(payloadDir, { recursive: true });

// Garante placeholders válidos antes da primeira compilação do workspace
const placeholderZz = deflateSync(Buffer.from('placeholder'), { level: 9 });
for (const name of ['krono.exe.zz', 'uninstaller.exe.zz']) {
  const p = join(payloadDir, name);
  if (!existsSync(p)) await writeFile(p, placeholderZz);
}
const metaPath = join(payloadDir, 'meta.json');
if (!existsSync(metaPath)) {
  await writeFile(
    metaPath,
    JSON.stringify({
      version,
      appSha256: '',
      uninstallSha256: '',
      estimatedSizeKb: 12000,
    }),
  );
}

function run(cmd, args, label) {
  console.log(`\n▶ ${label}`);
  const isNpx = cmd === 'npx' && process.platform === 'win32';
  const res = spawnSync(isNpx ? 'cmd.exe' : cmd, isNpx ? ['/d', '/s', '/c', 'npx', ...args] : args, {
    cwd: root,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`Falha em "${label}" (código ${res.status})`);
  }
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

// 1. Compila o aplicativo principal Krono.exe (Tauri release LTO sem NSIS)
run('npx', ['tauri', 'build', '--no-bundle'], `Compilando Krono ${version} (binário nativo)`);

// 2. Compila o Desinstalador nativo (Uninstall Krono.exe)
run(
  'cargo',
  [
    'build',
    '--release',
    '--manifest-path',
    'src-tauri/Cargo.toml',
    '-p',
    'krono-installer',
    '--bin',
    'krono-uninstaller',
  ],
  'Compilando Desinstalador Nativo (Uninstall Krono.exe)',
);

// 3. Compacta os payloads reais em Zlib nível 9 e registra digests SHA-256
const appExePath = resolve(root, 'src-tauri/target/release/krono.exe');
const uninstExePath = resolve(root, 'src-tauri/target/release/krono-uninstaller.exe');

const appBytes = await readFile(appExePath);
const uninstBytes = await readFile(uninstExePath);

const appSha256 = sha256(appBytes);
const uninstallSha256 = sha256(uninstBytes);
const estimatedSizeKb = Math.ceil((appBytes.length + uninstBytes.length) / 1024);

console.log(`\n✔ Compactando payloads e gravando digests SHA-256...`);
await writeFile(join(payloadDir, 'krono.exe.zz'), deflateSync(appBytes, { level: 9 }));
await writeFile(join(payloadDir, 'uninstaller.exe.zz'), deflateSync(uninstBytes, { level: 9 }));
await writeFile(
  metaPath,
  JSON.stringify(
    {
      version,
      appSha256,
      uninstallSha256,
      estimatedSizeKb,
    },
    null,
    2,
  ),
);

// 4. Compila o Instalador Autocontido (krono-setup.exe) com os payloads embutidos
run(
  'cargo',
  [
    'build',
    '--release',
    '--manifest-path',
    'src-tauri/Cargo.toml',
    '-p',
    'krono-installer',
    '--bin',
    'krono-setup',
  ],
  `Compilando Instalador Nativo Autocontido (Krono ${version})`,
);

// 5. Copia para artifacts/experimental (ou artifacts/packages em versões estáveis)
const setupBuilt = resolve(root, 'src-tauri/target/release/krono-setup.exe');
const isExperimental = /\.\d{2,}$/.test(version) && Number(version.split('.')[2]) >= 90;
const outDir = resolve(root, isExperimental ? 'artifacts/experimental' : 'artifacts/packages');
await mkdir(outDir, { recursive: true });

const outName = isExperimental
  ? `Krono-Experimental-${version}-x64.exe`
  : `Krono-Setup-${version}-x64.exe`;
const finalInstaller = join(outDir, outName);
await copyFile(setupBuilt, finalInstaller, constants.COPYFILE_EXCL);

const finalBytes = await readFile(finalInstaller);
const finalHash = sha256(finalBytes);
const finalStat = await stat(finalInstaller);

console.log(`\n========================================================`);
console.log(`  Instalador Nativo Gerado com Sucesso!`);
console.log(`  Arquivo : ${finalInstaller}`);
console.log(`  Tamanho : ${finalStat.size} bytes (${(finalStat.size / (1024 * 1024)).toFixed(2)} MiB)`);
console.log(`  SHA-256 : ${finalHash}`);
console.log(`========================================================\n`);
