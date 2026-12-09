import { describe, expect, it, vi } from 'vitest';
import { widgetFiles, privateWidget } from './widget.mjs';

const files = widgetFiles('https://board.example.test:443/prefix/');
const manifest = JSON.parse(files['widget/manifest.json']);
const layout = JSON.parse(files['widget/layout.json']);

describe('private widget contract', () => {
  it('generates valid JSON and the upload-compatible GET request without embedding a key', () => {
    expect(manifest.data.endpoint).toBe('https://board.example.test/prefix/api/readwise/widget');
    expect(manifest.data.request).toEqual({
      method: 'GET', url: manifest.data.endpoint, query: { key: { from: 'config.key' } },
    });
    expect(manifest.interval.seconds).toBe(300);
    expect(manifest.data.interval).toBe(300);
    expect(manifest.config.key).toEqual({ type: 'string', source: { localStorage: 'widgetKey' }, required: true });
    expect(manifest.notify).toBeUndefined();
    expect(manifest.layout).toBe('layout.json');
  });

  it('binds every server contract field once and resolves every default within 32 UTF-8 bytes', () => {
    const fields = {
      card: ['header', 'label', 'title', 'byline', 'counts'],
      expanded: ['header', 'counts', 'row1', 'row2', 'row3', 'quote', 'source'],
    };
    const used: string[] = [];
    for (const [view, expected] of Object.entries(fields)) {
      const mapped: string[] = [];
      for (const container of layout[view].textObject) {
        used.push(container.containerName);
        const binding = manifest.bindings[container.containerName].from;
        expect(binding).toMatch(/^data\./);
        const path = manifest.data.responseMap[binding.slice(5)];
        expect(path).toMatch(new RegExp(`^\\$\\.${view}\\.`));
        const field = path.split('.')[2];
        mapped.push(field);
        const text = manifest.defaultData.response[view][field];
        expect(typeof text).toBe('string');
        expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(32);
        expect(Buffer.byteLength(container.content, 'utf8')).toBeLessThanOrEqual(32);
      }
      expect(mapped.sort()).toEqual([...expected].sort());
    }
    expect(Object.keys(manifest.bindings).sort()).toEqual(used.sort());
    expect(Object.keys(manifest.data.responseMap).sort()).toEqual(used.sort());
    expect(manifest.defaultData.response.card.title).toBe('Open Readwise to set up');
    expect(manifest.defaultData.response.expanded.row1).toBe('Open Readwise to set up');
  });

  it.each([['card', 352, 5], ['expanded', 576, 7]])('fits %s without overlap, with whole 28px lines', (view, width, count) => {
    const boxes = layout[view].textObject;
    expect(layout[view].containerTotalNum).toBe(count);
    expect(boxes).toHaveLength(count as number);
    expect(layout[view].imageObject).toEqual([]);
    expect(new Set(boxes.map((b: any) => b.containerName)).size).toBe(count);
    expect(new Set(boxes.map((b: any) => b.containerID)).size).toBe(count);
    for (const [i, box] of boxes.entries()) {
      expect(box.xPosition).toBeGreaterThanOrEqual(0);
      expect(box.yPosition).toBeGreaterThanOrEqual(0);
      expect(box.xPosition + box.width).toBeLessThanOrEqual(width as number);
      expect(box.yPosition + box.height).toBeLessThanOrEqual(288);
      expect(box.height % 28).toBe(0);
      expect(box.width).toBeGreaterThan(0);
      for (const other of boxes.slice(i + 1)) {
        const overlap = box.xPosition < other.xPosition + other.width &&
          other.xPosition < box.xPosition + box.width && box.yPosition < other.yPosition + other.height &&
          other.yPosition < box.yPosition + box.height;
        expect(overlap).toBe(false);
      }
    }
  });

  it.each(['', 'bad', 'http://board.test', 'https://secret@board.test', 'https://board.test/?key=secret', 'https://board.test/#x'])('refuses invalid release base %s', (base) => {
    expect(() => widgetFiles(base)).toThrow(/VITE_BOARD_BASE/);
  });

  it('allows HTTP for dev preview only, and emits nothing in a public build even with a stray board env', () => {
    expect(() => widgetFiles('http://localhost:4999', { preview: true })).not.toThrow();
    const emitFile = vi.fn();
    privateWidget({ mode: 'production', command: 'build', boardBase: 'https://board.test' }).generateBundle.call({ emitFile });
    expect(emitFile).not.toHaveBeenCalled();
    privateWidget({ mode: 'private', command: 'build', boardBase: 'https://board.test' }).generateBundle.call({ emitFile });
    expect(emitFile.mock.calls.map(([file]) => file.fileName)).toEqual(['widget/manifest.json', 'widget/layout.json']);
  });
});
