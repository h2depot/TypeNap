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

for (const fixture of ['fixture', 'focus', 'tabular']) for (const reduced of [false, true]) test(`${fixture}: workspace UI (reduced motion: ${reduced})`, { skip: !browser, timeout: 120000 }, async () => {
  // Keep navigation loading until animation/focus checks finish in real time.
  // Chromium's virtual clock can advance timers without running animation frames.
  const pendingLoads = [];
  let focusFinished = false;
  const gate = (request, response, next) => {
    if (request.url === `/tests/workspace/${fixture}-ready`) {
      if (focusFinished) response.writeHead(204).end();
      else pendingLoads.push(response);
    } else if (request.url === `/tests/workspace/${fixture}-result` && request.method === 'POST') {
      focusFinished = true;
      pendingLoads.splice(0).forEach(load => load.writeHead(204).end());
      response.writeHead(204).end();
    } else next();
  };
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'error',
    plugins: fixture !== 'fixture' ? [{ name: 'focus-load-gate', configureServer(vite) { vite.middlewares.use(gate); } }] : [],
  });
  const temporaryRoot = resolve(tmpdir());
  const profile = mkdtempSync(join(temporaryRoot, 'typenap-workspace-ui-'));
  try {
    await server.listen();
    const args = ['--headless', '--disable-gpu', '--disable-extensions', '--no-first-run', `--user-data-dir=${profile}`,
      '--window-size=1280,900', '--dump-dom'];
    if (fixture !== 'fixture') args.push('--timeout=30000');
    else args.push('--virtual-time-budget=30000');
    if (reduced) args.push('--force-prefers-reduced-motion');
    args.push(`http://127.0.0.1:${server.httpServer.address().port}/tests/workspace/${fixture}.html`);
    const { stdout } = await promisify(execFile)(browser, args, { timeout: 100000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
    const report = stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1] ?? stdout.slice(-3000);
    assert.match(report, /^PASS\r?\n/, report);
    process.stdout.write(`${report}\n`);
  } finally {
    pendingLoads.splice(0).forEach(load => load.writeHead(204).end());
    await server.close();
    assert.equal(resolve(profile, '..'), temporaryRoot);
    rmSync(profile, { recursive: true, force: true });
  }
});
