import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, afterEach, beforeEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOOP_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, ...(process.env.HOOP_BROWSER_CHANNEL ? { channel: process.env.HOOP_BROWSER_CHANNEL } : {}) });
let page;
beforeEach(async () => {
  page = await browser.newPage({ ignoreHTTPSErrors: true });
  await page.route('**/', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/<script\b[^>]*src="\/src\/main\.js[^"]*"[^>]*><\/script>/g, '') });
  });
  await page.goto(process.env.HOOP_TEST_URL || 'https://localhost:5173/');
  await page.evaluate(() => {
    window.workerInstances = [];
    window.autoInit = true;
    window.Worker = class extends EventTarget {
      constructor() { super(); this.messages = []; workerInstances.push(this); }
      emit(data) {
        const event = new MessageEvent('message', { data });
        this.onmessage?.(event);
        this.dispatchEvent(event);
      }
      postMessage(message) {
        this.messages.push(message);
        if (message.type === 'INIT_MODEL' && autoInit) queueMicrotask(() => this.emit({ id: message.id, type: 'INIT_SUCCESS' }));
        if (message.type === 'INFER_FRAME') message.data.imageBitmap.close();
      }
      terminate() { this.terminated = true; }
    };
    window.nativeCreateImageBitmap = window.createImageBitmap.bind(window);
    window.createImageBitmap = async () => ({ close() {} });
  });
});
afterEach(async () => { await page.close(); });
after(async () => { await browser.close(); });

async function setupPractice() {
  await page.evaluate(async () => {
    const { HoopCounterApp } = await import('/src/main.js');
    window.clock = 10000;
    Date.now = () => clock;
    Object.defineProperty(performance, 'now', { value: () => clock });
    window.requestAnimationFrame = () => 0;
    window.services = {
      camera: { onError() {} },
      detector: { detections: [], async detect() { return this.detections; }, clearDetections() { this.detections = []; } },
      sound: { plays: 0, alerts: 0, playScoreSound() { this.plays++; }, playAlert() { this.alerts++; } },
    };
    window.app = new HoopCounterApp(services);
    await app.init();
    Object.defineProperties(app.videoElement, {
      readyState: { configurable: true, value: 4 }, videoWidth: { value: 640 }, videoHeight: { value: 480 },
    });
    app.ui.initCanvas();
    app.ui.setManualRimRoi({ x: 100, y: 100, width: 80, height: 20 });
    app.tracker.setMode('baseline'); // Loading a model without a local provider selects this rule
    app.cameraReady = app.modelReady = true;
    app.togglePractice();
    window.step = async detections => {
      clock += 1000 / 60;
      services.detector.detections = detections;
      app.mainLoop();
      await Promise.resolve();
    };
  });
}

test('ROI Turbo crops Roboflow frames from the app loop and restores source coordinates', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const { ObjectDetector } = await import('/src/detector.js');
    const detector = app.detector = new ObjectDetector();
    await detector._loadRoboflowEngine();
    detector.isLoaded = true;
    detector.roboflowWorkerId = 'controlled-worker';
    app.ui.setManualRimRoi({ x: 300, y: 200, width: 80, height: 20 });
    const crops = [], inputs = [], bitmaps = [];
    const createBitmap = window.createImageBitmap = async (source, ...crop) => {
      crops.push(crop);
      const canvas = document.createElement('canvas');
      canvas.width = crop[2] || source.videoWidth;
      canvas.height = crop[3] || source.videoHeight;
      const bitmap = await nativeCreateImageBitmap(canvas);
      bitmaps.push(bitmap);
      return bitmap;
    };
    detector.roboflowEngine.infer = async (_id, image) => {
      inputs.push(image.bitmapImage ? [image.bitmapImage.width, image.bitmapImage.height] : 'full-frame');
      return [{ class: 'ball', x: 50, y: 30, width: 20, height: 10, confidence: 0.9 }];
    };
    let pending;
    const detect = detector.detect.bind(detector);
    detector.detect = (...args) => pending = detect(...args);
    const frame = async () => {
      detector.lastInferenceTime = -Infinity;
      app.mainLoop();
      await pending;
    };
    await frame();
    const bbox = detector.lastDetections[0]?.bbox;
    const bitmapClosed = bitmaps.length === 1 && bitmaps[0].width === 0;
    app.ui.toggleHoopRoi.checked = false;
    app.ui.toggleHoopRoi.dispatchEvent(new Event('change'));
    await frame();
    app.ui.toggleHoopRoi.checked = true;
    app.ui.toggleHoopRoi.dispatchEvent(new Event('change'));
    window.createImageBitmap = undefined;
    await frame();
    const fallbackBox = detector.lastDetections[0]?.bbox;
    window.createImageBitmap = createBitmap;
    app.ui.clearManualRimRoi();
    await frame();
    detector.onnxDetector.dispose();
    return { crops, inputs, bbox, bitmapClosed, fallbackBox };
  });
  assert.deepEqual(result, {
    crops: [[180, 160, 320, 116]],
    inputs: [[320, 116], 'full-frame', 'full-frame', 'full-frame'],
    bbox: { x: 220, y: 185, width: 20, height: 10 },
    bitmapClosed: true,
    fallbackBox: { x: 40, y: 25, width: 20, height: 10 },
  });
});

