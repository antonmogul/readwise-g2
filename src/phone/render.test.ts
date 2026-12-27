/**
 * @vitest-environment happy-dom
 *
 * First run on the phone. Settings is the one place setup happens: with no
 * token the phone opens straight into it, and before storage has answered it
 * says it is opening rather than flash setup at someone who has a token saved.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, type PhoneState, type PhoneActions } from './render';
import { noFilter } from './views';

const state = (over: Partial<PhoneState> = {}): PhoneState => ({
  route: { name: 'library' }, filter: noFilter(), docs: [], viewDocs: [],
  stale: false, syncedAt: null, error: null, loading: false,
  article: null, articleLoading: false,
  tokenPresent: false, tokenChecked: true,
  claude: { saved: false, model: 'claude-opus-5-5' }, boardEnabled: false,
  widget: null,
  ...over,
});

const actions = (): PhoneActions => ({
  go: vi.fn(), setFilter: vi.fn(), refresh: vi.fn(), archive: vi.fn(),
  summarise: vi.fn(), saveToken: vi.fn(), removeToken: vi.fn(), saveClaude: vi.fn(),
  connectWidget: vi.fn(),
});

const draw = (s: PhoneState) => {
  const root = document.createElement('div');
  render(root, s, actions());
  return root;
};

describe('phone first run', () => {
  it('with no token, opens straight into Settings — no Back, no second setup card', () => {
    const root = draw(state());
    expect(root.textContent).toContain('Readwise access token');
    expect(root.textContent).toContain('Claude API key');
    expect(root.textContent).not.toContain('Connect your Reader library');
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Back');
  });

  it('says it is opening until storage has answered, so a saved token never sees setup flash', () => {
    const root = draw(state({ tokenChecked: false }));
    expect(root.textContent).toContain('Opening your library');
    expect(root.querySelector('input')).toBeNull();
  });

  it('with a token, shows the library with Settings one tap away, and Back from Settings', () => {
    const lib = draw(state({ tokenPresent: true }));
    expect(lib.querySelector('[aria-label="Open settings"]')).not.toBeNull();
    expect(lib.textContent).not.toContain('Readwise access token');
    const settings = draw(state({ tokenPresent: true, route: { name: 'settings' } }));
    expect([...settings.querySelectorAll('button')].map((b) => b.textContent)).toContain('Back');
  });
});

describe('private phone integrations', () => {
  it('keeps both cards out of public Settings even when widget state is supplied', () => {
    const root = draw(state({ widget: 'ready' }));
    expect(root.textContent).not.toContain('Dashboard widget');
    expect(root.textContent).not.toContain('Use with Even AI');
    expect(root.querySelector('#even-ai-url')).toBeNull();
  });

  it('shows the exact agent setup details and dispatches Connect', () => {
    const root = document.createElement('div');
    const a = actions();
    render(root, state({ boardEnabled: true, widget: 'ready' }), a);
    const widget = root.querySelector('[aria-label="Dashboard widget"]')!;
    expect(widget.textContent).toContain('Not connected');
    expect(widget.textContent).toContain('Add it from the Even app Dashboard.');
    (widget.querySelector('button') as HTMLButtonElement).click();
    expect(a.connectWidget).toHaveBeenCalledOnce();
    expect((root.querySelector('#even-ai-url') as HTMLTextAreaElement).value).toBe('http://board.test/v1/chat/completions');
    expect(root.textContent).toContain('Model: readwise');
    expect(root.textContent).toContain("Token: ask Anton's Brain (~/.config/brain/readwise-widget.env)");
  });

  it.each(['waiting', 'checking', 'unconfigured', 'saving', 'connected'] as const)('disables Connect while %s', (widget) => {
    const root = draw(state({ boardEnabled: true, widget }));
    const button = root.querySelector('[aria-label="Dashboard widget"] button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    if (widget === 'connected') expect(root.textContent).toContain('Connected');
  });
});
