import { describe, expect, it } from 'vitest';
import { hubArgs, wrongPackage } from './hub.mjs';
import { APPS, appFor, assertNoDevSettings, packageName, stamp } from './apps.mjs';

describe('the two apps', () => {
  it('never share a build folder, so one cannot be packed with the other’s code', () => {
    expect(APPS.public.dist).not.toBe(APPS.private.dist);
    expect(appFor('production')).toBe(APPS.public);
    expect(appFor('private')).toBe(APPS.private);
  });

  it('names a package after its app, version and commit', () => {
    expect(packageName({ edition: 'public', version: '0.2.0', commit: '9f4408a' }))
      .toBe('readwise-public-0.2.0-9f4408a.ehpk');
    expect(stamp(APPS.public)).toMatchObject({ edition: 'public', version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
  });

  it('passes the app to every Even Hub command that would otherwise assume the public one', () => {
    expect(hubArgs('com.x.brain', ['promote', '0.7.1', '--to', 'beta']))
      .toEqual(['promote', '--package-id', 'com.x.brain', '0.7.1', '--to', 'beta']);
    expect(hubArgs('com.x.brain', ['ls'])).toEqual(['ls', 'com.x.brain']);
    // `upload` does not read the id from the .ehpk: it takes app.json's, the public one.
    expect(hubArgs('com.x.brain', ['upload', 'a.ehpk'])).toEqual(['upload', '--package-id', 'com.x.brain', 'a.ehpk']);
  });

  it('will not send one app’s package to the other', () => {
    expect(wrongPackage('public', ['upload', './readwise-private-0.7.1-abc1234.ehpk'])).toContain('private');
    expect(wrongPackage('private', ['upload', 'readwise-private-0.7.1-abc1234.ehpk'])).toBeNull();
  });

  it('refuses to build a credential in, and does not print it', () => {
    expect(() => assertNoDevSettings({ VITE_BOARD_BASE: 'https://x.example', VITE_READWISE_TOKEN: '' })).not.toThrow();
    let message = '';
    try { assertNoDevSettings({ VITE_READWISE_TOKEN: 'real-secret' }); } catch (e) { message = (e as Error).message; }
    expect(message).toContain('VITE_READWISE_TOKEN');
    expect(message).not.toContain('real-secret');
  });
});
