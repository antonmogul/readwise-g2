// The Even Hub CLI, told which of the two apps it is acting on.
//
//   npm run hub -- public  ls
//   npm run hub -- private promote 0.7.1 --to beta
//   npm run hub -- private update --name "Readwise Brain"
//
// Every CLI command that takes an app defaults to `app.json` in this folder,
// which is always the public one: a promote or an rm meant for the personal app
// acts on the app strangers use. Here the app is the first word, not a default.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { APPS, readManifest } from './apps.mjs';

/** The CLI's arguments for `command` on the app with this package id. */
export function hubArgs(packageId, [command, ...rest]) {
  return command === 'ls' ? ['ls', packageId, ...rest] : [command, '--package-id', packageId, ...rest];
}

/** A package built for the other app, by its file name (`packageName`); null when there is none. */
export function wrongPackage(edition, args) {
  const other = edition === 'public' ? 'private' : 'public';
  return args.find((a) => a.split('/').pop().startsWith(`readwise-${other}-`)) ?? null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [which, ...command] = process.argv.slice(2);
  const app = APPS[which];
  if (!app || command.length === 0) {
    console.error('Usage: npm run hub -- <public|private> <ls|promote|testers|update|upload|…> [options]');
    process.exit(2);
  }
  const wrong = wrongPackage(which, command);
  if (wrong) {
    console.error(`${wrong} was built for the other app. Nothing was sent.`);
    process.exit(2);
  }
  const manifest = readManifest(app);
  console.log(`${which.toUpperCase()} app: ${manifest.name} (${manifest.package_id})`);
  const run = spawnSync(fileURLToPath(new URL('../node_modules/.bin/evenhub', import.meta.url)),
    hubArgs(manifest.package_id, command), { stdio: 'inherit' });
  process.exit(run.status ?? 1);
}
