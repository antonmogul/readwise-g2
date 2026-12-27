/** @vitest-environment happy-dom */
/**
 * The phone controller, driven through its real DOM and storage with Readwise
 * faked at `fetch`. Each case is something a reader met: see the audit of
 * 2026-12-27.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc } from '../readwise/client';

type App = typeof import('./app');
type Token = typeof import('../readwise/token');
type Storage = typeof import('../readwise/storage');

let app: App; let token: Token; let storage: Storage;
let root: HTMLElement;
let phone: ReturnType<App['mountPhone']> | null = null;
/** The Even app's own storage: what survives a relaunch. */
let host: Map<string, string>;
/** Answers `GET /list/`; replaced per test. */
let answer: (url: URL, init?: RequestInit) => Response | Promise<Response>;
let calls: Array<{ url: URL; init?: RequestInit }>;

const doc = (id: string, over: Partial<Doc> = {}): Doc => ({
  id, title: `Article ${id}`, author: null, site_name: 'The Guardian', url: `https://read.readwise.io/read/${id}`,
  source_url: `https://example.com/${id}`, category: 'article', location: 'later', reading_progress: 0,
  reading_time: '7 mins', saved_at: '2026-12-20T10:00:00Z', summary: null, ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const library = (docs: Doc[]) => (url: URL): Response => {
  const id = url.searchParams.get('id');
  if (id) return json({ results: [{ ...docs.find((d) => d.id === id), html_content: '<p>The text.</p>' }], nextPageCursor: null });
  return json({ results: docs.filter((d) => d.location === url.searchParams.get('location')), nextPageCursor: null });
};
const hostStore = () => ({
  get: async (k: string) => host.get(k) ?? '',
  set: async (k: string, v: string) => { host.set(k, v); return true; },
});
/** What `main.ts` does once the bridge is up. */
async function bridgeUp(): Promise<void> {
  token.useHostStore(hostStore());
  await token.hydrate();
  phone!.useStorage(storage.withHost(hostStore()));
}
const text = () => root.textContent ?? '';
const byText = (label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
const shows = (s: string) => vi.waitFor(() => expect(text()).toContain(s));

beforeEach(async () => {
  localStorage.clear();
  host = new Map();
  calls = [];
  answer = library([doc('a'), doc('b')]);
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push({ url, init });
    return answer(url, init);
  });
  vi.resetModules();
  [app, token, storage] = await Promise.all([
    import('./app'), import('../readwise/token'), import('../readwise/storage')]);
  root = document.createElement('div');
  document.body.replaceChildren(root);
});
afterEach(() => { phone?.unmount(); phone = null; vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('setup is asked for once', () => {
  it('a relaunch with a saved token opens the library, never first-run Settings', async () => {
    host.set('rw.token', 'saved'); // the webview copy is gone, as after every relaunch
    phone = app.mountPhone(root);
    await new Promise((r) => setTimeout(r, 20));
    expect(text()).toContain('Opening your library');
    expect(text()).not.toContain('Connect Readwise');
    await bridgeUp();
    await shows('Article a');
    expect(text()).not.toContain('Connect Readwise');
  });

  it('with no token saved anywhere, the bridge answering is enough to show setup', async () => {
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Connect Readwise');
  });

  it('with no bridge at all, setup appears once the wait is over', async () => {
    vi.useFakeTimers();
    phone = app.mountPhone(root);
    await vi.advanceTimersByTimeAsync(app.HOST_WAIT_MS - 1);
    expect(text()).not.toContain('Connect Readwise');
    await vi.advanceTimersByTimeAsync(2);
    expect(text()).toContain('Connect Readwise');
  });
});

describe('changing the token', () => {
  const type = (value: string) => {
    (root.querySelector('#readwise-token') as HTMLInputElement).value = value;
    byText('Save').click();
  };
  const settings = () => (root.querySelector('[aria-label="Open settings"]') as HTMLButtonElement).click();

  it('asks Readwise even while the cache is fresh, and shows a rejection', async () => {
    host.set('rw.token', 'good');
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Article a');
    answer = () => json({}, 401);
    settings();
    type('mistyped');
    await shows('rejected');
    expect(text()).not.toContain('Article a');
    expect(new Headers(calls.at(-1)!.init?.headers).get('Authorization')).toBe('Token mistyped');
  });

  it('tells the glasses only once the new library is cached', async () => {
    const accountChanged = vi.fn(() => JSON.parse(host.get('rw.library') || '{"docs":[]}').docs.length);
    phone = app.mountPhone(root, { accountChanged });
    await bridgeUp();
    await shows('Connect Readwise');
    type('new');
    await shows('Article a');
    await vi.waitFor(() => expect(accountChanged).toHaveBeenCalledTimes(1));
    expect(accountChanged).toHaveReturnedWith(2);
  });

  it('removing it forgets the library as well', async () => {
    host.set('rw.token', 'good');
    const accountChanged = vi.fn();
    phone = app.mountPhone(root, { accountChanged });
    await bridgeUp();
    await shows('Article a');
    settings();
    byText('Remove token').click();
    await shows('Connect Readwise');
    await vi.waitFor(() => expect(accountChanged).toHaveBeenCalled());
    expect(host.get('rw.token')).toBe('');
    expect(host.get('rw.library')).toBe('');
    expect(localStorage.getItem('rw.library')).toBe('');
  });
});

describe('requests still out when something changes', () => {
  /** Holds every matching request until released. */
  function hold(match: (url: URL, init?: RequestInit) => boolean, then: typeof answer) {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    answer = async (url, init) => { if (match(url, init)) await gate; return then(url, init); };
    return () => release();
  }

  it('a library that lands after Remove token is not put back on the phone', async () => {
    host.set('rw.token', 'good');
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Article a');
    const release = hold((u) => u.searchParams.has('location'), library([doc('a')]));
    (root.querySelector('[aria-label="Refresh library"]') as HTMLButtonElement).click();
    (root.querySelector('[aria-label="Open settings"]') as HTMLButtonElement).click();
    byText('Remove token').click();
    await shows('Connect Readwise');
    release();
    await new Promise((r) => setTimeout(r, 30));
    expect(host.get('rw.library')).toBe('');
    expect(text()).toContain('Connect Readwise');
  });

  it('two archives at once both leave the cache', async () => {
    host.set('rw.token', 'good');
    answer = library([doc('a'), doc('b'), doc('c')]);
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Article a');
    const list = library([doc('a'), doc('b'), doc('c')]);
    const release = hold((_u, init) => init?.method === 'PATCH',
      (url, init) => (init?.method === 'PATCH' ? json({ location: 'archive' }) : list(url)));
    for (const id of ['a', 'b']) {
      ([...root.querySelectorAll('button')].find((b) => b.textContent?.includes(`Article ${id}`)) as HTMLButtonElement).click();
      await shows('The text.');
      byText('Archive').click();
      byText('Back').click();
    }
    release();
    await vi.waitFor(() => expect(JSON.parse(host.get('rw.library')!).docs.map((d: Doc) => d.id)).toEqual(['c']));
    expect(text()).not.toContain('Article a');
  });
});

describe('the library page', () => {
  beforeEach(async () => {
    host.set('rw.token', 'good');
  });

  it('typing in the search box keeps the box, the focus and the caret', async () => {
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Article a');
    const box = root.querySelector('input[type="search"]') as HTMLInputElement;
    box.focus();
    for (const typed of ['A', 'Ar', 'Article b']) {
      box.value = typed;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(root.querySelector('input[type="search"]')).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(text()).toContain('Article b');
    expect(text()).not.toContain('Article a');
  });

  it('does not redraw the banner while typing: it would be read out on every letter', async () => {
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Article a');
    answer = () => { throw new TypeError('offline'); };
    (root.querySelector('[aria-label="Refresh library"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(root.querySelector('[role="status"]')).toBeTruthy());
    const banner = root.querySelector('[role="status"]');
    const box = root.querySelector('input[type="search"]') as HTMLInputElement;
    box.value = 'b';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector('[role="status"]')).toBe(banner);
  });

  it('offers Try again when there is no library to show, and it works', async () => {
    answer = () => { throw new TypeError('offline'); };
    phone = app.mountPhone(root);
    await bridgeUp();
    await vi.waitFor(() => expect(byText('Try again')).toBeTruthy());
    answer = library([doc('a')]);
    byText('Try again').click();
    await shows('Article a');
  });

  it('the Refresh button skips the fresh cache: one bounded fetch per tap', async () => {
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Article a');
    const before = calls.length;
    answer = library([doc('a'), doc('c')]);
    (root.querySelector('[aria-label="Refresh library"]') as HTMLButtonElement).click();
    await shows('Article c');
    expect(calls.length - before).toBe(2); // one page of `new`, one of `later`
  });

  it('drops an article archived on the glasses, without asking Readwise', async () => {
    phone = app.mountPhone(root);
    await bridgeUp();
    await shows('Article a');
    const before = calls.length;
    phone.archived('a');
    expect(text()).not.toContain('Article a');
    expect(text()).toContain('Article b');
    expect(calls.length).toBe(before);
  });
});

describe('an article', () => {
  const open = (title: string) =>
    ([...root.querySelectorAll('button')].find((b) => b.textContent?.includes(title)) as HTMLButtonElement).click();

  it('says on the page when an archive failed, and leaves the article there', async () => {
    host.set('rw.token', 'good');
    const archived = vi.fn();
    phone = app.mountPhone(root, { archived });
    await bridgeUp();
    await shows('Article a');
    open('Article a');
    await shows('The text.');
    const list = library([doc('a'), doc('b')]);
    answer = (url, init) => (init?.method === 'PATCH' ? json({}, 500) : list(url));
    byText('Archive').click();
    await shows('Not archived.');
    expect(text()).toContain('The text.');
    expect(archived).not.toHaveBeenCalled();
    answer = (url, init) => (init?.method === 'PATCH' ? json({ location: 'archive' }) : list(url));
    byText('Archive').click();
    await vi.waitFor(() => expect(archived).toHaveBeenCalledWith('a'));
    await shows('Article b');
  });
});