test('local models count with twoGate and a rim crop by default, in the existing Local worker and preserves score and cooldown', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const { ObjectDetector } = await import('/src/detector.js');
    app.detector = new ObjectDetector();
    await app.loadActiveModel({ modelType: 'local-onnx-swish' });
    const defaultMode = app.tracker.mode;
    app.setScoringMode('baseline');
    app.togglePractice();
    app.tracker.score = app.ui.currentScore = 7;
    app.ui.setScore(7);
    const workersBefore = workerInstances.length;
    const select = document.getElementById('scoring-mode-select');
    select.value = 'two-gate';
    select.dispatchEvent(new Event('change'));
    const paused = app.practiceState === 'paused';
    app.togglePractice();
    const crops = [];
    window.createImageBitmap = async (_source, ...crop) => { crops.push(crop); return { close() {} }; };
    const worker = workerInstances.at(-1), post = worker.postMessage.bind(worker);
    const observations = [70, 145]; // Top edges: source centers 80, 155.
    worker.postMessage = message => {
      post(message);
      if (message.type === 'INFER_FRAME') {
        const y = observations.shift();
        queueMicrotask(() => worker.emit({ type: 'INFER_RESULT', id: message.id,
          detections: y === undefined ? [] : [{ class: 'ball', bbox: { x: 130, y, width: 20, height: 20 }, confidence: 0.9 }] }));
      }
    };
    for (let frame = 0; frame < 4; frame++) {
      clock += 100;
      app.mainLoop();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const request = worker.messages.filter(message => message.type === 'INFER_FRAME').at(-1);
    const cooldown = app.tracker.cooldownEndTime;
    const score = app.tracker.getScore();
    const display = app.ui.currentScore;
    select.value = 'baseline';
    select.dispatchEvent(new Event('change'));
    worker.emit({ type: 'INFER_RESULT', id: request.id, detections: [{ class: 'made basket' }] });
    const result = { defaultMode, paused, score, display, plays: services.sound.plays,
      crops, dimensions: [request.data.originalWidth, request.data.originalHeight],
      sameWorkers: workerInstances.length === workersBefore,
      switchedBack: app.tracker.mode === 'baseline' && app.practiceState === 'paused',
      cooldownKept: app.tracker.cooldownEndTime === cooldown,
      staleCleared: app.detector.onnxDetector.lastDetections.length === 0 };
    app.detector.onnxDetector.dispose();
    return result;
  });
  assert.deepEqual(result, { defaultMode: 'two-gate', paused: true, score: 8, display: 8, plays: 1,
    crops: Array.from({ length: 4 }, () => [0, 0, 300, 270]), dimensions: [300, 270],
    sameWorkers: true, switchedBack: true, cooldownKept: true, staleCleared: true });
});

test('twoGate needs a rim, gives way to baseline for a custom API model and returns with a local model', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const { ObjectDetector } = await import('/src/detector.js');
    app.detector = new ObjectDetector();
    await app.detector._loadRoboflowEngine();
    await app.loadActiveModel({ modelType: 'local-onnx-swish' });
    app.setScoringMode('two-gate');
    app.ui.clearManualRimRoi();
    app.togglePractice();
    const needsRim = app.practiceState !== 'practice' && !app.canPractice;
    app.ui.setManualRimRoi({ x: 100, y: 100, width: 80, height: 20 });
    app.detector.roboflowEngine.startWorkerByModelId = async () => 'controlled-api-worker';
    await app.loadActiveModel({ modelType: 'roboflow-custom', customModelId: 'test/1', customApiKey: 'rf_controlled-key' });
    const resetToBaseline = app.tracker.mode === 'baseline';
    app.setScoringMode('two-gate');
    const rejectedApiMode = app.tracker.mode === 'baseline';
    const optionDisabled = document.querySelector('#scoring-mode-select [value="two-gate"]').disabled;
    await app.loadActiveModel({ modelType: 'local-onnx-swish' });
    const restored = app.tracker.mode;
    app.detector.onnxDetector.dispose();
    return { needsRim, resetToBaseline, rejectedApiMode, optionDisabled, restored };
  });
  assert.deepEqual(result, { needsRim: true, resetToBaseline: true, rejectedApiMode: true, optionDisabled: true, restored: 'two-gate' });
});

