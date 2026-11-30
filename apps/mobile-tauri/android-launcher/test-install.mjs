// Run from apps/mobile-tauri after tauri android init. Only the temp copy is modified.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const main = 'src-tauri/gen/android/app/src/main';
const tmp = mkdtempSync('android-launcher/.verify-');
const read = (root, name) => readFileSync(join(root, name));
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? files(join(dir, e.name)).map(f => join(e.name, f)) : [e.name]);
}
try {
  cpSync(join(main, 'res'), join(tmp, 'res'), { recursive: true });
  copyFileSync(join(main, 'AndroidManifest.xml'), join(tmp, 'AndroidManifest.xml'));
  const before = new Map(files(tmp).map(f => [f, read(tmp, f)]));
  const install = () => execFileSync('java', ['-Djava.awt.headless=true', 'android-launcher/LauncherIcons.java', 'install', tmp], { stdio: 'inherit' });
  install();
  const iconRoot = 'src-tauri/icons/android';
  const owned = new Set(files(iconRoot).map(f => join('res', f)));
  for (const f of files(iconRoot)) {
    const installed = read(tmp, join('res', f)), expected = read(iconRoot, f);
    if (f.endsWith('.xml')) assert.equal(installed.toString(), expected.toString().replaceAll('\r\n', '\n'), f);
    else assert.deepEqual(installed, expected, f);
  }
  for (const [f, bytes] of before) if (!owned.has(f) && f !== 'AndroidManifest.xml') assert.deepEqual(read(tmp, f), bytes, f);
  const manifest = read(tmp, 'AndroidManifest.xml').toString();
  for (const attr of ['android:icon="@mipmap/ic_launcher"', 'android:roundIcon="@mipmap/ic_launcher_round"']) assert.equal(manifest.split(attr).length, 2);
  const snapshot = new Map(files(tmp).map(f => [f, read(tmp, f)]));
  install();
  for (const [f, bytes] of snapshot) assert.deepEqual(read(tmp, f), bytes, f);
  if (process.argv[2]) execFileSync(process.argv[2], ['compile', '--dir', join(tmp, 'res'), '-o', join(tmp, 'compiled.zip')], { stdio: 'inherit' });
  console.log(`Verified ${owned.size} launcher resources, manifest references, preservation of unrelated resources and repeat installation.`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
