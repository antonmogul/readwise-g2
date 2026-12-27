/**
 * Which app this build is.
 *
 * One codebase ships two Even Hub apps. The default build is the public one:
 * no board, no voice Ask, no microphone; its AI is the reader's own Claude key.
 * A personal build adds a "Brain board" — a backend of your own that does
 * speech-to-text and library search — by setting `VITE_BOARD_BASE` at BUILD
 * time (`npm run pack:private` reads it from the untracked `.env.private`).
 * With no URL configured, the bundler drops the board code entirely.
 */
export const BOARD_BASE: string =
  (import.meta.env?.VITE_BOARD_BASE as string | undefined) ?? '';

export const PUBLIC_BUILD: boolean = BOARD_BASE === '';

/**
 * This app's own key for the board (`VITE_BOARD_TOKEN` in `.env.private`). It is
 * in the package, so it must be one that opens the three routes this app calls
 * and nothing else — never the board's main token.
 */
export const BOARD_TOKEN: string = PUBLIC_BUILD
  ? '' : ((import.meta.env?.VITE_BOARD_TOKEN as string | undefined) ?? '').trim();

/** Whether this build talks to a Brain board at all. */
export const boardEnabled = (): boolean => !PUBLIC_BUILD;

/**
 * What `vite.config.ts` stamps in from the manifest being packed: which app,
 * which version, which commit. Absent under vitest.
 */
type Stamp = { name: string; version: string; edition: string; commit: string };
declare const __APP__: Stamp | undefined;
const STAMP: Stamp = typeof __APP__ === 'undefined'
  ? { name: 'Test app', version: '0.0.0', edition: 'test', commit: 'local' }
  : __APP__;

/** "Later Lens 0.2.0 · public · 9f4408a" — the answer to "which one is this?". */
export const BUILD_LABEL = `${STAMP.name} ${STAMP.version} · ${STAMP.edition} · ${STAMP.commit}`;

/**
 * The app's name where the app names itself: the `name` of the manifest being
 * packed. The portal's rules want the same name in the store, the package and on
 * the glasses, and the two apps need different ones to be told apart — so a
 * rename is one line in `app.json` or `app.private.json`, and nothing here.
 */
export const APP_NAME: string = STAMP.name;
