import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';

const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(path => path && existsSync(path));

for (const reduced of [false, true]) test(`workspace tree, emoji dialog, shared editors and shortcuts (reduced motion: ${reduced})`, { skip: !browser, timeout: 120000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'error' });
  const temporaryRoot = resolve(tmpdir());
  const profile = mkdtempSync(join(temporaryRoot, 'typenap-workspace-ui-'));
  try {
    await server.listen();
    const args = ['--headless', '--disable-gpu', '--disable-extensions', '--no-first-run', `--user-data-dir=${profile}`,
      '--window-size=1280,900', '--virtual-time-budget=30000', '--dump-dom'];
    if (reduced) args.push('--force-prefers-reduced-motion');
    args.push(`http://127.0.0.1:${server.httpServer.address().port}/tests/workspace/fixture.html`);
    const { stdout } = await promisify(execFile)(browser, args, { timeout: 100000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
    const report = stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1] ?? stdout.slice(-3000);
    assert.match(report, /^PASS\r?\n/, report);
    process.stdout.write(`${report}\n`);
  } finally {
    await server.close();
    assert.equal(resolve(profile, '..'), temporaryRoot);
    rmSync(profile, { recursive: true, force: true });
  }
});
