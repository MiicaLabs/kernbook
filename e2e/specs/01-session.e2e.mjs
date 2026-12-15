import { $, browser, expect } from '@wdio/globals';
import { tid, writeState } from '../lib.mjs';

const cell = (language) => `${tid('code-cell')}[data-language="${language}"]`;
const isDark = () => browser.execute(() => document.documentElement.classList.contains('dark'));
const osIsDark = () => browser.execute(() => matchMedia('(prefers-color-scheme: dark)').matches);

/** Clicks "Continue" on the first-launch screen: it creates the trusted starter workspace and opens welcome.md. */
async function finishOnboarding() {
  const next = $('//button[normalize-space()="Continue"]');
  if (await next.waitForExist({ timeout: 15_000 }).then(() => true, () => false)) await next.click();
  await $(tid('sidebar-left')).waitForExist();
}

/** Presses a mode of the Theme toggle group in Settings and checks it is the pressed one. */
async function chooseTheme(label) {
  const item = $(`//*[@data-testid="theme-select"]//*[normalize-space()="${label}"]`);
  await item.click();
  await expect(item).toHaveAttribute('aria-pressed', 'true');
}

describe('M1 session', () => {
  before(async () => {
    // The cache section only exists for a non-empty cache, so fake one to prove the Python cell hides it.
    const status = await browser.tauri.mock('cmd_get_rust_cache_status');
    await status.mockReturnValue({ bytes: 5 * 1024 * 1024, exists: true });
    await finishOnboarding();
  });

  it('warms the Rust slot after launch', async () => {
    await $('//*[normalize-space()="Runtimes"]').click();
    await expect($(tid('pool-state-badge'))).toHaveAttribute('data-state', 'warm', { wait: 60_000 });
  });

  it('streams the output of a Rust cell', async () => {
    await $('//*[@data-testid="sidebar-left"]//*[contains(normalize-space(),"welcome")][not(*)]').click();
    await $(`${cell('rust')} ${tid('cell-run')}`).click();
    await expect($(`${cell('rust')} ${tid('cell-output')}`)).toHaveText(/readings/, { wait: 120_000 });
    await expect($(tid('kernel-timing-first-user'))).toExist();
  });

  it('shows the Rust cache only while a Rust cell has focus', async () => {
    await $(`${cell('rust')} .cm-content`).click();
    await expect($(tid('rust-cache-section'))).toExist();
    await $(`${cell('python')} .cm-content`).click();
    await expect($(tid('rust-cache-section'))).not.toExist();
  });

  it('resizes both sidebars and switches the theme to System', async () => {
    const widths = {};
    for (const side of ['left', 'right']) {
      const bar = await $(tid(`sidebar-${side}`));
      const before = (await bar.getSize()).width;
      await browser.execute((el) => el.focus(), await $(tid(`resize-handle-${side}`)));
      await browser.keys(Array(5).fill(side === 'left' ? 'ArrowRight' : 'ArrowLeft'));
      widths[side] = (await bar.getSize()).width;
      expect(widths[side]).not.toBe(before);
    }

    await $('//*[normalize-space()="Settings"]').click();
    await chooseTheme('Light');
    expect(await isDark()).toBe(false);
    await chooseTheme('Dark');
    expect(await isDark()).toBe(true);
    await chooseTheme('System');
    expect(await isDark()).toBe(await osIsDark());
    writeState({ widths });
  });
});
