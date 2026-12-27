import { describe, it, expect } from 'vitest';
import { failedArchives, showsNotice } from './notices';
import type { Route } from './nav';

const HOME: Route = { name: 'home', focus: 0 };
const LIST: Route = { name: 'list', view: 'recent', focus: 0 };
const READER: Route = { name: 'reader', view: 'recent', id: 'a', page: 0, back: 0 };

describe('archives that failed after the reader moved on', () => {
  it('waits for a screen with a line for it, then says it once', () => {
    const f = failedArchives();
    f.add('The quiet case');
    expect(f.take(READER)).toBeNull();
    expect(f.take(LIST)).toBe('○ Not archived · The quiet case');
    expect(f.take(LIST)).toBeNull();
  });

  it('counts several rather than naming only the last', () => {
    const f = failedArchives();
    f.add('One'); f.add('Two');
    expect(f.take(HOME)).toBe('○ 2 articles not archived');
  });

  it('never claims the reader or the asking screens', () => {
    expect(showsNotice(READER)).toBe(false);
    expect(showsNotice({ name: 'ask', phase: 'listening', page: 0, from: HOME })).toBe(false);
  });
});
