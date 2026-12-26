import { execFileSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';

delete process.env.LISTING_GUARD_DEV;
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { stdio: 'inherit' });
await build({ mode: 'production' });

const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
if (!/^\d+(?:\.\d+){1,3}$/u.test(manifest.version)) throw new Error('Invalid extension version');
if (manifest.permissions.includes('downloads')) throw new Error('Cannot package a fixture capture build');
const archive = resolve(`listing-guard-extension-${manifest.version}.zip`);

if (process.platform === 'win32') {
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Compress-Archive -Path ./dist/* -DestinationPath $env:LISTING_GUARD_ARCHIVE -Force'], {
    stdio: 'inherit', env: { ...process.env, LISTING_GUARD_ARCHIVE: archive },
  });
} else {
  await rm(archive, { force: true });
  execFileSync('zip', ['-qr', archive, '.'], { cwd: 'dist', stdio: 'inherit' });
}

console.log(archive);
