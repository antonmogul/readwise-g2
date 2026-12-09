import { defineConfig, loadEnv } from 'vite';
import { privateWidget } from './scripts/widget.mjs';

export default defineConfig(({ mode, command }) => ({
  plugins: [privateWidget({ mode, command, boardBase: loadEnv(mode, process.cwd(), 'VITE_').VITE_BOARD_BASE })],
}));