test('only observed ball movement scores; render extrapolation cannot score', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const ball = y => ({ class: 'ball', bbox: { x: 130, y, width: 20, height: 20 } });
    await step([ball(70)]);
    const empty = [];
    for (let frame = 0; frame < 20; frame++) await step(empty);
    const missingScore = app.tracker.getScore();
    await step([ball(70)]);
    await step([ball(105)]);
    return { missingScore, observedScore: app.tracker.getScore(), displayedScore: app.ui.currentScore, plays: services.sound.plays };
  });
  assert.deepEqual(result, { missingScore: 0, observedScore: 1, displayedScore: 1, plays: 1 });
});

test('undo corrects the last basket once without sound or stale inference scoring', async () => {
  await setupPractice();
  assert.equal(await page.locator('#btn-undo-score').count(), 1);
  assert.equal(await page.locator('#btn-undo-score').isDisabled(), true);
  await page.evaluate(async () => {
    window.made = [{ class: 'made basket', bbox: { x: 130, y: 100, width: 20, height: 20 } }];
    await step(structuredClone(made));
    clock += 2100;
    await step(structuredClone(made));
    window.cooldown = app.tracker.cooldownEndTime;
    services.detector.detect = () => new Promise(resolve => { window.resolvePending = resolve; });
    app.mainLoop();
  });
  await page.locator('#btn-undo-score').click();
  const result = await page.evaluate(async () => {
    resolvePending(structuredClone(made));
    await Promise.resolve();
    await Promise.resolve();
    return { score: app.tracker.getScore(), display: app.ui.currentScore, plays: services.sound.plays,
      state: app.practiceState, cooldownKept: app.tracker.cooldownEndTime === cooldown,
      cleared: app.latestDetections.length === 0, animation: app.ui.scoreElement.classList.contains('scored-anim') };
  });
  assert.deepEqual(result, { score: 1, display: 1, plays: 2, state: 'practice', cooldownKept: true, cleared: true, animation: false });
  assert.equal(await page.locator('#btn-undo-score').isDisabled(), true);
  await page.evaluate(async () => {
    services.detector.detect = async () => services.detector.detections;
    await step(structuredClone(made));
  });
  assert.equal(await page.locator('#score-value').textContent(), '1');
  await page.evaluate(async () => { clock += 2100; await step(structuredClone(made)); app.pausePractice(); });
  assert.equal(await page.locator('#btn-undo-score').isDisabled(), false);
  await page.locator('#secondary-controls > summary').click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#btn-reset-score').click();
  assert.equal(await page.locator('#score-value').textContent(), '0');
  assert.equal(await page.locator('#btn-undo-score').isDisabled(), true);
});

test('a rim the detector misses for a moment stays ready, then expires', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    app.pausePractice();
    app.ui.clearManualRimRoi();
    const seen = [];
    const observe = async (detections, wait) => { clock += wait; await step(detections); seen.push(app.canPractice); };
    await observe([{ class: 'rim', confidence: 0.4, bbox: { x: 100, y: 100, width: 80, height: 20 } }], 100);
    await observe([], 4000);
    const boxKept = app.latestDetections.length === 1;
    app.togglePractice();
    const anchored = app.tracker.getFreshRim()?.x;
    app.pausePractice();
    await observe([], 2000);
    return { seen, boxKept, anchored };
  });
  assert.deepEqual(result, { seen: [true, true, false], boxKept: true, anchored: 100 });
});

test('an automatic rim is cropped while it is seen and brings back the full frame when lost', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    app.pausePractice();
    app.ui.clearManualRimRoi();
    app.tracker.setMode('two-gate');
    const crops = [];
    const rim = () => [{ class: 'rim', confidence: 0.4, bbox: { x: 100, y: 100, width: 80, height: 20 } }];
    services.detector.detect = async (_video, crop, focus) => { crops.push(focus ? crop.x : 'full'); return services.detector.detections; };
    clock += 100; await step(rim());
    app.togglePractice();
    clock += 100; await step(rim());
    clock += 100; await step([]);
    clock += 1600; await step([]);
    clock += 100; await step(rim());
    clock += 100; await step(rim());
    return crops;
  });
  assert.deepEqual(result, ['full', 100, 100, 260, 'full', 100]);
});

