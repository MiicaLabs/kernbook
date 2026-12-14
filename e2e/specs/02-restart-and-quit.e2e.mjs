import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { $, browser, expect } from '@wdio/globals';
import { evcxrPids, readState, tid } from '../lib.mjs';

const indexHtml = fileURLToPath(new URL('../../apps/desktop/index.html', import.meta.url));

describe('M1 restart and quit', () => {
  it('keeps the sidebar widths and the System theme across a restart', async () => {
    const { widths } = readState();
    // Read the widths on the first frame the sidebars exist: a layout restored late would show the default first.
    for (const side of ['left', 'right']) {
      const bar = await $(tid(`sidebar-${side}`));
      await bar.waitForExist({ timeout: 30_000 });
      expect(Math.abs((await bar.getSize()).width - widths[side])).toBeLessThanOrEqual(1);
    }
    // The key is written by the toggle, so "system" here proves the choice was stored, not just the default.
    expect(await browser.execute(() => localStorage.getItem('kernbook-theme'))).toBe('system');
    const dark = await browser.execute(() => document.documentElement.classList.contains('dark'));
    expect(dark).toBe(await browser.execute(() => matchMedia('(prefers-color-scheme: dark)').matches));
  });

  it('paints the stored theme from a script that runs before the app bundle', () => {
    const html = readFileSync(indexHtml, 'utf8');
    const inline = html.search(/<script(?![^>]*\bsrc=)[^>]*>[^<]*prefers-color-scheme/);
    expect(inline).toBeGreaterThan(-1);
    expect(inline).toBeLessThan(html.indexOf('type="module"'));
  });

  it('leaves no evcxr_jupyter process after the window is destroyed', async () => {
    const { baselinePids } = readState();
    const ours = () => evcxrPids().filter((pid) => !baselinePids.includes(pid));
    await browser.waitUntil(() => ours().length > 0, { timeoutMsg: 'no kernel to check: the pool never warmed' });

    // Destroying the last window drives the same exit path as the red button.
    await browser.tauri
      .execute(({ core }) => core.invoke('plugin:window|destroy', { label: 'main' }))
      .catch(() => {}); // the session dies with the window
    await browser.waitUntil(() => ours().length === 0, {
      timeout: 10_000,
      timeoutMsg: `evcxr_jupyter still running after quit: ${ours()}`,
    });
  });
});
