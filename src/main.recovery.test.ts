// @vitest-environment happy-dom
/**
 * Getting out of a failure, on the glasses. The whole shell runs — `main.ts`,
 * the reducer, the real loader — against a fake bridge and a fake Readwise.
 *
 * Every case here was a dead end found on 2026-12-27: the screen said what to
 * press, and pressing it did nothing.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PhoneEvents } from './phone/app';

const h = vi.hoisted(() => ({
  event: (_e: unknown) => {},
  host: new Map<string, string>(),
  pages: [] as string[],
  shutDown: vi.fn(async () => true),
  phoneEvents: {} as Record<string, unknown>,
  dropped: vi.fn(),
}));
vi.mock('@evenrealities/even_hub_sdk', async (original) => ({
  ...await original<object>(),
  waitForEvenAppBridge: async () => {
    // The glasses' screen: what is on it after each accepted call.
    const up = new Map<string, string>();
    const page = (p: { textObject?: Array<{ containerName?: string; content?: string }> }) => {
      up.clear();
      for (const t of p.textObject ?? []) up.set(t.containerName!, t.content ?? '');
      h.pages.push([...up.values()].join('\n'));
    };
    return {
      getLocalStorage: async (k: string) => h.host.get(k) ?? '',
      setLocalStorage: async (k: string, v: string) => { h.host.set(k, v); return true; },
      createStartUpPageContainer: async (p: object) => { page(p); return 0; },
      rebuildPageContainer: async (p: object) => { page(p); return true; },
      textContainerUpgrade: async (u: { containerName?: string; content?: string }) => {
        up.set(u.containerName!, u.content ?? '');
        h.pages.push([...up.values()].join('\n'));
        return true;
      },
      onEvenHubEvent: (cb: typeof h.event) => { h.event = cb; return () => {}; },
      audioControl: async () => true,
      shutDownPageContainer: h.shutDown,
    };
  },
}));
vi.mock('./phone/app', () => ({
  mountPhone: (_root: HTMLElement, events: PhoneEvents) => {
    h.phoneEvents = events as Record<string, unknown>;
    return { useStorage: () => {}, useWidgetHost: () => {}, unmount: () => {}, archived: h.dropped };
  },
}));

const doc = (id: string) => ({
  id, title: `Article ${id}`, author: null, site_name: 'Wired', url: `https://read.readwise.io/read/${id}`,
  category: 'article', location: 'later', reading_progress: 0, reading_time: '7 mins',
  saved_at: new Date().toISOString(), summary: 'The blurb.',
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const works = (url: URL, init?: RequestInit): Response => {
  if (init?.method === 'PATCH') return json({ location: 'archive' });
  if (url.searchParams.get('id')) {
    return json({ results: [{ ...doc(url.searchParams.get('id')!), html_content: '<p>The full text.</p>' }], nextPageCursor: null });
  }
  return json({ results: url.searchParams.get('location') === 'later' ? [doc('a'), doc('b')] : [], nextPageCursor: null });
};
const offline = (): Response => { throw new TypeError('no network'); };

let answer: (url: URL, init?: RequestInit) => Response | Promise<Response>;
let calls: number;
const screen = () => h.pages.at(-1) ?? '';
const shows = (s: string) => vi.waitFor(() => expect(screen()).toContain(s));
const press = () => h.event({ sysEvent: { eventType: 0 } });
const double = () => h.event({ sysEvent: { eventType: 3 } });

async function launch(token = 'good'): Promise<void> {
  if (token) h.host.set('rw.token', token);
  await import('./main');
}

beforeEach(() => {
  localStorage.clear();
  h.host.clear(); h.pages.length = 0; h.shutDown.mockClear(); h.dropped.mockClear();
  calls = 0;
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => { calls++; return answer(new URL(input), init); });
  vi.resetModules();
});
afterEach(() => { vi.unstubAllGlobals(); });

it('first launch with no signal: Press retry asks again, says it did, and gets through', async () => {
  answer = offline;
  await launch();
  await shows('No connection to Readwise.');
  await shows('Press retry');
  const before = calls;
  const drawn = h.pages.length;
  press();
  await shows('Still not working at');
  expect(calls).toBeGreaterThan(before);
  expect(h.pages.slice(drawn).join()).toContain('Refreshing library');
  answer = works;
  press();
  await shows('Library refreshed · 2 articles');
});

it('a rejected token: the first Double exits, rather than doing nothing', async () => {
  answer = () => json({}, 401);
  await launch('mistyped');
  await shows('Readwise token rejected');
  double();
  await vi.waitFor(() => expect(h.shutDown).toHaveBeenCalledWith(1));
});

it('an empty library is Home, not an error', async () => {
  answer = () => json({ results: [], nextPageCursor: null });
  await launch();
  await shows('Recently added');
});

it('Welcome answers a press made too early, and leaves by itself once the phone has a token', async () => {
  answer = works;
  await launch('');
  await shows('Press when saved');
  press();
  await shows('No token yet · add it on the phone');
  expect(calls).toBe(0);
  const { saveToken } = await import('./readwise/token');
  await saveToken('good');
  (h.phoneEvents as PhoneEvents).accountChanged!();
  await shows('Recently added');
  expect(screen()).not.toContain('No token yet'); // the line was about a screen that is gone
});

it('a token changed while the old library is still loading shows the new account, not the old', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const theirs = (url: URL) => json({ results: url.searchParams.get('location') === 'later' ? [doc('old')] : [], nextPageCursor: null });
  answer = async (url) => { await gate; return theirs(url); };
  h.host.set('rw.token', 'old');
  const boot = import('./main');
  await vi.waitFor(() => expect(calls).toBeGreaterThan(0));
  const { saveToken } = await import('./readwise/token');
  await saveToken('new');
  answer = works;
  (h.phoneEvents as PhoneEvents).accountChanged!();
  release();
  await boot;
  await shows('Recently added');
  press();
  await shows('Article a');
  expect(screen()).not.toContain('Article old');
  expect(JSON.parse(h.host.get('rw.library')!).docs.map((d: { id: string }) => d.id)).toEqual(['a', 'b']);
});

it('an article with nothing to read is not asked for twice', async () => {
  answer = (url, init) => (url.searchParams.get('id')
    ? json({ results: [{ ...doc('a'), html_content: null }], nextPageCursor: null }) : works(url, init));
  await launch();
  await shows('Recently added');
  press();
  await shows('Article a');
  press();
  await shows('The blurb.');
  press();
  await shows('It may open in Reader');
  const before = calls;
  press();
  await shows('The blurb.');
  press();
  await shows('It may open in Reader');
  expect(calls).toBe(before);
});

it('an archive that fails is reported even if the phone archived something meanwhile', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  answer = async (url, init) => { if (init?.method === 'PATCH') { await gate; return json({}, 500); } return works(url, init); };
  await launch();
  await shows('Recently added');
  press();
  await shows('Article a');
  press();
  await shows('The blurb.');
  h.event({ sysEvent: { eventType: 9 } });
  await shows('Archiving previous');
  (h.phoneEvents as PhoneEvents).archived!('zzz');
  await new Promise((r) => setTimeout(r, 20));
  release();
  await shows('Archive failed · previous article kept');
});

it('an article whose text failed to arrive can be asked for again with a press', async () => {
  answer = works;
  await launch();
  await shows('Recently added');
  answer = (url, init) => (url.searchParams.get('id') ? offline() : works(url, init));
  press();                                       // the list
  await shows('Article a');
  press();                                       // the article's front page
  await shows('The blurb.');
  press();                                       // the reader
  await shows('Press to try again');
  answer = works;
  press();
  await shows('The full text.');
});

it('an archive on the phone leaves the glasses too, and one here leaves the phone', async () => {
  answer = works;
  await launch();
  await shows('Recently added');
  press();
  await shows('Article a');
  const before = calls;
  (h.phoneEvents as PhoneEvents).archived!('a');
  await vi.waitFor(() => expect(screen()).not.toContain('Article a'));
  expect(screen()).toContain('Article b');
  expect(calls).toBe(before);
  press();
  await shows('The blurb.');
  h.event({ sysEvent: { eventType: 9 } });       // hold: archive
  await vi.waitFor(() => expect(h.dropped).toHaveBeenCalledWith('b'));
});