test('setup looks closely at the rim every other time and searches parts of the picture for a far one', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    app.pausePractice();
    app.ui.clearManualRimRoi();
    app.tracker.setMode('two-gate');
    app.checkCount = 0;
    const looks = [];
    const far = (confidence, isCloseLook) => Object.assign([{ class: 'rim', confidence, bbox: { x: 100, y: 100, width: 80, height: 20 } }], { isCloseLook });
    services.detector.detect = async (_video, look, focus) => { looks.push(focus ? look.x + look.width / 2 : 'whole'); return services.detector.detections; };
    const next = async detections => { clock += 100; await step(detections); };
    for (let i = 0; i < 6; i++) await next([]);
    const searching = looks.splice(0);
    await next(far(0.85, true));
    // The whole picture is less sure about the same rim, and briefly sees a false one
    const ball = { class: 'ball', confidence: 0.8, bbox: { x: 300, y: 50, width: 20, height: 20 } };
    await next(Object.assign([{ ...far(0.4)[0], bbox: { x: 500, y: 300, width: 80, height: 20 } }, ball]));
    const kept = [app.primaryRim.confidence, app.primaryRim.bbox.x];
    await next(far(0.86, true));
    const ballStillShown = app.latestDetections.some(d => d.class === 'ball');
    await next([]);
    return { searching, found: looks.slice(1), kept, ballStillShown };
  });
  // The three squares of a 640 x 480 picture are centered at 240, 320 and 400
  assert.deepEqual(result, { searching: ['whole', 240, 'whole', 320, 'whole', 400], found: [140, 'whole', 140], kept: [0.85, 100], ballStillShown: true });
});

test('a locked frame that no longer fits pauses practice with an alert, and a redrawn one is trusted', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    services.detector.currentProvider = 'onnx';
    const readiness = () => document.getElementById('practice-readiness').textContent;
    const rimAt = x => [{ class: 'rim', confidence: 0.8, bbox: { x, y: 100, width: 80, height: 20 } }];
    const watch = async (x, seconds) => { for (let i = 0; i < seconds * 10; i++) { clock += 83; await step(rimAt(x)); } };
    await watch(100, 1);
    const fits = app.practiceState;
    await watch(160, 3);
    const moved = { state: app.practiceState, alerts: services.sound.alerts, ready: app.canPractice, text: readiness(), controls: document.getElementById('secondary-controls').open };
    await watch(102, 1);
    const back = app.canPractice;
    await watch(160, 3);
    app.ui.startDrawingRim();
    app._updatePracticeControls();
    const framing = readiness();
    app.ui.stopDrawingRim();
    await watch(160, 1);
    const cancelled = app.canPractice;
    app.ui.setManualRimRoi({ x: 300, y: 100, width: 80, height: 20 });
    await watch(160, 3);
    return { fits, moved, back, framing, cancelled, redrawn: app.canPractice };
  });
  assert.deepEqual(result, {
    fits: 'practice',
    moved: { state: 'paused', alerts: 1, ready: false, text: 'พักการฝึกซ้อม — กล้องขยับ กรอบที่ล็อกไว้ไม่ตรงห่วงแล้ว กดแก้ไขห่วงหรือปลดล็อก', controls: true },
    back: true,
    framing: 'พักการฝึกซ้อม — ตีกรอบรอบห่วง แล้วกดยืนยันกรอบห่วง',
    cancelled: false,
    redrawn: true,
  });
});

