import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

/** Scratch HOME shared by every app launch of one run, so a restart sees the previous launch's settings. */
export const E2E_HOME = join(tmpdir(), 'kernbook-e2e-home');
export const STATE_FILE = join(tmpdir(), 'kernbook-e2e-state.json');

const REAL_HOME = homedir();

/** Environment for the app: a scratch HOME, with the toolchain and the Rust kernelspec still found in the real one. */
export const appEnv = {
  HOME: E2E_HOME,
  CARGO_HOME: process.env.CARGO_HOME ?? join(REAL_HOME, '.cargo'),
  RUSTUP_HOME: process.env.RUSTUP_HOME ?? join(REAL_HOME, '.rustup'),
  JUPYTER_PATH: process.env.JUPYTER_PATH ?? join(REAL_HOME, 'Library/Jupyter'),
  PATH: `${join(REAL_HOME, '.cargo/bin')}:${process.env.PATH}`,
};

/** Pids whose command line mentions `evcxr_jupyter` (the kernel and its worker). */
export function evcxrPids() {
  try {
    return execFileSync('pgrep', ['-f', 'evcxr_jupyter'], { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch {
    return []; // pgrep exits 1 when nothing matches
  }
}

export const tid = (id) => `[data-testid="${id}"]`;

export const readState = () => JSON.parse(readFileSync(STATE_FILE, 'utf8'));
export const writeState = (patch) => writeFileSync(STATE_FILE, JSON.stringify({ ...readState(), ...patch }));
