import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { E2E_HOME, STATE_FILE, appEnv, evcxrPids } from './lib.mjs';

// Built by `npm run build:app`. Override when CARGO_TARGET_DIR is not the workspace `target/`.
const application =
  process.env.KERNBOOK_E2E_APP ?? fileURLToPath(new URL('../target/debug/kernbook-app', import.meta.url));

export const config = {
  runner: 'local',
  // Spec files run in name order and each one launches the app again: 02 is the restart of 01.
  specs: ['./specs/*.e2e.mjs'],
  maxInstances: 1,
  services: [['@wdio/tauri-service', { driverProvider: 'embedded', env: appEnv }]],
  capabilities: [{ browserName: 'tauri', 'tauri:options': { application } }],
  framework: 'mocha',
  mochaOpts: { ui: 'bdd', timeout: 180_000 },
  reporters: ['spec'],
  waitforTimeout: 30_000,
  logLevel: 'warn',

  onPrepare() {
    rmSync(E2E_HOME, { recursive: true, force: true });
    rmSync(STATE_FILE, { force: true });
    mkdirSync(E2E_HOME, { recursive: true });
    // Kernels that already run (the developer's own) are not the app's leftovers.
    writeFileSync(STATE_FILE, JSON.stringify({ baselinePids: evcxrPids() }));
  },
  onComplete() {
    rmSync(E2E_HOME, { recursive: true, force: true });
  },
};
