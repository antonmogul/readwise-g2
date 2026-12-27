import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { assertPackSafe } from './pack-guard.mjs';

let dist: string;
const manifest = { permissions: [{ name: 'network', whitelist: ['https://readwise.io', 'https://api.anthropic.com'] }] };
const put = (path: string, text: string) => {
  mkdirSync(dirname(join(dist, path)), { recursive: true });
  writeFileSync(join(dist, path), text);
};
const check = (isPrivate = false, app: any = manifest) =>
  assertPackSafe({ dist, manifest: app, isPrivate, privateValues: ['personal.example.test', 'board-app-key-0123'] });
beforeEach(() => { dist = mkdtempSync(join(tmpdir(), 'readwise-pack-')); put('assets/app.js', 'public app'); });
afterEach(() => rmSync(dist, { recursive: true, force: true }));

describe('pack privacy guard', () => {
  it('accepts the public app with only its existing hosts', () => expect(() => check()).not.toThrow());
  it.each(['https://board.example.ts.net', 'https://board.test:4317', 'https://personal.example.test', 'https://ordinary.example.test'])('rejects any public widget, including %s', (url) => {
    put('widget/manifest.json', JSON.stringify({ data: { endpoint: url } }));
    expect(() => check()).toThrow(/no widget/);
  });
  it.each(['.ts.net', ':4317', 'personal.example.test', 'board-app-key-0123', 'widgetKey', '/v1/chat/completions', 'readwise-agent.env', 'readwise-widget.env', '/api/transcribe', '/api/library/search', '/api/ask', 'dev-token'])('rejects %s even outside assets/', (value) => {
    put('nested/config.json', JSON.stringify({ value }));
    expect(() => check()).toThrow(/private or dev/);
  });
  it('rejects a real Claude key in either app, and allows the placeholder', () => {
    put('assets/app.js', 'placeholder="sk-ant-…"');
    expect(() => check()).not.toThrow();
    put('assets/app.js', `key="sk-ant-api03-${'x'.repeat(24)}"`);
    expect(() => check()).toThrow(/private or dev/);
    expect(() => check(true)).toThrow(/private or dev/);
  });
  it('allows a private widget but still refuses dev credentials there', () => {
    put('widget/manifest.json', '{"url":"https://board.example.ts.net:4317"}');
    expect(() => check(true)).not.toThrow();
    put('widget/fixture.json', 'dev-token');
    expect(() => check(true)).toThrow(/private or dev/);
  });
  it('rejects public microphone, new network hosts and notify declarations', () => {
    expect(() => check(false, { permissions: [{ name: 'g2-microphone' }] })).toThrow(/microphone/);
    expect(() => check(false, { permissions: [{ name: 'network', whitelist: ['https://other.test'] }] })).toThrow(/network hosts/);
    expect(() => check(false, { ...manifest, notify: {} })).toThrow(/notifications/);
  });
});
