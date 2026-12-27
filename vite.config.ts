import { defineConfig, loadEnv } from 'vite';
import { privateWidget } from './scripts/widget.mjs';
import { appFor, assertNoDevSettings, stamp, APPS } from './scripts/apps.mjs';

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const app = appFor(mode);
  if (command === 'build') assertNoDevSettings(env);
  // The dev server runs without a private manifest; a build must have its own.
  const id = command === 'build' ? stamp(app) : { ...stamp(APPS.public), edition: 'dev' };
  return {
    define: { __APP__: JSON.stringify(id) },
    build: { outDir: app.dist, emptyOutDir: true },
    plugins: [
      privateWidget({ mode, command, boardBase: env.VITE_BOARD_BASE }),
      { name: 'readwise-title', transformIndexHtml: (html: string) => html.replace(/<title>.*?<\/title>/, () => `<title>${id.name}</title>`) },
    ],
  };
});
