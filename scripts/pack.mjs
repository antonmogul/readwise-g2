// Local packaging only. Uploading, promotion and invitations remain separate.
//
//   npm run pack           the public app   app.json         → readwise-public-<version>-<commit>.ehpk
//   npm run pack:private   a personal build app.private.json → readwise-private-<version>-<commit>.ehpk
//
// The personal build reads its Brain board URL from `.env.private` (untracked,
// `vite build --mode private`) and its manifest from `app.private.json`
// (untracked; start from app.private.example.json). Neither is in the repo.
//
// Refuses uncommitted changes: version 0.1.1 was packed twice from different
// code, and nothing could say which one was on the glasses. `--allow-dirty`
// packs anyway, for a local look, and marks the file name.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { assertPackSafe } from './pack-guard.mjs';
import { APPS, packageName, readManifest, stamp } from './apps.mjs';

const isPrivate = process.argv.includes('--private');
const app = isPrivate ? APPS.private : APPS.public;
const root = new URL('..', import.meta.url);
const at = (path) => new URL(path, root);
const readJSON = (path) => JSON.parse(readFileSync(at(path), 'utf8'));
const manifest = readManifest(app);
const pkg = readJSON('package.json');
const sdk = readJSON('node_modules/@evenrealities/even_hub_sdk/package.json');
const id = stamp(app);

if (id.commit.endsWith('-dirty') && !process.argv.includes('--allow-dirty')) {
  throw new Error('Uncommitted changes: commit first, so the package names the code it holds. '
    + 'For a local look only: npm run pack -- --allow-dirty');
}

if (manifest.min_sdk_version !== sdk.version || pkg.dependencies['@evenrealities/even_hub_sdk'] !== sdk.version) {
  throw new Error('Pin the installed SDK version in both package.json and the manifest before packing');
}

/** The board's host and this app's keys to it, from the untracked .env.private, so the check names none itself. */
const personal = existsSync(at('.env.private')) ? parseEnv(readFileSync(at('.env.private'), 'utf8')) : {};
const { VITE_BOARD_BASE = '', ...keys } = personal;
const privateValues = [URL.canParse(VITE_BOARD_BASE) ? new URL(VITE_BOARD_BASE).hostname : '', ...Object.values(keys)].filter(Boolean);

assertPackSafe({ dist: fileURLToPath(at(app.dist)), manifest, isPrivate, privateValues });
if (isPrivate && !personal.VITE_BOARD_TOKEN) {
  console.warn('No VITE_BOARD_TOKEN in .env.private: if the board wants a token, voice Ask and its summaries will be refused.');
}

// The CLI otherwise derives compatibility from npm latest, which may be a
// different SDK from the one this bundle actually uses.
const out = packageName(id);
const said = execFileSync(fileURLToPath(at('node_modules/.bin/evenhub')), [
  'pack', app.manifest, app.dist, '--sdk-ver', sdk.version, '-o', out,
], { stdio: ['inherit', 'pipe', 'inherit'], cwd: root, encoding: 'utf8' });
// The CLI's own "Next evenhub upload …" is left out: run as printed it takes the
// package id from app.json, so for the personal app it names the public one.
console.log(said.split('\n').filter((line) => !line.startsWith('Next')).join('\n').trim());
console.log(`${manifest.name} ${manifest.version} (${app.edition}, ${manifest.package_id}) → ${out}`);
console.log(`Next: npm run hub -- ${app.edition} upload ${out} -m "<what changed>"`);