test('a rim that stays out of sight during practice is announced once, and a failed model is heard', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    services.detector.currentProvider = 'onnx';
    const rim = () => [{ class: 'rim', confidence: 0.8, bbox: { x: 100, y: 100, width: 80, height: 20 } }];
    const watch = async (detections, seconds) => { for (let i = 0; i < seconds * 10; i++) { clock += 83; await step(detections()); } };
    const now = () => [app.practiceState, services.sound.alerts, document.getElementById('practice-readiness').textContent.split(' — ')[1]];
    app.rimLock.reset(false);
    await watch(() => [], 20);
    const neverSeen = now(); // The player may lock a rim that the model cannot see
    await watch(rim, 1);
    await watch(() => [], 9);
    const briefly = now();
    await watch(() => [], 20);
    const locked = now();
    await watch(rim, 1);
    const back = now();
    app.ui.clearManualRimRoi();
    await watch(rim, 1);
    app.togglePractice();
    await watch(() => [], 20);
    const automatic = now();
    await watch(rim, 1);
    services.detector.detect = async () => { throw new Error('device lost'); };
    await step([]);
    await new Promise(resolve => setTimeout(resolve, 0));
    return { neverSeen, briefly, locked, back, automatic, failed: now().slice(0, 2) };
  });
  const counting = 'กำลังนับลูกที่ลงห่วง';
  assert.deepEqual(result, {
    neverSeen: ['practice', 0, counting],
    briefly: ['practice', 0, counting],
    locked: ['practice', 1, 'ไม่เห็นห่วงในกรอบที่ล็อกไว้ ตรวจว่ากล้องยังหันไปที่ห่วง'],
    back: ['practice', 1, counting],
    automatic: ['practice', 2, 'ยังไม่เห็นห่วง หันกล้องให้เห็นห่วงทั้งวง หรือกดล็อกห่วงเพื่อกำหนดเอง'],
    failed: ['paused', 3],
  });
});

test('a backboard only stands in for a rim the model does not see', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    app.ui.clearManualRimRoi();
    const board = { class: 'Backboard', confidence: 0.92, bbox: { x: 240, y: 80, width: 200, height: 140 } };
    const rim = { class: 'Basketball Hoop', confidence: 0.6, bbox: { x: 300, y: 200, width: 80, height: 24 } };
    const see = async (...detections) => { clock += 60; await step(detections); return app.primaryRim?.class; };
    const both = await see(board, rim);
    app.togglePractice();
    for (let y = 60; y <= 330; y += 18) await see(board, rim, { class: 'basketball', confidence: 0.9, bbox: { x: 400, y, width: 40, height: 40 } });
    const missCounted = app.tracker.getScore();
    const rimMissedForAMoment = await see(board);
    clock += 6000;
    await see(board);
    return { both, missCounted, rimMissedForAMoment, boardAlone: await see(board) };
  });
  assert.deepEqual(result, { both: 'Basketball Hoop', missCounted: 0, rimMissedForAMoment: 'Basketball Hoop', boardAlone: 'Backboard' });
});

test('a device that checks the picture slowly shows a warning that clears once it is fast again', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const warned = () => document.getElementById('practice-readiness').textContent.includes('อาจนับตก');
    const run = async (gap, count = 20) => { for (let i = 0; i < count; i++) { clock += gap; await step([]); } return warned(); };
    return [await run(50), await run(5000, 1), await run(50), await run(300), await run(140), await run(50)];
  });
  assert.deepEqual(result, [false, false, false, true, true, false]);
});

test('cached made detection is consumed once, including after cooldown', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const made = [{ class: 'made basket', bbox: { x: 130, y: 100, width: 20, height: 20 } }];
    await step(made);
    await step(made);
    clock += 2100;
    await step(made);
    await step(made);
    const cachedScore = app.tracker.getScore();
    await step([]);
    await step(structuredClone(made));
    return { cachedScore, nextScore: app.tracker.getScore(), plays: services.sound.plays };
  });
  assert.deepEqual(result, { cachedScore: 1, nextScore: 2, plays: 2 });
});

test('fatal initialization errors settle loading and allow an explicit retry', async () => {
  const result = await page.evaluate(async () => {
    const { OnnxWorkerDetector } = await import('/src/onnx-worker-detector.js');
    const detector = new OnnxWorkerDetector();
    autoInit = false;
    const loading = detector.loadModel().then(() => 'loaded', () => 'rejected');
    const failedWorker = workerInstances.at(-1);
    failedWorker.onerror(new Error('Controlled worker crash'));
    const outcome = await Promise.race([loading, new Promise(resolve => setTimeout(() => resolve('pending'), 100))]);
    const loadingAfterError = detector.isLoading;
    autoInit = true;
    await detector.loadModel();
    const retryReady = detector.isReady();
    detector.dispose();
    return { outcome, loadingAfterError, retryReady, terminated: failedWorker.terminated === true };
  });
  assert.deepEqual(result, { outcome: 'rejected', loadingAfterError: false, retryReady: true, terminated: true });
});

