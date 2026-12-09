import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../widget/${name}`, import.meta.url), 'utf8'));

/** The tracked template carries no personal host or key. Only private builds emit it. */
export function widgetFiles(boardBase, { preview = false } = {}) {
  let base;
  try { base = new URL(boardBase); } catch { throw new Error('Widget needs a valid VITE_BOARD_BASE'); }
  if ((base.protocol !== 'https:' && !(preview && base.protocol === 'http:')) ||
      base.username || base.password || base.search || base.hash) {
    throw new Error('Widget needs an HTTPS VITE_BOARD_BASE without credentials, query or fragment');
  }
  const manifest = read('manifest.json');
  const endpoint = `${base.href.replace(/\/+$/, '')}/api/readwise/widget`;
  manifest.data.endpoint = endpoint;
  manifest.data.request.url = endpoint;
  return {
    'widget/manifest.json': JSON.stringify(manifest, null, 2) + '\n',
    'widget/layout.json': JSON.stringify(read('layout.json'), null, 2) + '\n',
  };
}

/** Also serve the generated JSON to Developer hub → Widget preview in private dev mode. */
export function privateWidget({ mode, command, boardBase }) {
  return {
    name: 'readwise-private-widget',
    generateBundle() {
      if (mode !== 'private') return;
      for (const [fileName, source] of Object.entries(widgetFiles(boardBase))) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.split('?')[0].startsWith('/widget/')) return next();
        // Vite can otherwise serve the source template directly from the root.
        const files = mode === 'private' && command === 'serve'
          ? widgetFiles(boardBase, { preview: true }) : {};
        const body = files[req.url.split('?')[0].slice(1)];
        res.statusCode = body ? 200 : 404;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(body ?? '{"error":"Widget unavailable"}');
      });
    },
  };
}
