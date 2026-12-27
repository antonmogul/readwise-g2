/**
 * Archive failures that landed after the reader had moved on.
 *
 * Hold archives and opens the next article at once, so on a bad connection the
 * failure arrives (up to 12s later) on a screen the reader has already left.
 * It used to be dropped there: the article stayed in the queue while the
 * reader believed it archived — silent exactly when it mattered (audit,
 * 2026-12-11). It is held instead, and shown on the next screen with a line for
 * it. Never drawn over a reading sheet: a redraw scrolls that back to the top.
 */
import type { Route } from './nav';

/** Screens with a notice line. The reader has none, and asking has its own words. */
export const showsNotice = (route: Route): boolean =>
  route.name === 'home' || route.name === 'list' || route.name === 'digest'
  || route.name === 'section' || route.name === 'summary';

export function failedArchives() {
  let titles: string[] = [];
  return {
    add(title: string): void { titles.push(title); },
    /** The held line, once, if this screen can show it. */
    take(route: Route): string | null {
      if (titles.length === 0 || !showsNotice(route)) return null;
      const line = titles.length === 1
        ? `○ Not archived · ${titles[0]}`
        : `○ ${titles.length} articles not archived`;
      titles = [];
      return line;
    },
  };
}