test('silent initialization times out and disposal cancels pending initialization', async () => {
  const result = await page.evaluate(async () => {
    const { OnnxWorkerDetector } = await import('/src/onnx-worker-detector.js');
    autoInit = false;
    const detector = new OnnxWorkerDetector();
    detector.loadTimeoutMs = 20;
    const loading = detector.loadModel().then(() => 'loaded', () => 'rejected');
    const outcome = await Promise.race([loading, new Promise(resolve => setTimeout(() => resolve('pending'), 100))]);
    const retry = detector.loadModel().then(() => 'loaded', () => 'cancelled');
    detector.dispose();
    const cancelled = await Promise.race([retry, new Promise(resolve => setTimeout(() => resolve('pending'), 100))]);
    return { outcome, cancelled, loading: detector.isLoading, terminated: workerInstances.every(worker => worker.terminated) };
  });
  assert.deepEqual(result, { outcome: 'rejected', cancelled: 'cancelled', loading: false, terminated: true });
});

test('fatal inference errors and watchdogs replace workers and reject late results', async () => {
  const result = await page.evaluate(async () => {
    const { OnnxWorkerDetector } = await import('/src/onnx-worker-detector.js');
    const detector = new OnnxWorkerDetector();
    await detector.loadModel();
    const video = { readyState: 4, videoWidth: 640, videoHeight: 480 };
    detector.lastInferenceTime = -Infinity;
    await detector.detect(video);
    const failed = workerInstances.at(-1);
    const request = failed.messages.at(-1);
    failed.onerror(new Error('Controlled inference crash'));
    await new Promise(resolve => setTimeout(resolve, 0));
    const recovered = detector.isReady() && workerInstances.at(-1) !== failed;
    failed.emit({ type: 'INFER_RESULT', id: request.id, detections: [{ class: 'made basket' }] });
    const lateDetections = detector.lastDetections.length;
    detector.watchdogTimeoutMs = 20;
    detector.lastInferenceTime = -Infinity;
    const stalled = workerInstances.at(-1);
    await detector.detect(video);
    await new Promise(resolve => setTimeout(resolve, 50));
    const watchdogRecovered = detector.isReady() && workerInstances.at(-1) !== stalled;
    detector.dispose();
    return { recovered, lateDetections, watchdogRecovered, terminated: failed.terminated && stalled.terminated };
  });
  assert.deepEqual(result, { recovered: true, lateDetections: 0, watchdogRecovered: true, terminated: true });
});

test('repeated inference failures stop the model and surface the error; a success resets the count', async () => {
  const result = await page.evaluate(async () => {
    const { OnnxWorkerDetector } = await import('/src/onnx-worker-detector.js');
    const video = { readyState: 4, videoWidth: 640, videoHeight: 480 };
    const infer = async (detector, reply) => {
      detector.lastInferenceTime = -Infinity;
      await detector.detect(video);
      const worker = workerInstances.at(-1);
      worker.emit({ type: 'INFER_RESULT', id: worker.messages.at(-1).id, detections: [], ...reply });
    };
    const failing = new OnnxWorkerDetector();
    await failing.loadModel();
    await infer(failing, { error: 'Device lost' });
    await infer(failing, { error: 'Device lost' });
    await infer(failing, {});
    await infer(failing, { error: 'Device lost' });
    await infer(failing, { error: 'Device lost' });
    const survivesIsolatedErrors = failing.isReady();
    await infer(failing, { error: 'Device lost' });
    const surfaced = await failing.detect(video).then(() => null, error => error.message);

    const before = workerInstances.length;
    const stalling = new OnnxWorkerDetector();
    stalling.watchdogTimeoutMs = 10;
    await stalling.loadModel();
    let stalled = null;
    for (let i = 0; i < 20 && !stalled; i++) {
      stalling.lastInferenceTime = -Infinity;
      await stalling.detect(video).catch(error => { stalled = error.message; });
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const loads = workerInstances.length - before;
    await stalling.loadModel();
    const retryReady = stalling.isReady();
    stalling.dispose();
    return { survivesIsolatedErrors, surfaced, stalled, loads, retryReady };
  });
  assert.deepEqual(result, { survivesIsolatedErrors: true, surfaced: 'Device lost', stalled: 'Worker inference timed out', loads: 3, retryReady: true });
});

test('a failed frame does not stop the render loop', async () => {
  await setupPractice();
  const scheduled = await page.evaluate(() => {
    let frames = 0;
    window.requestAnimationFrame = () => ++frames;
    app.ui.drawDetections = () => { throw new Error('draw failed'); };
    try { app.mainLoop(); } catch {}
    return frames;
  });
  assert.equal(scheduled, 1);
});

test('a Roboflow model that keeps failing pauses practice and shows the error; a success resets the count', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const { ObjectDetector } = await import('/src/detector.js');
    const detector = app.detector = new ObjectDetector();
    await detector._loadRoboflowEngine();
    detector.isLoaded = true;
    detector.roboflowWorkerId = 'controlled-worker';
    let broken = true;
    detector.roboflowEngine.infer = async () => { if (broken) throw new Error('Worker lost'); return []; };
    const frames = async count => {
      for (let i = 0; i < count; i++) {
        detector.lastInferenceTime = -Infinity;
        app.mainLoop();
        for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      }
    };
    await frames(4);
    broken = false;
    await frames(1);
    broken = true;
    await frames(4);
    const survivesIsolatedErrors = app.modelReady && app.practiceState === 'practice';
    await frames(1);
    return { survivesIsolatedErrors, modelReady: app.modelReady, state: app.practiceState, detail: app.modelError?.params.detail };
  });
  assert.deepEqual(result, { survivesIsolatedErrors: true, modelReady: false, state: 'paused', detail: 'Worker lost' });
});

