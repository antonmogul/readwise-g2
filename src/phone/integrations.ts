/** Private Settings decisions. The host functions arrive from main.ts, never the SDK. */
export const WIDGET_STORAGE_KEY = 'widgetKey';
export type WidgetHost = {
  get(key: string): Promise<string | null | undefined>;
  set(key: string, value: string): Promise<boolean>;
};
export type WidgetStatus = 'waiting' | 'checking' | 'unconfigured' | 'ready' | 'saving' | 'connected' | 'failed';

export function widgetVM(status: WidgetStatus) {
  const labels: Record<WidgetStatus, string> = {
    waiting: 'Open Readwise in the Even app to connect.',
    checking: 'Checking connection…',
    unconfigured: 'Widget setup is not available in this build.',
    ready: 'Not connected',
    saving: 'Connecting…',
    connected: 'Connected',
    failed: 'Could not save the connection. Try again.',
  };
  return {
    status: labels[status],
    button: status === 'saving' ? 'Connecting…' : 'Connect widget',
    disabled: status !== 'ready' && status !== 'failed',
  };
}

export const evenAiUrl = (boardBase: string): string =>
  `${boardBase.replace(/\/+$/, '')}/v1/chat/completions`;

/** Only a confirmed host write counts; the webview's mirror cannot configure a widget. */
export function widgetConnection(key: string, changed: (status: WidgetStatus) => void) {
  let host: WidgetHost | null = null;
  let status: WidgetStatus = key ? 'waiting' : 'unconfigured';
  const update = (next: WidgetStatus) => { status = next; changed(next); };
  return {
    get status() { return status; },
    async useHost(next: WidgetHost): Promise<void> {
      host = next;
      update('checking');
      let saved: string | null | undefined;
      try { saved = await next.get(WIDGET_STORAGE_KEY); } catch { /* An explicit Connect can still repair storage. */ }
      update(saved && (!key || saved === key) ? 'connected' : key ? 'ready' : 'unconfigured');
    },
    async connect(): Promise<void> {
      if (!host || !key || widgetVM(status).disabled) return;
      update('saving');
      try {
        update(await host.set(WIDGET_STORAGE_KEY, key) === true ? 'connected' : 'failed');
      } catch {
        // Bridge errors may include values; show a fixed message, never the key.
        update('failed');
      }
    },
  };
}
