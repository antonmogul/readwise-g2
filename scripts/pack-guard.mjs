import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * What only the personal app may contain. Endpoints and names rather than one
 * known host: the public package carried the board's paths and prompt until
 * 2026-12-27, because nothing here looked for them.
 */
const PRIVATE_ONLY = [
  '.ts.net', ':4317', 'widgetKey', '/v1/chat/completions',
  'readwise-agent.env', 'readwise-widget.env',
  '/api/transcribe', '/api/library', '/api/ask',
];

/** A Claude key with a body, not the `sk-ant-…` placeholder in the key field. */
const CLAUDE_KEY = /sk-ant-[A-Za-z0-9_-]{16,}/;

/** Inspect every packaged file, including declarative widgets outside assets/. */
export function assertPackSafe({ dist, manifest, isPrivate, privateHost }) {
  const forbidden = ['dev-token', '127.0.0.1:4999', 'localhost:4999'];
  if (!isPrivate) forbidden.push(...PRIVATE_ONLY, ...(privateHost ? [privateHost] : []));

  function visit(dir) {
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, file.name);
      if (!isPrivate && relative(dist, path) === 'widget') {
        throw new Error('Public builds must contain no widget/ — refusing to pack');
      }
      if (file.isDirectory()) { visit(path); continue; }
      const text = readFileSync(path, 'utf8');
      if (CLAUDE_KEY.test(text) || forbidden.some((s) => text.includes(s))) {
        // Do not echo the matched private hostname or credential into logs.
        throw new Error(`${relative(dist, path)} contains private or dev configuration — refusing to pack`);
      }
    }
  }
  visit(dist);
  if (!isPrivate) {
    if (manifest.permissions.some((p) => p.name === 'g2-microphone')) {
      throw new Error('The public app has no voice Ask; it must not ask for the microphone');
    }
    const allowed = new Set(['https://readwise.io', 'https://api.anthropic.com']);
    if (manifest.permissions.filter((p) => p.name === 'network')
      .some((p) => !Array.isArray(p.whitelist) || p.whitelist.some((host) => !allowed.has(host)))) {
      throw new Error('The public app must not request new network hosts');
    }
    if (manifest.widget || manifest.notify) throw new Error('The public app must not declare widgets or notifications');
  }
}