test('a camera that opens without sending a picture reports an error and releases the stream', async () => {
  const result = await page.evaluate(async () => {
    const { CameraManager } = await import('/src/camera.js');
    const stream = document.createElement('canvas').captureStream();
    navigator.mediaDevices.getUserMedia = async () => stream;
    const setTimer = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => setTimer(fn, ms >= 5000 ? 20 : ms, ...args);
    const outcomes = [];
    for (const readyState of [0, 4]) { // No metadata, then metadata but playback never starts
      const video = document.createElement('video');
      Object.defineProperties(video, { readyState: { value: readyState }, srcObject: { writable: true, value: null } });
      video.play = () => new Promise(() => {});
      const camera = new CameraManager(video);
      let type = null;
      camera.onError(error => { type = error.type; });
      const opened = await Promise.race([camera.start(), new Promise(resolve => setTimer(resolve, 300, 'still waiting'))]);
      outcomes.push({ opened, type, released: camera.currentStream === null });
    }
    return { outcomes, trackState: stream.getVideoTracks()[0].readyState };
  });
  const timedOut = { opened: null, type: 'TIMEOUT', released: true };
  assert.deepEqual(result, { outcomes: [timedOut, timedOut], trackState: 'ended' });
});

test('the camera picker follows the camera the browser actually opened', async () => {
  const result = await page.evaluate(async () => {
    const { CameraManager } = await import('/src/camera.js');
    const stream = document.createElement('canvas').captureStream();
    stream.getVideoTracks()[0].getSettings = () => ({ deviceId: 'rear' });
    navigator.mediaDevices.getUserMedia = async () => stream;
    const video = document.createElement('video');
    Object.defineProperty(video, 'readyState', { value: 4 });
    video.play = async () => {};
    const camera = new CameraManager(video);
    await camera.start();
    const opened = camera.currentDeviceId;
    stream.getVideoTracks()[0].getSettings = () => ({});
    await camera.start('requested');
    return { opened, fallback: camera.currentDeviceId };
  });
  assert.deepEqual(result, { opened: 'rear', fallback: 'requested' });
});

test('an uploaded sound can be picked again after a built-in one and replaces the previous upload', async () => {
  const result = await page.evaluate(async () => {
    const { HoopCounterApp } = await import('/src/main.js');
    const app = new HoopCounterApp({ camera: { onError() {} }, detector: {} });
    await app.init();
    let plays = 0;
    app.sound.playScoreSound = () => { plays++; };
    const until = async ready => { for (let i = 0; i < 100 && !ready(); i++) await new Promise(resolve => setTimeout(resolve, 20)); };
    const pick = async value => {
      const radio = document.querySelector(`input[name="sound-choice"][value="${value}"]`);
      const previous = app.sound.activeSoundId;
      radio.checked = true;
      radio.dispatchEvent(new Event('change'));
      await new Promise(resolve => setTimeout(resolve, 50));
      return app.sound.activeSoundId === previous ? 'unchanged' : app.sound.sounds.get(app.sound.activeSoundId)?.name;
    };
    const upload = async name => {
      const wav = new DataView(new ArrayBuffer(844));
      const text = (offset, value) => [...value].forEach((char, i) => wav.setUint8(offset + i, char.charCodeAt(0)));
      text(0, 'RIFF'); wav.setUint32(4, 836, true); text(8, 'WAVEfmt '); wav.setUint32(16, 16, true);
      wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, 8000, true); wav.setUint32(28, 16000, true);
      wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); text(36, 'data'); wav.setUint32(40, 800, true);
      const files = new DataTransfer();
      files.items.add(new File([wav.buffer], `${name}.wav`, { type: 'audio/wav' }));
      app.ui.customSoundFile.files = files.files;
      app.ui.customSoundFile.dispatchEvent(new Event('change'));
      await until(() => app.sound.sounds.get(app.sound.activeSoundId)?.name === name);
    };
    await app._initSound();
    const beforeUpload = await pick('custom');
    const playsBeforeUpload = plays;
    await upload('first');
    await upload('second');
    await pick('swish');
    const pickedAgain = await pick('custom');
    return { beforeUpload, playsBeforeUpload, pickedAgain, customCount: app.sound.getAvailableSounds().filter(sound => sound.isCustom).length };
  });
  assert.deepEqual(result, { beforeUpload: 'unchanged', playsBeforeUpload: 0, pickedAgain: 'second', customCount: 1 });
});

