// Slow downloads, reloads, sleeping screens and rotated devices, with a simulated camera.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, afterEach, beforeEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOOP_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream=device-count=2', '--use-fake-ui-for-media-stream'],
  ...(process.env.HOOP_BROWSER_CHANNEL ? { channel: process.env.HOOP_BROWSER_CHANNEL } : {}) });
const url = process.env.HOOP_TEST_URL || 'https://localhost:5173/';
let context, page;

beforeEach(async () => {
  context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 } });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
});
afterEach(async () => { await context.close(); });
after(async () => { await browser.close(); });

/** Replaces the inference worker; the page decides when it loads. */
async function controlWorker() {
  await page.addInitScript(() => {
    window.workers = [];
    window.Worker = class extends EventTarget {
      constructor() { super(); workers.push(this); }
      reply(data) {
        const event = new MessageEvent('message', { data });
        this.onmessage?.(event);
        this.dispatchEvent(event);
      }
      postMessage(message) {
        if (message.type === 'INIT_MODEL') this.initId = message.id;
        if (message.type === 'INFER_FRAME') {
          message.data.imageBitmap.close();
          queueMicrotask(() => this.reply({ type: 'INFER_RESULT', id: message.id, detections: window.detections || [] }));
        }
      }
      terminate() {}
    };
    window.locks = [];
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      async request() { const lock = { released: false, async release() { this.released = true; } }; locks.push(lock); return lock; },
    } });
  });
}

/** Opens the camera with a loaded model that sees a rim. */
async function readyToPractise() {
  await controlWorker();
  await page.addInitScript(() => {
    window.detections = [{ class: 'rim', confidence: 0.9, bbox: { x: 600, y: 200, width: 80, height: 28 } }];
    window.tones = 0;
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () { tones++; return createOscillator.call(this); };
  });
  await page.goto(url);
  await page.click('#btn-open-camera');
  await page.waitForFunction(() => workers.at(-1)?.initId);
  await page.evaluate(() => workers.at(-1).reply({ type: 'INIT_SUCCESS', id: workers.at(-1).initId }));
  await page.locator('#btn-practice:enabled').waitFor();
}

test('the page is cross-origin isolated, so WASM can use threads', async () => {
  await page.goto(url);
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
});

test('a slow download keeps loading while it progresses, and stalls only without progress', async () => {
  await controlWorker();
  await page.goto(url);
  const result = await page.evaluate(async () => {
    const { OnnxWorkerDetector } = await import('/src/onnx-worker-detector.js');
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const detector = new OnnxWorkerDetector();
    detector.loadTimeoutMs = 200;
    const progress = [];
    detector.onProgress = bytes => progress.push(bytes);
    let outcome = 'pending';
    detector.loadModel().then(() => { outcome = 'loaded'; }, error => { outcome = error.message; });
    const worker = workers.at(-1);
    for (let step = 1; step <= 4; step++) {
      await wait(100);
      worker.reply({ type: 'INIT_PROGRESS', id: worker.initId, modelBytes: step });
    }
    const whileProgressing = outcome;
    await wait(400);
    return { whileProgressing, progress, afterStall: outcome };
  });
  assert.deepEqual(result, { whileProgressing: 'pending', progress: [1, 2, 3, 4], afterStall: 'Worker model initialization timed out' });
});

test('the model starts loading with the camera, shows progress and offers a direct retry', async () => {
  await controlWorker();
  await page.goto(url);
  await page.evaluate(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = constraints => new Promise(resolve => { window.allowCamera = () => resolve(open(constraints)); });
  });
  await page.click('#btn-open-camera');
  await page.waitForFunction(() => workers.at(-1)?.initId);
  await page.evaluate(() => workers.at(-1).reply({ type: 'INIT_PROGRESS', id: workers.at(-1).initId, modelBytes: 6200000 }));
  assert.match(await page.locator('#practice-readiness').textContent(), /กำลังเปิดกล้อง… กำลังโหลดโมเดล 50%$/, 'Loading starts before the permission prompt is answered');
  assert.equal(await page.locator('#status-indicator').isVisible(), false, 'Progress must not push Start down and let it jump when the model is ready');
  await page.evaluate(() => { workers.at(-1).reply({ type: 'INIT_ERROR', id: workers.at(-1).initId, error: 'Connection lost' }); allowCamera(); });
  await page.locator('#btn-retry-model').click();
  assert.equal(await page.locator('#btn-retry-model').isVisible(), false);
  await page.waitForFunction(() => workers.length === 2 && workers[1].initId);
  await page.evaluate(() => workers[1].reply({ type: 'INIT_SUCCESS', id: workers[1].initId }));
  await page.waitForFunction(() => document.getElementById('practice-readiness').textContent.includes('ยังไม่เห็นห่วง'));
  assert.equal(await page.locator('#camera-start').isVisible(), false, 'The start panel gives way to the picture');
});

