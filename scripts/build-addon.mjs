// Firefox アドオンの中身を dist/addon/ に組み立てる。
// 本体の .user.js をそのまま content script に使うため、写すだけで変換はしない。
// 版がずれたまま署名しないよう、@version・manifest の version・updates.json の最新を照らし、違えば止める。
//
//   node scripts/build-addon.mjs
//   npx web-ext lint --source-dir dist/addon

import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'dist', 'addon');
const USER_SCRIPT = 'imastodon-inline-visibility.user.js';

// アドオンに入れるもの。ライセンスの文書は、.user.js が MIT と Apache-2.0 の両方を含むため一緒に配る
const COPIES = [
  ['addon/manifest.json', 'manifest.json'],
  ['addon/icons', 'icons'],
  [USER_SCRIPT, USER_SCRIPT],
  ['LICENSE', 'LICENSE'],
  ['LICENSES', 'LICENSES'],
  ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
];

function readJson(relPath) {
  return JSON.parse(readFileSync(join(ROOT, relPath), 'utf8'));
}

function readUserScriptVersion() {
  const source = readFileSync(join(ROOT, USER_SCRIPT), 'utf8');

  return source.match(/^\/\/ @version\s+(\S+)$/m)[1];
}

function readLatestUpdateVersion(manifest) {
  const addonId = manifest.browser_specific_settings.gecko.id;
  const updates = readJson('addon/updates.json').addons[addonId].updates;

  return updates.at(-1).version;
}

const manifest = readJson('addon/manifest.json');
const versions = {
  '@version（.user.js）': readUserScriptVersion(),
  'version（addon/manifest.json）': manifest.version,
  '最新の version（addon/updates.json）': readLatestUpdateVersion(manifest),
};
if (new Set(Object.values(versions)).size !== 1) {
  console.error('版がそろっていない：');
  for (const [where, version] of Object.entries(versions)) console.error(`  ${where}: ${version}`);
  process.exit(1);
}

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });
for (const [from, to] of COPIES) {
  cpSync(join(ROOT, from), join(OUT_DIR, to), { recursive: true });
}

console.log(`dist/addon/ に ${manifest.version} を組み立てた`);
