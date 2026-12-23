// The bundled app with its real model. The bundle starts WASM threads differently from the dev server.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { build, preview } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOOP_PLAYWRIGHT_MODULE || 'playwright');
let outDir, server, url;

before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'hoop-build-'));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 0, host: 'localhost' } });
  url = server.resolvedUrls.local[0];
});
after(async () => {
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
});

for (const [provider, args] of [['WASM', ['--disable-gpu', '--disable-features=WebGPU']], ['default', ['--enable-unsafe-webgpu', '--enable-gpu']]]) {
  test(`the bundled app loads its model and reads frames (${provider} provider)`, async () => {
    const browser = await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...args],
      ...(process.env.HOOP_BROWSER_CHANNEL ? { channel: process.env.HOOP_BROWSER_CHANNEL } : {}) });
    try {
      const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
      const external = [];
      const errors = [];
      page.on('request', request => { if (!/^(blob|data):/.test(request.url()) && !request.url().startsWith(url)) external.push(request.url()); });
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => {
        window.results = [];
        const NativeWorker = Worker;
        window.Worker = class extends NativeWorker {
          constructor(...args) {
            super(...args);
            this.addEventListener('message', ({ data }) => { if (data?.type === 'INFER_RESULT') results.push(data.error || 'ok'); });
          }
        };
      });
      await page.goto(url);
      await page.click('#btn-open-camera');
      await page.waitForFunction(() => results.length >= 2, null, { timeout: 25000 });
      assert.deepEqual(await page.evaluate(() => [crossOriginIsolated, ...results.slice(0, 2)]), [true, 'ok', 'ok']);
      assert.deepEqual(external, [], 'Detection runs without contacting another host');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
}
