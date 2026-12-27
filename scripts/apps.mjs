// The two apps this repository builds, in one place: which manifest each is
// packed from, where its build goes, and what its package is called.
//
// They used to share `dist/`, so packing `app.json` by hand after a private
// build produced a public package full of private code, and they shared a name,
// so two installed copies could not be told apart (audit, 2026-12-27).
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url);

export const APPS = {
  public: { edition: 'public', manifest: 'app.json', dist: 'dist-public' },
  private: { edition: 'private', manifest: 'app.private.json', dist: 'dist-private' },
};

/** `vite build --mode private` is the personal app; everything else is the public one. */
export const appFor = (mode) => (mode === 'private' ? APPS.private : APPS.public);

export function readManifest(app) {
  const file = new URL(app.manifest, root);
  if (!existsSync(file)) {
    throw new Error(`${app.manifest} not found — copy app.private.example.json and fill in your board`);
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** The commit being built, with `-dirty` when the tree does not match it. */
export function commit() {
  try {
    return git('rev-parse', '--short=7', 'HEAD') + (git('status', '--porcelain') ? '-dirty' : '');
  } catch { return 'local'; }
}

/** What Settings shows, and what the package is named after. */
export function stamp(app) {
  const { name, version } = readManifest(app);
  return { name, version, edition: app.edition, commit: commit() };
}

/** `readwise-public-0.2.0-9f4408a.ehpk`: two builds of one version can no longer look the same. */
export const packageName = ({ edition, version, commit: sha }) => `readwise-${edition}-${version}-${sha}.ehpk`;

/**
 * Dev-only settings that Vite would write INTO the package. A real token in
 * `.env.local` or the shell was compiled into the public bundle, and nothing
 * noticed: the pack check only knew the stand-in's token.
 */
export const DEV_ONLY = [
  'VITE_READWISE_TOKEN', 'VITE_CLAUDE_SETTINGS', 'VITE_READWISE_BASE', 'VITE_ANTHROPIC_BASE', 'VITE_FAKE_MIC',
];

/** Stops a build that would carry any of them. Names only: the values are credentials. */
export function assertNoDevSettings(env) {
  const set = DEV_ONLY.filter((name) => env[name]);
  if (set.length) {
    throw new Error(`Refusing to build: ${set.join(', ')} would be written into the app. `
      + 'Unset them (check .env.local and your shell); they are for the dev server only.');
  }
}
