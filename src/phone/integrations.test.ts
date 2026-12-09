import { describe, expect, it, vi } from 'vitest';
import { evenAiUrl, widgetConnection, widgetVM, type WidgetStatus } from './integrations';

const host = (saved: string | null = null, ok = true) => ({
  get: vi.fn(async () => saved), set: vi.fn(async () => ok),
});

describe('private Settings decisions', () => {
  it('does not offer Connect without a key or before the host is available', async () => {
    for (const key of ['', 'test-widget-key']) {
      const connection = widgetConnection(key, vi.fn());
      expect(widgetVM(connection.status).disabled).toBe(true);
      await connection.connect();
      expect(connection.status).not.toBe('connected');
    }
    const connection = widgetConnection('', vi.fn());
    const storage = host();
    await connection.useHost(storage);
    await connection.connect();
    expect(connection.status).toBe('unconfigured');
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('checks the exact SDK key, preserves a saved connection, and notices rotation', async () => {
    for (const [configured, saved, status] of [
      ['key', 'key', 'connected'], ['', 'saved-key', 'connected'], ['new-key', 'old-key', 'ready'],
    ]) {
      const storage = host(saved);
      const connection = widgetConnection(configured, vi.fn());
      await connection.useHost(storage);
      expect(storage.get).toHaveBeenCalledWith('widgetKey');
      expect(connection.status).toBe(status);
      expect(storage.set).not.toHaveBeenCalled();
    }
  });

  it('waits for true from the host and ignores duplicate taps while saving', async () => {
    const changed = vi.fn();
    const storage = host();
    let resolve!: (ok: boolean) => void;
    storage.set.mockImplementation(() => new Promise<boolean>((r) => { resolve = r; }));
    const connection = widgetConnection('test-widget-key', changed);
    await connection.useHost(storage);
    const saving = connection.connect();
    expect(connection.status).toBe('saving');
    await connection.connect();
    expect(storage.set).toHaveBeenCalledExactlyOnceWith('widgetKey', 'test-widget-key');
    resolve(true);
    await saving;
    expect(connection.status).toBe('connected');
    expect(changed.mock.calls.flat()).toEqual(['checking', 'ready', 'saving', 'connected']);
  });

  it.each(['false', 'throw'])('offers a retry on a %s write result without exposing the key', async (failure) => {
    const storage = host(null, false);
    if (failure === 'throw') storage.set.mockRejectedValueOnce(new Error('sensitive-key'));
    const connection = widgetConnection('sensitive-key', vi.fn());
    await connection.useHost(storage);
    await connection.connect();
    expect(connection.status).toBe('failed');
    expect(widgetVM(connection.status).disabled).toBe(false);
    expect(JSON.stringify(widgetVM(connection.status))).not.toContain('sensitive-key');
    storage.set.mockResolvedValue(true);
    await connection.connect();
    expect(connection.status).toBe('connected');
  });

  it('allows an explicit connection after a host read failure', async () => {
    const storage = host();
    storage.get.mockRejectedValueOnce(new Error('bridge timeout'));
    const connection = widgetConnection('test-widget-key', vi.fn());
    await connection.useHost(storage);
    expect(connection.status).toBe('ready');
    await connection.connect();
    expect(connection.status).toBe('connected');
  });

  it('gives every connection state a status and builds the exact agent URL', () => {
    for (const status of ['waiting', 'checking', 'unconfigured', 'ready', 'saving', 'connected', 'failed'] as WidgetStatus[]) {
      expect(widgetVM(status).status.length).toBeGreaterThan(0);
    }
    expect(evenAiUrl('https://board.test/prefix///')).toBe('https://board.test/prefix/v1/chat/completions');
  });
});
