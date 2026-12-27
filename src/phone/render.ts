/**
 * Phone DOM layer.
 *
 * Renders the view models from `views.ts` and holds NO logic — every decision
 * lives in the view models, which are tested. This file only turns them into
 * elements.
 *
 * COLOURS ARE THE OFFICIAL TOKENS, never a hand-picked grey. A second palette
 * across two Even Hub apps is the stated failure mode, so `tokens.ts` is
 * copied verbatim from `brain-even-hub` rather than re-derived. The rules that
 * are easy to break and so are stated here:
 *
 *   - #FEF991 (Even yellow) is ACCENT ONLY — buttons and highlights. It is
 *     never a page background.
 *   - #3CFA44 (glasses green) is for the G2 display ONLY. It must not appear
 *     anywhere in this file.
 *   - FK Grotesk Neue type scale · 4/8px spacing grid · 16px card padding.
 */

import { TC, BC, SC, SPACE, RADIUS, FONT, TYPE, TAP } from './tokens';
import { NO_TEXT, type Doc } from '../readwise/client';
import { CLAUDE_MODELS, type ClaudeModel } from '../brain/claude';
import { APP_NAME, BOARD_BASE, BUILD_LABEL, PUBLIC_BUILD, boardEnabled } from '../build';
import { evenAiUrl, widgetVM, type WidgetStatus } from './integrations';
import { VIEW_LABELS, type ViewKey } from '../readwise/views';
import * as V from './views';

const el = (tag: string, style: string, html = ''): HTMLElement => {
  const n = document.createElement(tag);
  n.setAttribute('style', style);
  if (html) n.innerHTML = html;
  return n;
};

/** Everything from Readwise is publisher-controlled and goes through this. */
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export type PhoneState = {
  route: V.PhoneRoute;
  filter: V.Filter;
  /** The whole library. */
  docs: Doc[];
  /** Documents pre-selected for the active view, when it is not 'all'. */
  viewDocs: Doc[];
  stale: boolean;
  syncedAt: string | null;
  error: string | null;
  loading: boolean;
  /** The open article, when the route is `article`. */
  article: PhoneArticle | null;
  articleLoading: boolean;
  tokenPresent: boolean;
  /** Durable storage has answered, so "no token" is known rather than not yet read. */
  tokenChecked: boolean;
  /** The reader's Claude settings as Settings shows them. The key itself never reaches the DOM. */
  claude: { saved: boolean; model: ClaudeModel };
  /** This build reaches the Brain board (off in a public build). */
  boardEnabled: boolean;
  widget: WidgetStatus | null;
};

/** Who would write a summary now, or null when nothing can. */
export const aiName = (s: Pick<PhoneState, 'claude' | 'boardEnabled'>): 'Claude' | 'Brain' | null =>
  s.claude.saved ? 'Claude' : s.boardEnabled ? 'Brain' : null;

/**
 * The open article. `summary` is the Brain's, or null when none has been asked
 * for — opening an article does not ask (each summary is a Claude session on
 * the mini, 2026-11-19). The full text is on the page either way.
 */
export type PhoneArticle = {
  doc: Doc;
  text: string;
  summary: string | null;
  /** 'asking' while the model writes it; 'failed' when it could not, so a retry is offered. */
  summaryState: 'idle' | 'asking' | 'failed';
  /** Why the last ask failed, worded for the reader. */
  summaryError?: string;
  /** Why there is no text, worded for the reader. */
  error?: string | null;
  /** The archive is on its way to Readwise. */
  archiving?: boolean;
  /** Why the last archive did not happen. */
  archiveError?: string | null;
};

export type PhoneActions = {
  go: (r: V.PhoneRoute) => void;
  setFilter: (p: Partial<V.Filter>) => void;
  refresh: () => void;
  archive: (id: string) => void;
  /** Ask the Brain for a summary of the open article. Only ever on a tap. */
  summarise: (id: string) => void;
  saveToken: (token: string) => void;
  /** Forget the token, and the library that came with it. */
  removeToken: () => void;
  /** Save the reader's Claude key and model; a null key removes it. */
  saveClaude: (apiKey: string | null, model: ClaudeModel) => void;
  connectWidget: () => void;
};

const HEADER_H = 56;

// ---------------------------------------------------------------- controls

