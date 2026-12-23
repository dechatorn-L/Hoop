// Actual ONNX execution on controlled pixels. This does not measure basketball accuracy.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOOP_PLAYWRIGHT_MODULE || 'playwright');

test('one actual ONNX worker switches from the rim crop to full-frame and back', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.HOOP_BROWSER_CHANNEL ? { channel: process.env.HOOP_BROWSER_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    page.on('console', message => { if (/ONNX|Inference|Frame capture/.test(message.text())) console.log(message.text()); });
    page.on('pageerror', error => console.log('Browser error:', error.message));
    const waitForFrames = async count => {
      try { await page.waitForFunction(count => framesReceived.length >= count, count, { timeout: 30000, polling: 50 }); }
      catch (error) {
        console.log(await page.evaluate(() => JSON.stringify({
          sent: framesSent, received: framesReceived, workersCreated, state: app.practiceState,
          videoReady: app.videoElement.readyState, canPractice: app.canPractice,
          cameraReady: app.cameraReady, modelReady: app.modelReady, inferring: app.isInferring,
          loaded: app.detector.onnxDetector.isLoaded, error: app.detector.onnxDetector.loadError?.message,
        })));
        throw error;
      }
    };
    await page.route('**/', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/<script\b[^>]*src="\/src\/main\.js[^\"]*\"[^>]*><\/script>/g, '') });
    });
    await page.goto(process.env.HOOP_TEST_URL || 'https://localhost:5173/');
    await page.evaluate(async () => {
      window.requestAnimationFrame = () => 0;
      window.framesSent = [];
      window.framesReceived = [];
      window.workersCreated = 0;
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args);
          workersCreated++;
          this.addEventListener('message', event => {
            if (event.data.type === 'INFER_RESULT') framesReceived.push(event.data);
          });
        }
        postMessage(message, ...args) {
          if (message.type === 'INFER_FRAME') {
            const { imageBitmap, originalWidth, originalHeight } = message.data;
            framesSent.push({ bitmap: [imageBitmap.width, imageBitmap.height], source: [originalWidth, originalHeight] });
          }
          return super.postMessage(message, ...args);
        }
      };
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#727272';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const video = document.getElementById('camera-feed');
      video.srcObject = canvas.captureStream(15);
      await video.play();
      const { HoopCounterApp } = await import('/src/main.js');
      window.app = new HoopCounterApp();
      await app.init();
      app.cameraReady = true;
      app.ui.initCanvas();
      app.ui.setManualRimRoi({ x: 500, y: 200, width: 100, height: 30 });
      await app.loadActiveModel({ modelType: 'local-onnx-swish' });
      if (!app.modelReady) throw new Error(app.ui.statusText.textContent);
      app.tracker.score = 4;
      app.ui.setScore(4);
      app.togglePractice();
      app.mainLoop();
    });
    await waitForFrames(1);
    await page.locator('#secondary-controls > summary').click();
    await page.locator('#btn-settings-toggle').click();
    await page.locator('#advanced-settings > summary').click();
    await page.selectOption('#scoring-mode-select', 'baseline');
    await page.evaluate(async () => {
      if (app.practiceState !== 'paused') throw new Error('Mode change must pause Practice');
      await new Promise(resolve => setTimeout(resolve, 60));
      app.togglePractice();
      app.mainLoop();
    });
    await waitForFrames(2);
    await page.selectOption('#scoring-mode-select', 'two-gate');
    await page.evaluate(async () => {
      await new Promise(resolve => setTimeout(resolve, 60));
      app.togglePractice();
      app.mainLoop();
    });
    await waitForFrames(3);
    const result = await page.evaluate(() => ({
      workers: workersCreated, sent: framesSent,
      errors: framesReceived.map(frame => frame.error || null),
      inferenceMs: framesReceived.map(frame => frame.inferenceTimeMs),
      score: app.tracker.getScore(), display: app.ui.currentScore, mode: app.tracker.mode,
    }));
    assert.equal(result.workers, 1);
    assert.deepEqual(result.sent, [
      { bitmap: [400, 400], source: [400, 400] },
      { bitmap: [1280, 720], source: [1280, 720] },
      { bitmap: [400, 400], source: [400, 400] },
    ]);
    assert.deepEqual(result.errors, [null, null, null]);
    assert.equal(result.score, 4);
    assert.equal(result.display, 4);
    assert.equal(result.mode, 'two-gate');
    console.log(JSON.stringify(result));
    await page.evaluate(() => {
      app.detector.onnxDetector.dispose();
      document.getElementById('camera-feed').srcObject.getTracks().forEach(track => track.stop());
    });
  } finally { await browser.close(); }
});
