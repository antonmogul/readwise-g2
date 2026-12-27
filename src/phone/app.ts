/**
 * Phone app controller.
 *
 * Owns state and effects; `render.ts` owns pixels; `views.ts` owns decisions.
 * Mounts into the Even Hub webview — the same page also drives the glasses
 * through the SDK bridge in `main.ts`.
 */

import { render, type PhoneState, type PhoneActions } from './render';
import { noFilter, libraryVM, type PhoneRoute, type Filter } from './views';
import { localStorageOnly, type AppStorage } from '../readwise/storage';
import { clearAccount } from '../readwise/store';
import { readToken, saveToken, hydrate } from '../readwise/token';
import { readClaude, saveClaude, hydrateClaude } from '../brain/settings';
import { DEFAULT_MODEL, type ClaudeSettings, type ClaudeModel } from '../brain/claude';
import { boardEnabled } from '../brain/summarise';
import { widgetConnection, type WidgetHost } from './integrations';
import { PUBLIC_BUILD } from '../build';
import { select, nextAfter } from '../readwise/views';
import {
  loadLibraryState, loadArticleText, summariseArticle, archiveRemote, persistLibrary, syncedAt,
  type AppDeps,
} from '../app';

/**
 * The token lives in device storage, entered in Settings — never in the repo
 * and never in the packaged app. It is per-device by design: the .ehpk is a
 * file that can be shared, and a baked-in credential would travel with it.
 *
 * Storage itself lives in `readwise/token.ts`: it has to reach the HOST store
 * through the bridge to survive the app closing, and both shells need the same
 * value. Re-exported here because `main.ts` has always imported it from this
 * module.
 */
export { readToken } from '../readwise/token';

export type PhoneHandle = {
  /** Archived on the glasses, and confirmed: take it out of the list here too. */
  archived(id: string): void;
  /** Tear down. */
  unmount(): void;
  /**
   * Swap in host-backed storage once the bridge exists, and repaint.
   *
   * The phone mounts BEFORE the bridge — deliberately, since waiting would
   * leave it blank whenever the glasses are not connected — so it starts on
   * webview storage and is upgraded here rather than at construction.
   */
  useStorage(next: AppStorage): void;
  /** Private widget configuration lives in the Even app's host storage. */
  useWidgetHost(host: WidgetHost): void;
};

/**
 * What the glasses shell wants to know. The two surfaces share a cache but not
 * a memory, and neither polls, so the one that acts tells the other.
 */
export type PhoneEvents = {
  /** A different token was saved, or it was removed. The new library is cached. */
  accountChanged?(): void;
  /** An article was archived here and Readwise confirmed it. */
  archived?(id: string): void;
};

/**
 * How long "no token" waits for the glasses bridge before it is believed.
 *
 * The webview's own storage is empty after every relaunch, so on its first look
 * the phone finds no token even when one is saved: it lives in the Even app's
 * storage, which only answers once the bridge is up. Deciding on that first
 * look asked readers to set up again on every launch. A plain browser has no
 * bridge, so the wait has to end.
 */
export const HOST_WAIT_MS = 4000;

