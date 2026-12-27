/** @vitest-environment happy-dom */
import { afterEach, expect, it, vi } from 'vitest';
import { localStorageOnly } from '../readwise/storage';

// Exercise the actual controller/DOM seam without hardware or Readwise requests.
vi.mock('../readwise/token', () => ({
  readToken: () => '', saveToken: vi.fn(), hydrate: async () => '',
}));
vi.mock('../brain/settings', () => ({
  readClaude: () => null, saveClaude: vi.fn(), hydrateClaude: async () => null,
}));
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

it('wires the private Connect button through the injected host and renders confirmed storage', async () => {
  vi.stubEnv('VITE_WIDGET_KEY', 'test-widget-key');
  const { mountPhone } = await import('./app');
  const root = document.createElement('div');
  const phone = mountPhone(root);
  const host = { get: vi.fn(async () => ''), set: vi.fn(async () => true) };
  // The bridge is up: storage first, then the widget, in `main.ts`'s order.
  phone.useStorage(localStorageOnly());
  phone.useWidgetHost(host);
  await vi.waitFor(() => expect(root.textContent).toContain('Not connected'));
  (root.querySelector('[aria-label="Dashboard widget"] button') as HTMLButtonElement).click();
  await vi.waitFor(() => expect(root.querySelector('[aria-label="Dashboard widget"] [role="status"]')?.textContent).toBe('Connected'));
  expect(host.set).toHaveBeenCalledExactlyOnceWith('widgetKey', 'test-widget-key');
  expect(root.innerHTML).not.toContain('test-widget-key');
  phone.unmount();
});

it('does not touch widget storage or show private cards in the public build, even with a stray widget key', async () => {
  vi.stubEnv('VITE_BOARD_BASE', '');
  vi.stubEnv('VITE_WIDGET_KEY', 'test-widget-key');
  const { mountPhone } = await import('./app');
  const root = document.createElement('div');
  const phone = mountPhone(root);
  const host = { get: vi.fn(async () => ''), set: vi.fn(async () => true) };
  // The bridge is up: storage first, then the widget, in `main.ts`'s order.
  phone.useStorage(localStorageOnly());
  phone.useWidgetHost(host);
  await vi.waitFor(() => expect(root.textContent).toContain('Readwise access token'));
  expect(root.textContent).not.toContain('Dashboard widget');
  expect(root.textContent).not.toContain('Use with Even AI');
  expect(host.get).not.toHaveBeenCalled();
  expect(host.set).not.toHaveBeenCalled();
  phone.unmount();
});