test('zero workers cannot report successful model initialization', async () => {
  const result = await page.evaluate(async () => {
    const { OnnxWorkerDetector } = await import('/src/onnx-worker-detector.js');
    window.Worker = class { constructor() { throw Error('Workers unavailable'); } };
    const detector = new OnnxWorkerDetector();
    const outcome = await detector.loadModel().then(() => 'loaded', () => 'rejected');
    detector.dispose();
    return outcome;
  });
  assert.equal(result, 'rejected');
});

test('failed automatic recovery pauses practice and exposes the model retry message', async () => {
  await setupPractice();
  const result = await page.evaluate(async () => {
    const { ObjectDetector } = await import('/src/detector.js');
    app.detector = new ObjectDetector();
    await app.loadActiveModel({ modelType: 'local-onnx-swish' });
    app.togglePractice();
    app.tracker.score = app.ui.currentScore = 3;
    await step([]);
    autoInit = false;
    workerInstances.at(-1).onerror(new Error('Controlled inference crash'));
    const recovery = workerInstances.at(-1);
    recovery.emit({ type: 'INIT_ERROR', id: recovery.messages.at(-1).id, error: 'Controlled recovery failure' });
    await new Promise(resolve => setTimeout(resolve, 0));
    await step([]);
    await new Promise(resolve => setTimeout(resolve, 0));
    const result = {
      modelReady: app.modelReady, state: app.practiceState, disabled: app.ui.practiceButton.disabled,
      errorKey: app.modelError?.key || null, errorDetail: app.modelError?.params?.detail || null,
      visibleError: app.ui.statusText.textContent.includes('Controlled recovery failure'),
    };
    autoInit = true;
    await app.loadActiveModel({ modelType: 'local-onnx-swish' });
    result.retryReady = app.modelReady && !app.ui.practiceButton.disabled;
    result.retryPaused = app.practiceState === 'paused';
    result.retainedScore = app.tracker.getScore() === 3 && app.ui.currentScore === 3;
    app.detector.onnxDetector.dispose();
    return result;
  });
  assert.deepEqual(result, { modelReady: false, state: 'paused', disabled: true, errorKey: 'modelError', errorDetail: 'Controlled recovery failure', visibleError: true, retryReady: true, retryPaused: true, retainedScore: true });
});

test('Roboflow workers are stopped when switching to ONNX; inference rate updates both paths', async () => {
  const result = await page.evaluate(async () => {
    const { ObjectDetector } = await import('/src/detector.js');
    const detector = new ObjectDetector();
    await detector._loadRoboflowEngine();
    const stopped = [];
    detector.roboflowEngine.startWorkerByModelId = async () => 'custom-worker';
    detector.roboflowEngine.stopWorker = async id => { stopped.push(id); };
    await detector.loadModel({ provider: 'roboflow', modelId: 'test/1', apiKey: 'controlled-key' });
    await detector.loadModel({ provider: 'onnx' });
    const retainedWorker = detector.roboflowWorkerId;
    let rateError = null;
    try { detector.setInferenceRate(15); } catch (error) { rateError = error.message; }
    for (const invalid of [0, -1, NaN, Infinity]) detector.setInferenceRate(invalid);
    const rate = detector.inferenceRate;
    const workerRate = detector.onnxDetector.inferenceRate;
    detector.onnxDetector.dispose();
    return { stopped, retainedWorker, rateError, rate, workerRate };
  });
  assert.deepEqual(result, { stopped: ['custom-worker'], retainedWorker: null, rateError: null, rate: 15, workerRate: 15 });
});