/**
 * One set of controls, from the design system: dark fill for the one action a
 * screen is for, white for the rest. Yellow (`BC.accent`) is for ongoing
 * actions and warnings only — Archive and Summarise both wore it, side by side,
 * so neither read as the main one and both read as a caution.
 */
function button(label: string, onClick: () => void, opts: {
  primary?: boolean; disabled?: boolean; grow?: boolean;
} = {}): HTMLButtonElement {
  const { primary = false, disabled = false, grow = false } = opts;
  const b = el('button',
    `min-height:${TAP}px;border:0;border-radius:${RADIUS}px;padding:0 ${SPACE.card}px;${TYPE.title}` +
    `${grow ? 'flex:1;' : ''}` +
    (disabled ? `background:${BC.fourth};color:${TC.second};cursor:default;`
      : primary ? `background:${BC.highlight};color:${TC.highlight};cursor:pointer;`
        : `background:${BC.first};color:${TC.first};cursor:pointer;`),
    esc(label)) as HTMLButtonElement;
  b.disabled = disabled;
  b.onclick = onClick;
  return b;
}

/** A link that leaves the app. Only http(s): the address comes from a publisher. */
function link(label: string, href: string, style: string): HTMLElement {
  const a = el('a', style, esc(label));
  if (/^https?:\/\//i.test(href)) a.setAttribute('href', href);
  a.setAttribute('target', '_blank');
  a.setAttribute('rel', 'noreferrer noopener');
  return a;
}

const textLink = (label: string, href: string): HTMLElement =>
  link(label, href, `display:inline-flex;align-items:center;min-height:${TAP}px;color:${TC.first};` +
    `${TYPE.title}text-decoration:underline;text-underline-offset:3px;`);

const FIELD = `width:100%;box-sizing:border-box;min-height:${TAP}px;border:0;border-radius:${RADIUS}px;` +
  `padding:0 ${SPACE.sm}px;background:${SC.input};color:${TC.first};` +
  // 16px, not the scale's 15: iOS zooms the page into any smaller focused field.
  `font:400 16px ${FONT};margin-bottom:${SPACE.sm}px;`;

// ------------------------------------------------------------------ chrome

const headerButton = (label: string, aria: string, onClick: () => void, disabled = false): HTMLElement => {
  const b = el('button',
    `min-height:${TAP}px;border:0;background:transparent;padding:0 6px;${TYPE.title}` +
    `color:${disabled ? TC.second : TC.first};cursor:${disabled ? 'default' : 'pointer'};`, esc(label)) as HTMLButtonElement;
  b.setAttribute('aria-label', aria);
  b.disabled = disabled;
  b.onclick = onClick;
  return b;
};

function header(title: string, back: (() => void) | null, tools: HTMLElement[] = []): HTMLElement {
  const bar = el('div',
    `position:sticky;top:0;z-index:10;height:${HEADER_H}px;display:flex;` +
    `align-items:center;gap:6px;padding:0 6px;` +
    `background:${BC.first};border-bottom:1px solid ${BC.fourth};`);
  if (back) bar.appendChild(headerButton('Back', 'Go back', back));
  const name = el('h1',
    `flex:1;min-width:0;margin:0;padding:0 6px;${TYPE.mediumTitle}color:${TC.first};overflow:hidden;` +
    `text-overflow:ellipsis;white-space:nowrap;`, esc(title));
  bar.appendChild(name);
  for (const t of tools) bar.appendChild(t);
  return bar;
}

const banner = (msg: string, background: string, color: string, role: string): HTMLElement => {
  const b = el('div',
    `margin:${SPACE.sm}px ${SPACE.screen}px 0;padding:${SPACE.sm}px ${SPACE.card}px;` +
    `background:${background};border-radius:${RADIUS}px;${TYPE.subtitle}color:${color};`, esc(msg));
  b.setAttribute('role', role);
  return b;
};

/**
 * The stale banner. Uses the accent token, which is what it is FOR —
 * "ongoing action / warning toast" — rather than red, because offline with a
 * cached library is a degraded state, not an error.
 */
const staleBanner = (note: string): HTMLElement => banner(note, BC.accent, TC.first, 'status');

/**
 * An error, stated in words and in the red text token.
 *
 * The design system carries no "error card" surface, and inventing one with a
 * coloured side-rule would be a second visual language on top of a system that
 * already has an opinion. `TC.red` exists precisely for warning messages, so
 * the text carries the signal and the layer stays a plain surface.
 */
const errorBanner = (msg: string): HTMLElement => banner(msg, BC.first, TC.red, 'alert');

const emptyState = (msg: string): HTMLElement =>
  el('div',
    `padding:48px ${SPACE.screen}px;text-align:center;${TYPE.body}color:${TC.second};`, esc(msg));

// -------------------------------------------------------------------- rows

function articleRow(d: Doc, actions: PhoneActions, now: Date): HTMLElement {
  // A button, not a div with a click handler: VoiceOver announces it, and a
  // keyboard or switch control can reach it.
  const card = el('button',
    `display:block;width:100%;text-align:left;border:0;` +
    `padding:${SPACE.card}px;background:${BC.first};border-radius:${RADIUS}px;` +
    `margin-bottom:${SPACE.xs}px;cursor:pointer;`);

  card.appendChild(el('div',
    `${TYPE.title}color:${TC.first};margin-bottom:4px;overflow-wrap:anywhere;`,
    esc(d.title)));

  const meta = [d.site_name, V.readingTime(d), V.savedLabel(d, now)]
    .filter(Boolean).join(' · ');
  card.appendChild(el('div', `${TYPE.subtitle}color:${TC.second};`, esc(meta)));

  // Progress bar only when there IS progress — a 0% bar on every unread row is
  // visual noise that says nothing.
  const pct = V.progressPct(d);
  if (pct > 0) {
    const track = el('div',
      `margin-top:${SPACE.sm}px;height:3px;background:${BC.fourth};border-radius:2px;overflow:hidden;`);
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', `${pct}% read`);
    track.appendChild(el('div',
      `width:${pct}%;height:100%;background:${TC.first};`));
    card.appendChild(track);
  }

  card.onclick = () => actions.go({ name: 'article', id: d.id });
  return card;
}

function chip(label: string, active: boolean, onClick: () => void): HTMLElement {
  // A 32px pill inside a 44px target: the row looks light and is still hittable.
  const c = el('button',
    `flex:0 0 auto;display:flex;align-items:center;min-height:${TAP}px;border:0;background:transparent;` +
    `padding:0;cursor:pointer;`);
  c.appendChild(el('span',
    `display:flex;align-items:center;height:32px;padding:0 ${SPACE.sm}px;border-radius:${RADIUS}px;` +
    `${TYPE.subtitle}white-space:nowrap;` +
    (active
      ? `background:${BC.highlight};color:${TC.highlight};`
      : `background:${BC.first};color:${TC.first};`),
    esc(label)));
  c.setAttribute('aria-pressed', String(active));
  c.onclick = onClick;
  return c;
}

// ------------------------------------------------------------------ screens

/**
 * The library is drawn in PARTS, and a repaint replaces the parts around the
 * search box — never the box. `render` used to wipe the page on every change,
 * including the change a keystroke makes: the field being typed into was
 * destroyed after one letter, so "the" searched for "t" and the keyboard closed
 * (found 2026-12-27). Putting focus back afterwards is not enough — a replaced
 * input also loses autocorrect and any half-composed character.
 */
const PARTS = ['tools', 'status', 'chips', 'results'] as const;
type Part = (typeof PARTS)[number];

function libraryPart(part: Part, state: PhoneState, actions: PhoneActions, vm: V.LibraryVM): HTMLElement {
  const box = el('div', '');
  box.setAttribute('data-part', part);
  switch (part) {
    case 'tools':
      box.setAttribute('style', 'display:flex;');
      box.appendChild(headerButton(state.loading ? 'Loading…' : 'Refresh', 'Refresh library',
        actions.refresh, state.loading));
      // Must exist on this screen, or a rejected token leaves no way to fix it.
      box.appendChild(headerButton('Settings', 'Open settings', () => actions.go({ name: 'settings' })));
      return box;

    case 'status':
      if (vm.staleNote) box.appendChild(staleBanner(vm.staleNote));
      else if (state.error) box.appendChild(errorBanner(state.error));
      return box;

    case 'chips': {
      box.setAttribute('style',
        `display:flex;gap:${SPACE.xs}px;overflow-x:auto;-webkit-overflow-scrolling:touch;` +
        `scrollbar-width:none;padding:0 ${SPACE.screen}px;`);
      const views: (ViewKey | 'all')[] = ['all', 'recent', 'today', 'halfread', 'surprise'];
      for (const v of views) {
        box.appendChild(chip(
          v === 'all' ? 'All' : VIEW_LABELS[v],
          state.filter.view === v,
          () => actions.setFilter({ view: v }),
        ));
      }
      // Top publications only. A chip per publication across a thousand documents
      // is a scroll bar, not a filter.
      for (const s of vm.sites.slice(0, 8)) {
        box.appendChild(chip(
          `${s.name} ${s.count}`,
          state.filter.site === s.name,
          () => actions.setFilter({ site: state.filter.site === s.name ? null : s.name }),
        ));
      }
      return box;
    }

    case 'results': {
      box.setAttribute('style', `padding:0 ${SPACE.screen}px ${SPACE.lg}px;`);
      if (state.loading && state.docs.length === 0) {
        box.appendChild(emptyState('Loading your library…'));
      } else if (state.docs.length === 0 && (state.error || state.stale)) {
        // The banner says what went wrong. "Nothing in your library yet" under
        // it would be a second, false explanation.
        const retry = el('div', `display:flex;justify-content:center;padding:48px 0;`);
        retry.appendChild(button('Try again', actions.refresh, { primary: true }));
        box.appendChild(retry);
      } else if (vm.empty) {
        box.appendChild(emptyState(vm.empty));
      } else {
        box.appendChild(el('div',
          `${TYPE.subtitle}color:${TC.second};margin:${SPACE.xs}px 0;`,
          vm.docs.length === vm.total ? `${vm.total} articles` : `${vm.docs.length} of ${vm.total}`));
        const now = new Date();
        for (const d of vm.docs) box.appendChild(articleRow(d, actions, now));
      }
      return box;
    }
  }
}

const libraryModel = (state: PhoneState) =>
  V.libraryVM(state.docs, state.viewDocs, state.filter,
    { stale: state.stale, syncedAt: state.syncedAt, error: state.error });

function library(state: PhoneState, actions: PhoneActions): HTMLElement {
  const vm = libraryModel(state);
  const page = el('div', '');
  page.setAttribute('data-page', 'library');
  page.appendChild(header(APP_NAME, null, [libraryPart('tools', state, actions, vm)]));
  page.appendChild(libraryPart('status', state, actions, vm));

  const wrap = el('div', `padding:${SPACE.sm}px ${SPACE.screen}px 0;`);
  const search = document.createElement('input');
  search.setAttribute('type', 'search');
  search.setAttribute('placeholder', 'Search your library');
  search.setAttribute('aria-label', 'Search your library');
  search.setAttribute('enterkeyhint', 'search');
  search.setAttribute('autocapitalize', 'off');
  search.setAttribute('style', `${FIELD}margin-bottom:0;-webkit-appearance:none;appearance:none;`);
  search.value = state.filter.query;
  // `input`, not `change`: filtering as you type is the whole point of a
  // search box over a thousand items.
  search.oninput = () => actions.setFilter({ query: search.value });
  wrap.appendChild(search);
  page.appendChild(wrap);

  page.appendChild(libraryPart('chips', state, actions, vm));
  page.appendChild(libraryPart('results', state, actions, vm));
  return page;
}

/** Repaint a library that is already up, leaving the search box alone. */
function updateLibrary(page: HTMLElement, state: PhoneState, actions: PhoneActions): void {
  const vm = libraryModel(state);
  for (const part of PARTS) {
    const old = page.querySelector<HTMLElement>(`[data-part="${part}"]`);
    if (!old) continue;
    const next = libraryPart(part, state, actions, vm);
    // A banner is a live region: replaced with itself on every keystroke, it is
    // read out again over what is being typed.
    if (part === 'status' && old.innerHTML === next.innerHTML) continue;
    const scrolled = old.scrollLeft;
    old.replaceWith(next);
    // Tapping a chip at the far end used to throw the row back to the start.
    if (scrolled) next.scrollLeft = scrolled;
  }
  const search = page.querySelector<HTMLInputElement>('input[type="search"]');
  if (search && document.activeElement !== search && search.value !== state.filter.query) {
    search.value = state.filter.query;
  }
}

function article(state: PhoneState, actions: PhoneActions): HTMLElement {
  const page = el('div', '');
  const a = state.article;
  const back = () => actions.go({ name: 'library' });

  if (!a) {
    page.appendChild(header('Article', back));
    page.appendChild(emptyState(state.articleLoading ? 'Loading…' : 'Article not found.'));
    return page;
  }

  // The site in the bar and the title below it: the bar used to repeat the
  // title's first few words directly above the title.
  page.appendChild(header(a.doc.site_name ?? 'Article', back));
  // On this page, because this is where the tap was. It used to be set on the
  // library's banner, so a failed archive here looked like a dead button.
  if (a.archiveError) page.appendChild(errorBanner(a.archiveError));

  const body = el('div', `padding:${SPACE.card}px ${SPACE.screen}px ${SPACE.lg}px;`);

  body.appendChild(el('h2',
    `margin:0 0 4px;${TYPE.largeTitle}color:${TC.first};overflow-wrap:anywhere;`,
    esc(a.doc.title)));

  const meta = [a.doc.author, V.readingTime(a.doc), V.savedLabel(a.doc, new Date())]
    .filter(Boolean).join(' · ');
  body.appendChild(el('div',
    `${TYPE.subtitle}color:${TC.second};margin-bottom:${SPACE.card}px;`,
    esc(meta)));

  // The summary card: the model's summary when there is one, otherwise the way
  // to ask for it. Never filled unasked — and never with an extract: the full
  // text is right below, so a stand-in here would only repeat its opening.
  const sum = el('section',
    `padding:${SPACE.card}px;background:${BC.second};border-radius:${RADIUS}px;` +
    `margin-bottom:${SPACE.sm}px;`);
  sum.setAttribute('aria-label', 'AI summary');
  sum.appendChild(el('h3',
    `margin:0 0 ${SPACE.xs}px;${TYPE.subtitle}color:${TC.second};`, 'AI summary'));
  const ai = aiName(state);
  if (a.summary) {
    // Paragraph by paragraph. The model writes the argument and then the
    // conclusion; one run-on block hid the turn between them.
    a.summary.split(/\n+/).filter((p) => p.trim()).forEach((para, i) => {
      sum.appendChild(el('p',
        `margin:${i ? 8 : 0}px 0 0;${TYPE.body}color:${TC.first};`,
        esc(para)));
    });
    body.appendChild(sum);
  } else if (a.text && ai) {
    const asking = a.summaryState === 'asking';
    if (a.summaryState === 'failed') {
      const why = el('p', `margin:0 0 ${SPACE.sm}px;${TYPE.body}color:${TC.red};`,
        esc(a.summaryError ?? 'The summary could not be written.'));
      why.setAttribute('role', 'alert');
      sum.appendChild(why);
    }
    const ask = button(
      asking ? 'Summarising…' : a.summaryState === 'failed' ? 'Try again' : `Summarise with ${ai}`,
      () => actions.summarise(a.doc.id), { primary: true, disabled: asking });
    ask.style.width = '100%';
    sum.appendChild(ask);
    body.appendChild(sum);
  }

  const actionsRow = el('div', `display:flex;gap:${SPACE.xs}px;margin-bottom:${SPACE.lg}px;`);
  actionsRow.appendChild(button(a.archiving ? 'Archiving…' : 'Archive',
    () => actions.archive(a.doc.id), { grow: true, disabled: a.archiving }));
  // `url` is the document in Reader; the page it came from is `source_url`.
  // Pasted and forwarded pieces carry private: or mailto: there, which opens nothing.
  const original = /^https?:\/\//i.test(a.doc.source_url ?? '') ? a.doc.source_url : null;
  actionsRow.appendChild(link(original ? 'Open original' : 'Open in Reader', original ?? a.doc.url,
    `flex:1;display:flex;align-items:center;justify-content:center;min-height:${TAP}px;` +
    `text-decoration:none;border-radius:${RADIUS}px;background:${BC.first};${TYPE.title}color:${TC.first};`));
  body.appendChild(actionsRow);

  // Full text. This is where reading belongs by default — the glasses can do
  // it, but the phone is better at it and the app should not pretend otherwise.
  if (a.text) {
    const prose = el('div', `${TYPE.mediumBody}color:${TC.first};overflow-wrap:anywhere;`);
    for (const para of a.text.split('\n').filter((p) => p.trim())) {
      prose.appendChild(el('p', `margin:0 0 ${SPACE.card}px;`, esc(para)));
    }
    body.appendChild(prose);
  } else if (!state.articleLoading) {
    // Why, when it is known: "no readable text" was also said for a dropped
    // connection, which is worth retrying, and an unparsed page, which is not.
    body.appendChild(emptyState(a.error ?? NO_TEXT));
    if (a.error) {
      const retry = el('div', 'display:flex;justify-content:center;');
      retry.appendChild(button('Try again', () => actions.go({ name: 'article', id: a.doc.id })));
      body.appendChild(retry);
    }
  }

  page.appendChild(body);
  return page;
}

/** A Settings section: a title, a card, 24px from the one before. */
function settingsCard(title: string): HTMLElement {
  const box = el('section',
    `margin-top:${SPACE.lg}px;padding:${SPACE.card}px;background:${BC.first};` +
    `border-radius:${RADIUS}px;color:${TC.first};overflow-wrap:anywhere;`);
  box.setAttribute('aria-label', title);
  box.appendChild(el('h2', `${TYPE.mediumTitle}margin:0 0 ${SPACE.xs}px;`, esc(title)));
  return box;
}

const copyLine = (text: string): HTMLElement =>
  el('p', `${TYPE.body}margin:0 0 ${SPACE.sm}px;color:${TC.first};`, esc(text));

function fieldLabel(text: string, id: string): HTMLElement {
  const l = el('label', `display:block;${TYPE.subtitle}color:${TC.second};margin-bottom:${SPACE.xs}px;`, esc(text));
  l.setAttribute('for', id);
  return l;
}

function secretField(id: string, saved: boolean, placeholder: string): HTMLInputElement {
  const input = document.createElement('input');
  input.id = id;
  input.setAttribute('type', 'password');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('placeholder', saved ? '••••••••  (saved)' : placeholder);
  input.setAttribute('style', FIELD);
  return input;
}

/**
 * The reader's own Claude key and model. Optional: without it the app reads,
 * previews and archives; with it, summaries and Feed sorting are written by
 * Claude on the reader's Anthropic account, called straight from this device.
 */
function claudeSettings(state: PhoneState, actions: PhoneActions): HTMLElement {
  const box = settingsCard('AI summaries (optional)');
  box.appendChild(copyLine(state.claude.saved
    ? 'On. Claude writes a summary when you ask for one, and sorts your Feed when you open it.'
    : 'Add your own Claude API key to get summaries when you ask for them, and your Feed sorted into themes.'));
  box.appendChild(textLink('Create a key at console.anthropic.com', 'https://console.anthropic.com/settings/keys'));

  box.appendChild(fieldLabel('Claude API key', 'claude-key'));
  const key = secretField('claude-key', state.claude.saved, 'sk-ant-…');
  box.appendChild(key);

  box.appendChild(fieldLabel('Model', 'claude-model'));
  const model = document.createElement('select');
  model.id = 'claude-model';
  model.setAttribute('style', FIELD);
  for (const m of CLAUDE_MODELS) {
    const o = document.createElement('option');
    o.value = m.id;
    o.textContent = m.label;
    if (m.id === state.claude.model) o.selected = true;
    model.appendChild(o);
  }
  box.appendChild(model);

  const row = el('div', `display:flex;gap:${SPACE.xs}px;margin-bottom:${SPACE.sm}px;`);
  // A blank key with a saved one keeps the saved key: only the model changes.
  row.appendChild(button('Save', () => {
    const k = key.value.trim();
    // Emptied first: a repaint carries half-typed fields over (see `render`).
    key.value = '';
    if (k || state.claude.saved) actions.saveClaude(k || '', model.value as ClaudeModel);
  }, { primary: true }));
  if (state.claude.saved) {
    row.appendChild(button('Remove key', () => {
      key.value = '';
      actions.saveClaude(null, model.value as ClaudeModel);
    }));
  }
  box.appendChild(row);
  box.appendChild(el('p', `${TYPE.subtitle}margin:0;color:${TC.second};`,
    'Kept on this device and sent only to Anthropic, which bills your account for use.'));
  return box;
}

function privateSettings(status: WidgetStatus, actions: PhoneActions): HTMLElement {
  const group = el('div', '');
  const card = (title: string) => {
    const box = settingsCard(title);
    group.appendChild(box);
    return box;
  };
  const copy = `${TYPE.body}margin:0 0 ${SPACE.sm}px;`;
  const widget = card('Dashboard widget');
  const vm = widgetVM(status);
  const connection = el('p', copy, esc(vm.status));
  connection.setAttribute('role', 'status');
  widget.appendChild(connection);
  widget.appendChild(button(vm.button, actions.connectWidget, { primary: true, disabled: vm.disabled }));
  widget.appendChild(el('p', `${copy}margin:${SPACE.sm}px 0 0;`, 'Add it from the Even app Dashboard.'));

  const agent = card('Use with Even AI');
  agent.appendChild(el('p', copy,
    'In Even AI → Settings → Agent configuration, add a Custom agent. Requires Even Realities App 2.5.0 or later and Tailscale on your phone.'));
  const urlLabel = el('label', `display:block;${copy}`, 'URL to paste');
  urlLabel.setAttribute('for', 'even-ai-url');
  agent.appendChild(urlLabel);
  // A read-only textarea remains selectable on iOS, including long tailnet URLs.
  const url = document.createElement('textarea');
  url.id = 'even-ai-url';
  url.readOnly = true;
  url.rows = 3;
  url.value = evenAiUrl(BOARD_BASE);
  url.setAttribute('style', `width:100%;box-sizing:border-box;resize:none;border:0;border-radius:${RADIUS}px;` +
    `padding:${SPACE.sm}px;background:${BC.second};color:${TC.first};font:400 15px/1.5 ${FONT};margin-bottom:${SPACE.sm}px;`);
  agent.appendChild(url);
  agent.appendChild(el('p', copy, 'Model: readwise'));
  agent.appendChild(el('p', `${copy}margin-bottom:0;`,
    "Token: ask Anton's Brain (<code>~/.config/brain/readwise-widget.env</code>)."));
  return group;
}

const SITE = 'https://antonmogul.github.io/readwise-g2/store';
const ISSUES = 'https://github.com/antonmogul/readwise-g2/issues';

function settings(state: PhoneState, actions: PhoneActions): HTMLElement {
  const page = el('div', '');
  page.setAttribute('data-page', 'settings');
  // No Back on first run: there is no library to go back to until a token is saved.
  page.appendChild(header('Settings', state.tokenPresent ? () => actions.go({ name: 'library' }) : null));

  const body = el('div', `padding:0 ${SPACE.screen}px ${SPACE.lg}px;`);
  const account = settingsCard(state.tokenPresent ? 'Readwise account' : 'Connect Readwise');
  if (!state.tokenPresent) {
    account.appendChild(copyLine('Paste your access token to load your Reader library here and on your glasses.'));
  }
  // A link, not a sentence: this is the first thing a new reader has to do, and
  // the address used to be text they had to retype in a browser.
  account.appendChild(textLink('Get your token at readwise.io/access_token', 'https://readwise.io/access_token'));
  account.appendChild(fieldLabel('Readwise access token', 'readwise-token'));
  const input = secretField('readwise-token', state.tokenPresent, 'Paste your token');
  account.appendChild(input);
  const row = el('div', `display:flex;gap:${SPACE.sm}px;`);
  row.appendChild(button('Save', () => {
    const token = input.value.trim();
    input.value = '';
    if (token) actions.saveToken(token);
  }, { primary: true }));
  if (state.tokenPresent) {
    row.appendChild(button('Remove token', () => { input.value = ''; actions.removeToken(); }));
  }
  account.appendChild(row);
  account.appendChild(el('p', `${TYPE.subtitle}margin:${SPACE.sm}px 0 0;color:${TC.second};`,
    'Kept on this device and sent only to Readwise.'));
  body.appendChild(account);

  body.appendChild(claudeSettings(state, actions));
  // Static gate is essential: public builds must not even carry these cards or their URL.
  if (!PUBLIC_BUILD && boardEnabled() && state.boardEnabled && state.widget) {
    body.appendChild(privateSettings(state.widget, actions));
  }

  const guide = settingsCard('Using it on your glasses');
  const help = (title: string, copy: string) => {
    guide.appendChild(el('h3', `${TYPE.title}margin:${SPACE.sm}px 0 2px;`, esc(title)));
    guide.appendChild(el('p', `${TYPE.body}margin:0;`, esc(copy)));
  };
  help('Read', 'Swipe to scroll. Press to open an article, and press again for the full text. Double tap to go back.');
  help('Archive', 'Press and hold on an article. It moves to Archive in Readwise and the next one opens.');
  help('Pick up where you left off',
    'Open Continue reading. Your place in each article is kept on this device; Readwise does not accept it from other apps.');
  help('Get a summary',
    'Articles open on the publisher\'s note or the opening lines. For an AI summary, tap the temple, then hold, ' +
    'and choose Summarise, or use the button on an article here. Each summary is kept, so you pay for it once.');
  if (!PUBLIC_BUILD && state.boardEnabled) {
    help('Ask your library',
      'Choose Ask your library from the glasses menu to start listening. Spoken questions use ' +
      'your configured Brain service over Tailscale.');
  }
  help('Open it by voice', `Ask Even AI to open ${APP_NAME}. Needs Even Realities App 2.4.0 or later.`);
  body.appendChild(guide);

  const about = settingsCard('Help and privacy');
  about.appendChild(copyLine(
    'An independent app, not made by Readwise. If something is wrong, report it with the article title and ' +
    'the version below. Never include your token or key.'));
  const links = el('div', 'display:flex;flex-direction:column;align-items:flex-start;');
  links.appendChild(textLink('Report a problem', ISSUES));
  links.appendChild(textLink('Privacy policy', `${SITE}/privacy.html`));
  links.appendChild(textLink('Terms of use', `${SITE}/terms.html`));
  about.appendChild(links);
  const version = el('p', `${TYPE.subtitle}margin:${SPACE.sm}px 0 0;color:${TC.second};`, esc(BUILD_LABEL));
  version.setAttribute('data-build', '');
  about.appendChild(version);
  body.appendChild(about);

  page.appendChild(body);
  return page;
}

// ------------------------------------------------------------------- mount

/**
 * What a rebuild must not lose: text half-typed into a field, and the focus in
 * it. A library load finishing while Settings is open repaints Settings, and a
 * token pasted a moment before vanished with the old page.
 */
function keepFields(root: HTMLElement, rebuild: () => void): void {
  const fields = [...root.querySelectorAll<HTMLInputElement>('input[id]')].map((f) => ({ id: f.id, value: f.value }));
  const focused = document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
    ? document.activeElement.id : '';
  rebuild();
  for (const { id, value } of fields) {
    const now = root.querySelector<HTMLInputElement>(`#${id}`);
    if (now && value) now.value = value;
  }
  if (focused) root.querySelector<HTMLElement>(`#${focused}`)?.focus({ preventScroll: true });
}

export function render(root: HTMLElement, state: PhoneState, actions: PhoneActions): void {
  root.setAttribute('style',
    `margin:0;min-height:100vh;background:${BC.third};font-family:${FONT};color:${TC.first};` +
    `-webkit-font-smoothing:antialiased;`);

  // Settings is the one place setup happens. Without a token there is nothing
  // else to show, so the phone opens straight into it — the old "Connect your
  // Reader library" card was a second door to the same room (Anton, 2026-11-21).
  // Until durable storage answers, "no token" is not yet known: say the app is
  // opening rather than flash setup at someone who has a token saved.
  const name = state.tokenPresent ? state.route.name : state.tokenChecked ? 'settings' : null;

  if (name === 'library') {
    const up = root.querySelector<HTMLElement>('[data-page="library"]');
    if (up) { updateLibrary(up, state, actions); return; }
  }
  keepFields(root, () => {
    root.innerHTML = '';
    if (!name) {
      root.appendChild(header(APP_NAME, null));
      root.appendChild(emptyState('Opening your library…'));
      return;
    }
    root.appendChild(
      name === 'article' ? article(state, actions)
      : name === 'settings' ? settings(state, actions)
      : library(state, actions));
  });
}
