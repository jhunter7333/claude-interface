// @vitest-environment happy-dom
import { test, expect, vi } from 'vitest';
import { render } from '@testing-library/preact';

const resized: number[][] = [];
const fitted = vi.fn();
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    options: any = {}; cols = 120; rows = 40;
    open() {} loadAddon() {} write() {} focus() {} dispose() {} refresh() {}
    resize(c: number, r: number) { resized.push([c, r]); this.cols = c; this.rows = r; }
    onData() { return { dispose() {} }; } onSelectionChange() { return { dispose() {} }; } getSelection() { return ''; }
  },
}));
// Hidden (display:none) the box measures nothing and the fit proposes a tiny size.
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() { fitted(); } proposeDimensions() { return { cols: 2, rows: 1 }; } } }));
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss() {} dispose() {} } }));

test('a hidden terminal is never squeezed: its own size stays as it was (8 Dec: back on the tab, input box at the top)', async () => {
  const { Terminal } = await import('../../src/renderer/components/Terminal');
  render(<Terminal sessionId="t1" height={400} />);
  await new Promise(r => setTimeout(r, 0));
  expect(fitted).not.toHaveBeenCalled();
  expect(resized).toEqual([]);
});