export function mountPhone(root: HTMLElement, events: PhoneEvents = {}): PhoneHandle {
  const state: PhoneState = {
    route: { name: 'library' },
    filter: noFilter(),
    docs: [],
    viewDocs: [],
    stale: false,
    syncedAt: null,
    error: null,
    loading: true,
    article: null,
    articleLoading: false,
    tokenPresent: Boolean(readToken()),
    tokenChecked: false,
    claude: { saved: readClaude() !== null, model: readClaude()?.model ?? DEFAULT_MODEL },
    boardEnabled: boardEnabled(),
    widget: null,
  };

  /** The Even app's storage has answered, or is not coming: "no token" is now a fact. */
  let settled = false;
  let fetchedAt = 0;
  let libraryScroll = 0;
  const scrollTop = (): number => globalThis.scrollY ?? 0;
  const scrollPage = (y: number): void => { globalThis.scrollTo?.(0, y); };
  // Webview-only until `useStorage` upgrades it — see `PhoneHandle`.
  let storage: AppStorage = localStorageOnly();
  const deps = (): AppDeps => {
    const token = readToken();
    return {
      readwise: { token },
      claude: readClaude(),
      kv: storage.kv,
      now: () => Date.now(),
      isCurrent: () => readToken() === token,
    };
  };

  const paint = () => render(root, state, actions);
  // Vite does not fold boardEnabled() calls; the constant also removes private code/key bytes.
  const widget = !PUBLIC_BUILD && boardEnabled()
    ? widgetConnection((import.meta.env?.VITE_WIDGET_KEY as string | undefined)?.trim() ?? '', (status) => {
      state.widget = status;
      paint();
    }) : null;
  state.widget = widget?.status ?? null;

  /**
   * Draw the view slice.
   *
   * Called ONLY when the library or the chosen view changes — never on a
   * keystroke. `select()` for Surprise runs a shuffle, so re-running it per
   * filter change rescrambled the results underneath the user as they typed
   * in the search box.
   */
  function reselect(): void {
    state.viewDocs = state.filter.view === 'all'
      ? []
      : select(state.filter.view, state.docs, new Date());
  }

  /** Drop documents that have left the library, preserving the drawn order. */
  function pruneView(): void {
    const ids = new Set(state.docs.map((d) => d.id));
    state.viewDocs = state.viewDocs.filter((d) => ids.has(d.id));
  }

  /** `force` skips the fresh cache: only the Refresh button, one bounded fetch per tap. */
  async function refresh(force = false): Promise<void> {
    if (!readToken()) {
      // Durable storage may not have answered yet. Saying "add your token"
      // before it has would flash a setup prompt at a user who already has one
      // saved — the exact complaint this storage change exists to fix — so
      // stay in the loading state and let hydration re-run this.
      if (!settled) {
        state.loading = true;
        paint();
        return;
      }
      // No token is not an error to retry — it is a setup step. Say so, and
      // let the user reach Settings rather than spinning on a 401.
      state.loading = false;
      state.error = 'Add your Readwise token in Settings.';
      paint();
      return;
    }
    state.loading = true;
    paint();

    const mine = deps();
    const s = await loadLibraryState(mine, { force });
    // The account changed while this was out: its answer belongs to the old one.
    if (!mine.isCurrent!()) return;
    state.docs = s.docs;
    state.stale = s.stale;
    state.error = s.error;
    fetchedAt = s.fetchedAt;
    state.syncedAt = syncedAt(s.fetchedAt);
    state.loading = false;
    reselect();
    paint();
  }

  /**
   * Save, replace or remove the token.
   *
   * A changed token always asks Readwise. The 15-minute cache used to answer
   * instead, so a mistyped token looked accepted until the cache ran out, and
   * another account's library stayed on screen under the new one.
   */
  async function changeAccount(token: string): Promise<void> {
    const changed = token !== readToken();
    // Set in memory at once; only the durable write crosses the bridge.
    const saved = saveToken(token);
    settled = true;
    state.tokenChecked = true;
    state.tokenPresent = Boolean(token);
    state.route = token ? { name: 'library' } : { name: 'settings' };
    if (changed) {
      state.docs = [];
      state.viewDocs = [];
      state.article = null;
      state.stale = false;
      state.syncedAt = null;
      fetchedAt = 0;
      await clearAccount(storage.kv);
    }
    await refresh(changed);
    await saved;
    if (changed) events.accountChanged?.();
  }

  const actions: PhoneActions = {
    connectWidget() { void widget?.connect(); },
    go(r: PhoneRoute) {
      // The library keeps its place; everything else opens at its top. The page
      // scrolls as one document, so an article used to open as far down as the
      // list had been, and Back returned to the top of a list of hundreds.
      if (state.route.name === 'library' && r.name !== 'library') libraryScroll = scrollTop();
      state.route = r;
      const land = () => scrollPage(r.name === 'library' ? libraryScroll : 0);
      if (r.name === 'article') {
        const doc = state.docs.find((d) => d.id === r.id);
        state.article = null;
        state.articleLoading = true;
        paint();
        land();
        if (!doc) { state.articleLoading = false; paint(); return; }
        // Ignore a resolution the user has already navigated away from —
        // otherwise a slow fetch paints over the screen they moved to.
        const current = () => state.route.name === 'article' && state.route.id === r.id;
        void (async () => {
          // Text, and a summary only if one is cached. Asking the Brain is a
          // Claude session on the mini, so it waits for the Summarise button
          // rather than running on every article opened (2026-11-19).
          const t = await loadArticleText(deps(), doc);
          if (!current()) return;
          // On the article, not `state.error`: that is the library's banner, and
          // one unreadable page left "No readable text" above the whole list.
          state.article = { doc, text: t.text, summary: t.cachedSummary, summaryState: 'idle', error: t.error };
          state.articleLoading = false;
          paint();
        })();
        return;
      }
      paint();
      land();
    },

    setFilter(p: Partial<Filter>) {
      const viewChanged = p.view !== undefined && p.view !== state.filter.view;
      state.filter = { ...state.filter, ...p };
      // Only a change of VIEW redraws the slice. Typing in the search box
      // filters the drawn list; it must not redraw (and reshuffle) it.
      if (viewChanged) reselect();
      paint();
    },

    refresh() { if (!state.loading) void refresh(true); },

    summarise(id: string) {
      const a = state.article;
      // One ask at a time, and never for a summary already on the page.
      if (!a || a.doc.id !== id || a.summary || a.summaryState === 'asking' || !a.text) return;
      state.article = { ...a, summaryState: 'asking' };
      paint();
      void summariseArticle(deps(), a.doc, a.text).then((s) => {
        // The user may have moved on; the summary is cached for next time anyway.
        if (state.article?.doc.id !== id) return;
        state.article = s.fromBrain
          ? { ...state.article, summary: s.text, summaryState: 'idle' }
          : { ...state.article, summaryState: 'failed', summaryError: s.error };
        paint();
      });
    },

    archive(id: string) {
      const open = state.article?.doc.id === id ? state.article : null;
      // One write per article: with no sign it had been heard, a second tap was
      // the natural response to a slow connection.
      if (open?.archiving) return;
      if (open) { state.article = { ...open, archiving: true, archiveError: null }; paint(); }
      // Next is read from the list as the user last saw it, before the prune —
      // the same "archive and move on" the glasses do on a hold.
      const shown = libraryVM(state.docs, state.viewDocs, state.filter,
        { stale: state.stale, syncedAt: state.syncedAt }).docs;
      const next = nextAfter(shown, id);
      const mine = deps();
      void archiveRemote(mine, id).then((r) => {
        // Signed out or switched meanwhile: that library is no longer here.
        if (!mine.isCurrent!()) return;
        if (!r.archived) {
          // The remote write did not commit, so keep the article open and
          // available for an explicit retry instead of pretending it moved.
          const why = `Not archived. ${r.error ?? 'Readwise did not answer.'}`;
          if (state.article?.doc.id === id) {
            state.article = { ...state.article, archiving: false, archiveError: why };
          } else {
            state.error = why;
          }
          paint();
          return;
        }
        state.docs = state.docs.filter((d) => d.id !== id);
        // The list as it is NOW goes to the cache, not as it was when tapped: of
        // two archives in flight, the later used to put the earlier one back.
        void persistLibrary(mine, { docs: state.docs, fetchedAt, stale: state.stale, error: state.error });
        // Prune, do not redraw: re-selecting would reshuffle a Surprise view
        // as a side effect of archiving one item.
        pruneView();
        // Moved on while Readwise was answering: the archive stands, and pulling
        // the reader to another screen now would be a surprise.
        events.archived?.(id);
        if (state.route.name !== 'article' || state.route.id !== id) { paint(); return; }
        // Archiving from the article screen means leaving it — the article is
        // no longer in the library the back button returns to. Straight on to
        // the next one when there is one; the list says when there is not.
        if (next) {
          actions.go({ name: 'article', id: next.doc.id });
          return;
        }
        state.article = null;
        actions.go({ name: 'library' });
      });
    },

    saveClaude(apiKey: string | null, model: ClaudeModel) {
      // '' means "keep the saved key, change the model".
      const key = apiKey === '' ? readClaude()?.apiKey ?? '' : apiKey;
      const next: ClaudeSettings | null = key ? { apiKey: key, model } : null;
      // Synchronous first, like the token: `deps()` reads it on the next ask.
      void saveClaude(next);
      state.claude = { saved: next !== null, model };
      paint();
    },

    removeToken() { void changeAccount(''); },

    saveToken(token: string) {
      // The durable write crosses the bridge, so it is not awaited here: the
      // in-memory value is set synchronously by `saveToken`, which is what the
      // refresh below reads. Waiting would stall the repaint on a bridge hop.
      void changeAccount(token);
    },
  };

  // Paint immediately — the phone must not wait on the bridge, which may never
  // arrive when the glasses are not connected. Hydration then supplies the
  // durable token and re-runs the load; `refresh` holds the loading state until
  // it settles, so the setup prompt cannot flash at a user who has a token.
  paint();
  /** Believe what storage says now: called when it has an answer, or none is coming. */
  const settle = (): void => {
    settled = true;
    state.tokenPresent = Boolean(readToken());
    state.tokenChecked = true;
    const claude = readClaude();
    state.claude = { saved: claude !== null, model: claude?.model ?? state.claude.model };
    void refresh();
  };
  void Promise.all([hydrate(), hydrateClaude()]).then(([token]) => {
    if (settled) return;
    if (token) settle();
    else setTimeout(() => { if (!settled) settle(); }, HOST_WAIT_MS);
  });

  // No polling. The rate limit is 20 requests/minute and a background poll
  // would spend it on data nobody is looking at.
  return {
    unmount: () => { root.innerHTML = ''; },
    archived: (id) => {
      if (!state.docs.some((d) => d.id === id)) return;
      state.docs = state.docs.filter((d) => d.id !== id);
      pruneView();
      if (state.route.name === 'library') paint();
    },
    useWidgetHost: (host) => { void widget?.useHost(host); },
    useStorage: (next) => {
      storage = next;
      // The glasses shell hydrated the token and the Claude settings from the
      // host store before handing this over; the phone mounted on the webview
      // copy, which the host may have cleared since the last launch. Until
      // 2026-12-27 only the Claude settings were re-read here, so the phone
      // kept showing first-run Settings with a token saved.
      settle();
    },
  };
}