test('either scoring rule can be chosen before the model loads and after it fails', async () => {
  await controlWorker();
  await page.goto(url);
  const chooseRules = async (...rules) => {
    await page.click('#btn-settings-toggle');
    if (!await page.locator('#scoring-mode-select').isVisible()) await page.click('#advanced-settings > summary');
    for (const rule of rules) await page.selectOption('#scoring-mode-select', rule, { timeout: 3000 });
    await page.click('#btn-close-settings');
  };
  await chooseRules('baseline', 'two-gate', 'baseline');
  await page.click('#btn-open-camera');
  await page.waitForFunction(() => workers.at(-1)?.initId);
  await page.evaluate(() => workers.at(-1).reply({ type: 'INIT_ERROR', id: workers.at(-1).initId, error: 'Connection lost' }));
  await page.locator('#btn-retry-model').waitFor();
  await page.locator('#secondary-controls').evaluate(controls => { controls.open = true; });
  await chooseRules('two-gate', 'baseline', 'two-gate');
  await page.click('#btn-retry-model');
  await page.waitForFunction(() => workers.length === 2 && workers[1].initId);
  await page.evaluate(() => workers[1].reply({ type: 'INIT_SUCCESS', id: workers[1].initId }));
  await page.waitForFunction(() => !document.getElementById('scoring-mode-select').disabled);
  assert.equal(await page.locator('#scoring-mode-select').inputValue(), 'two-gate', 'The chosen rule is used once the model is ready');
});

test('a camera that stops during practice is heard, and Open Camera returns to the chosen one', async () => {
  await readyToPractise();
  const chosen = await page.locator('#camera-select option').nth(1).textContent();
  await page.selectOption('#camera-select', { index: 1 });
  const showsChosen = label => {
    const track = document.getElementById('camera-feed').srcObject?.getVideoTracks()[0];
    return track?.label === label && track.readyState === 'live' && !document.getElementById('camera-select').disabled;
  };
  await page.waitForFunction(showsChosen, chosen);
  await page.locator('#btn-practice:enabled').click();
  await page.evaluate(() => {
    const track = document.getElementById('camera-feed').srcObject.getVideoTracks()[0];
    track.stop();
    track.dispatchEvent(new Event('ended'));
  });
  assert.equal(await page.evaluate(() => tones), 2, 'The player hears that counting stopped');
  await page.click('#btn-open-camera');
  await page.waitForFunction(() => document.getElementById('camera-start').classList.contains('hidden') && !document.getElementById('camera-select').disabled);
  assert.equal(await page.evaluate(showsChosen, chosen), true, 'The chosen camera opens again');
});

test('a model is remembered once it has loaded, not when it is only looked at', async () => {
  await controlWorker();
  await page.goto(url);
  const choose = async model => {
    await page.click('#btn-settings-toggle');
    await page.click('#advanced-settings > summary');
    await page.selectOption('#model-preset-select', model);
  };
  const afterReload = async () => { await page.reload(); return page.locator('#model-preset-select').inputValue(); };
  await choose('roboflow-custom');
  assert.equal(await afterReload(), 'local-onnx-swish');
  await choose('local-onnx-swish-int8');
  await page.click('#btn-apply-model');
  await page.waitForFunction(() => workers.at(-1)?.initId);
  await page.evaluate(() => workers.at(-1).reply({ type: 'INIT_SUCCESS', id: workers.at(-1).initId }));
  await page.locator('#btn-apply-model:enabled').waitFor();
  assert.equal(await afterReload(), 'local-onnx-swish-int8');
  await page.evaluate(() => localStorage.setItem('hoop_selected_model_type', 'roboflow-custom'));
  assert.equal(await afterReload(), 'local-onnx-swish', 'A custom choice saved without a Model ID cannot load');
});

test('a sound file error goes away with the next sound or practice, and a model error stays', async () => {
  await readyToPractise();
  const status = page.locator('#status-indicator');
  const uploadTooLarge = async () => {
    await page.click('#btn-settings-toggle');
    await page.locator('#sound-radio-custom').check();
    await page.setInputFiles('#custom-sound-file', { name: 'big.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(11 * 1024 * 1024) });
    await page.waitForFunction(() => document.getElementById('status-text').textContent.includes('11.0 MB'));
  };
  await uploadTooLarge();
  await page.locator('#sound-radio-coin').check();
  await status.waitFor({ state: 'hidden', timeout: 3000 });
  await page.click('#btn-close-settings');
  await uploadTooLarge();
  await page.click('#btn-close-settings');
  await page.click('#btn-practice');
  await status.waitFor({ state: 'hidden', timeout: 3000 });
  await page.evaluate(() => { workers.at(-1).postMessage = function (message) { message.data.imageBitmap?.close(); queueMicrotask(() => this.reply({ type: 'INFER_RESULT', id: message.id, error: 'device lost' })); }; });
  await page.waitForFunction(() => document.getElementById('status-text').textContent.includes('device lost'));
  await page.locator('#secondary-controls').evaluate(controls => { controls.open = true; });
  await page.click('#btn-settings-toggle');
  await page.locator('#sound-radio-swish').check();
  await page.waitForTimeout(300);
  assert.equal(await status.isVisible(), true);
});

test('the screen stays on while the camera is on', async () => {
  await controlWorker();
  await page.goto(url);
  assert.equal(await page.evaluate(() => locks.length), 0);
  await page.click('#btn-open-camera');
  await page.waitForFunction(() => locks.length === 1);
  const result = await page.evaluate(async () => {
    const setVisibility = value => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    await Promise.resolve();
    setVisibility('hidden');
    const releasedWhenHidden = locks[0].released;
    setVisibility('visible');
    await Promise.resolve();
    return { releasedWhenHidden, requested: locks.length, held: !locks[1].released };
  });
  assert.deepEqual(result, { releasedWhenHidden: true, requested: 2, held: true });
});

test('score, sound, volume and confidence survive a reload; damaged values are ignored', async () => {
  await controlWorker();
  await page.goto(url);
  await page.evaluate(() => sessionStorage.setItem('hoop_score', '12'));
  await page.click('#btn-settings-toggle');
  await page.locator('#sound-radio-swish').check();
  await page.locator('#volume-slider').fill('35');
  await page.locator('#advanced-settings > summary').click();
  await page.locator('#confidence-slider').fill('50');
  await page.reload();
  const read = () => page.evaluate(() => [document.getElementById('score-value').textContent,
    document.querySelector('input[name="sound-choice"]:checked').value,
    document.getElementById('volume-label').textContent, document.getElementById('confidence-label').textContent]);
  assert.deepEqual(await read(), ['12', 'swish', '35%', '50%']);
  page.once('dialog', dialog => dialog.accept());
  await page.click('#btn-reset-score');
  await page.evaluate(() => {
    localStorage.setItem('hoop_sound', 'missing');
    localStorage.setItem('hoop_volume', 'loud');
    localStorage.setItem('hoop_confidence', '900');
    localStorage.setItem('hoop_manual_rim_roi', '{"x":"left"}');
  });
  await page.reload();
  assert.deepEqual(await read(), ['0', 'cha-ching', '80%', '90%']);
  assert.equal(await page.locator('#btn-pin-rim').textContent(), 'ล็อกห่วง', 'A damaged rim frame falls back to automatic detection');
});

test('a rim frame applies only to the orientation it was drawn in', async () => {
  await page.goto(url);
  const result = await page.evaluate(async () => {
    const { UIController } = await import('/src/ui.js');
    const ui = new UIController();
    const turn = (width, height) => {
      Object.defineProperties(ui.video, { videoWidth: { configurable: true, value: width }, videoHeight: { configurable: true, value: height } });
      ui.initCanvas(ui.video);
    };
    turn(1280, 720);
    ui.setManualRimRoi({ x: 500, y: 200, width: 100, height: 30 });
    turn(720, 1280);
    const portrait = ui.getManualRimRoi();
    turn(640, 360);
    return { portrait, landscape: ui.getManualRimRoi().bbox };
  });
  assert.deepEqual(result, { portrait: null, landscape: { x: 250, y: 100, width: 50, height: 15 } });
});

test('labels keep a readable size when the preview is small', async () => {
  await page.goto(url);
  const size = await page.evaluate(async () => {
    const { UIController } = await import('/src/ui.js');
    const ui = new UIController();
    Object.defineProperties(ui.video, { videoWidth: { value: 1280 }, videoHeight: { value: 720 } });
    ui.initCanvas(ui.video);
    const context = ui.canvas.getContext('2d');
    let font;
    context.fillText = () => { font = parseFloat(context.font.match(/([\d.]+)px/)[1]); };
    ui.drawDetections([{ class: 'rim', confidence: 0.5, bbox: { x: 500, y: 200, width: 100, height: 30 } }]);
    return font * ui.canvas.clientWidth / ui.canvas.width;
  });
  assert.ok(size > 11.5 && size < 12.5, `Label is ${size} CSS pixels`);
});
