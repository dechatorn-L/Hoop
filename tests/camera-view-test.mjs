import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.HOOP_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, ...(process.env.HOOP_BROWSER_CHANNEL ? { channel: process.env.HOOP_BROWSER_CHANNEL } : {}) });
try {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 850 } });
  page.setDefaultTimeout(5000);
  await page.route('**/', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/<script\b[^>]*src="\/src\/main\.js[^"]*"[^>]*><\/script>/g, '') });
  });
  await page.goto(process.env.HOOP_TEST_URL || 'https://localhost:5173/');
  await page.evaluate(async () => {
    const { UIController } = await import('/src/ui.js');
    window.ui = new UIController();
    const source = window.cameraTestSource = document.createElement('canvas');
    window.paintCameraTestFrame = (width, height) => {
      source.width = width; source.height = height;
      const ctx = source.getContext('2d');
      ctx.fillStyle = '#245B76'; ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = '#F8F7F3'; ctx.lineWidth = 12; ctx.strokeRect(6, 6, width - 12, height - 12);
      ctx.fillStyle = '#F8F7F3'; ctx.font = '40px sans-serif'; ctx.fillText('TEST FRAME', 32, 80);
    };
    paintCameraTestFrame(720, 1280);
    const video = document.querySelector('video');
    video.srcObject = source.captureStream(10);
    await video.play();
    ui.initCanvas(video);
    ui.updatePracticeControls({ state: 'setup', cameraReady: true, modelReady: true, rimReady: true, canPractice: true });
    await document.fonts.ready;
    // Players record this screen, so the picture belongs to the shooter: the score floats on it and every button stays beside it
    window.expandedProblems = () => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const camera = box('video'), overlay = box('#detection-overlay'), canvas = document.querySelector('#detection-overlay'), score = box('#score-value');
      const scale = Math.min(camera.width / canvas.width, camera.height / canvas.height), width = canvas.width * scale, height = canvas.height * scale;
      const picture = new DOMRect(camera.x + (camera.width - width) / 2, camera.y + (camera.height - height) / 2, width, height);
      const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      const buttons = ['#btn-practice', '#btn-undo-score', '#btn-fullscreen-toggle'].map(id => [id, box(id)]);
      const problems = [];
      if (['x', 'y', 'width', 'height'].some(side => camera[side] !== overlay[side])) problems.push('video and boxes differ');
      if (getComputedStyle(document.querySelector('video')).objectFit !== 'contain' || getComputedStyle(document.querySelector('video')).filter !== 'none') problems.push('picture is cropped or filtered');
      if (width < innerWidth - 204 && height < innerHeight - 204) problems.push(`picture is only ${width}x${height}`);
      for (const [id, rect] of [...buttons, ['score', score]]) if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth + .5 || rect.bottom > innerHeight + .5) problems.push(`${id} is outside the screen`);
      for (const [id, rect] of buttons) {
        if (meet(rect, picture)) problems.push(`${id} covers the picture`);
        if (rect.width < 44 || rect.height < 44) problems.push(`${id} is too small`);
        if (buttons.some(([other, area]) => other !== id && meet(rect, area))) problems.push(`${id} overlaps a button`);
      }
      for (const node of [document.querySelector('#score-display'), document.querySelector('#score-value')]) if (node.getClientRects().length && getComputedStyle(node).backgroundColor !== 'rgba(0, 0, 0, 0)') problems.push('score has a background');
      if (document.documentElement.scrollWidth > innerWidth) problems.push('page scrolls sideways');
      return problems;
    };
  });
  const imageWidth = await page.locator('#camera-container').evaluate(node => {
    const rect = node.getBoundingClientRect();
    return Math.min(rect.width, rect.height * 720 / 1280);
  });
  assert.ok(imageWidth > 280, 'Portrait source must use most of the available width, instead of a 101px sliver');
  assert.equal(await page.locator('#main-viewport #btn-fullscreen-toggle').count(), 1, 'Expand Camera must be available on the camera, outside Settings');
  await page.locator('#btn-fullscreen-toggle').click();
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.evaluate(() => expandedProblems()), [], 'Expanded camera gives the picture the screen, with a floating score and every button beside it');
  assert.equal(await page.locator('#btn-fullscreen-toggle svg').isVisible(), true, 'Restore camera must use an icon');
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-label'), 'ย่อกล้อง', 'Icon-only Restore must retain a translated accessible name');
  await page.locator('#btn-fullscreen-toggle').click();
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'false');
  console.log('PASS: expanded picture with a floating score, buttons beside it and an accessible Restore icon');

  await page.locator('#btn-fullscreen-toggle').click();
  assert.equal(await page.evaluate(() => document.fullscreenElement === document.documentElement), true, 'Use native fullscreen where available');
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => document.querySelector('#btn-fullscreen-toggle').getAttribute('aria-pressed') === 'false');
  console.log('PASS: leaving native fullscreen restores the camera layout');

  // Exercise the browser capability boundary, keeping the real camera/UI code.
  await page.evaluate(() => {
    document.documentElement.requestFullscreen = () => Promise.reject(new Error('Fullscreen denied'));
    ui.currentScore = 11; ui.incrementScore();
    ui.updatePracticeControls({ state: 'setup', cameraReady: true, modelReady: true, rimReady: true, canPractice: true, canUndoScore: true });
  });
  for (const viewport of [{ width: 393, height: 850 }, { width: 873, height: 393 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    const source = viewport.width > viewport.height ? { width: 1280, height: 720 } : { width: 720, height: 1280 };
    await page.evaluate(({ width, height }) => {
      paintCameraTestFrame(width, height);
      document.querySelector('video').srcObject.getVideoTracks()[0].requestFrame();
    }, source);
    await page.waitForFunction(({ width, height }) => {
      const overlay = document.querySelector('#detection-overlay');
      return overlay.width === width && overlay.height === height;
    }, source);
    await page.locator('#btn-fullscreen-toggle').click();
    assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#score-value').textContent(), '12');
    assert.deepEqual(await page.evaluate(() => expandedProblems()), [], `Expanded view keeps the whole picture clear at ${viewport.width}x${viewport.height}`);
    if (process.env.HOOP_CAMERA_SCREENSHOTS) await page.screenshot({ path: `${process.env.HOOP_CAMERA_SCREENSHOTS}/expanded-${viewport.width}.png` });
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'false');
  }
  await page.evaluate(() => { document.documentElement.requestFullscreen = undefined; document.documentElement.webkitRequestFullscreen = undefined; });
  for (const viewport of [{ width: 393, height: 850 }, { width: 873, height: 393 }]) {
    await page.setViewportSize(viewport);
    await page.evaluate(({ width, height }) => { paintCameraTestFrame(width, height); document.querySelector('video').srcObject.getVideoTracks()[0].requestFrame(); }, viewport.width > viewport.height ? { width: 1280, height: 720 } : { width: 720, height: 1280 });
    await page.waitForFunction(() => { const overlay = document.querySelector('#detection-overlay'); return (overlay.width > overlay.height) === (innerWidth > innerHeight); });
    await page.locator('#btn-fullscreen-toggle').click();
    const look = state => page.evaluate(({ rimAt, ...state }) => {
      const canvas = document.querySelector('#detection-overlay');
      const rimBox = rimAt && { x: canvas.width * rimAt[0], y: canvas.height * rimAt[1], width: 110, height: 44 };
      ui.updatePracticeControls({ state: 'practice', cameraReady: true, modelReady: true, rimReady: true, canPractice: true, canUndoScore: true, rimBox, ...state });
      const score = document.querySelector('#score-value').getBoundingClientRect(), line = document.querySelector('#practice-readiness'), box = line.getBoundingClientRect();
      return { side: score.left + score.width / 2 < canvas.getBoundingClientRect().width / 2 ? 'left' : 'right', says: line.textContent, shown: box.width > 1,
        clear: box.width <= 1 || box.bottom <= score.top || box.top >= score.bottom || box.right <= score.left || box.left >= score.right, problems: expandedProblems() };
    }, state);
    const counting = await look({ rimAt: [.42, .3] });
    assert.deepEqual([counting.side, counting.shown], ['left', false], 'While counting, only the score floats on the picture');
    assert.match(counting.says, /กำลังนับลูกที่ลงห่วง/, 'Screen readers still hear the state');
    for (const problem of [{ rimLost: true }, { isSlow: true }, { rimMoved: true, state: 'paused' }, { modelReady: false, modelError: 'x' }]) {
      const seen = await look(problem);
      assert.deepEqual([seen.shown, seen.clear, seen.problems], [true, true, []], `A problem shows its message beside the score: ${JSON.stringify(problem)}`);
    }
    assert.equal(await page.locator('#btn-retry-model').isVisible(), true, 'A failed model can be retried without leaving the expanded camera');
    assert.equal((await look({ state: 'paused', rimAt: [.42, .3] })).shown, false, 'Resume says enough by itself');
    assert.equal((await look({ rimAt: [.05, .05] })).side, 'right', 'The score leaves a rim framed under it');
    assert.equal((await look({ rimAt: [.42, .05] })).side, 'right', 'A rim box near the middle does not move the score back and forth');
    assert.equal((await look({ rimAt: [.85, .05] })).side, 'left', 'The score returns when the rim is framed under the other corner');
    await page.locator('#btn-fullscreen-toggle').click();
    assert.equal(await page.locator('#practice-readiness').isVisible(), true, 'The normal page keeps its readiness line');
  }
  await page.evaluate(() => {
    ui.updatePracticeControls({ state: 'setup', cameraReady: true, modelReady: true, rimReady: true, canPractice: true, canUndoScore: true });
    document.querySelector('#secondary-controls').open = true; // Practice folds them away
  });
  console.log('PASS: messages appear only for problems, and the score keeps off the rim');
  await page.locator('#btn-fullscreen-toggle').click();
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'true', 'Unsupported native fullscreen must still expand in-page');
  await page.locator('#btn-fullscreen-toggle').click();
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'false');
  await page.locator('#btn-settings-toggle').click();
  await page.selectOption('#language-select', 'en');
  await page.locator('#btn-close-settings').click();
  await page.locator('#btn-fullscreen-toggle').click();
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-label'), 'Restore camera');
  assert.equal(await page.locator('#btn-fullscreen-toggle svg').isVisible(), true, 'Language changes must preserve the Restore icon');
  assert.equal(await page.locator('#btn-fullscreen-toggle .camera-expand-label').isVisible(), false);
  await page.locator('#btn-fullscreen-toggle').click();
  await page.locator('#btn-settings-toggle').click();
  await page.selectOption('#language-select', 'th');
  await page.locator('#btn-close-settings').click();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
    ui.currentScore = 999998; ui.incrementScore();
    ui.updatePracticeControls({ state: 'practice', cameraReady: true, modelReady: true, rimReady: true, canPractice: true, canUndoScore: true }); // Its button has the longest label
  });
  for (const viewport of [{ width: 320, height: 568 }, { width: 873, height: 393 }, { width: 667, height: 331 }]) {
    await page.setViewportSize(viewport);
    await page.locator('#btn-fullscreen-toggle').click();
    assert.deepEqual(await page.evaluate(() => expandedProblems()), [], 'Nothing overlaps or leaves the screen at 200% text size with a six-digit score');
    await page.locator('#btn-undo-score').focus();
    assert.equal(await page.locator('#btn-undo-score').evaluate(node => {
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.outlineColor === style.color && rect.width >= 44 && rect.height >= 44;
    }), true, 'Expanded Undo must retain a contrasting keyboard focus ring and 44px target');
    await page.locator('#btn-fullscreen-toggle').click();
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = ''; ui.currentScore = 11; ui.incrementScore();
    ui.updatePracticeControls({ state: 'setup', cameraReady: true, modelReady: true, rimReady: true, canPractice: true, canUndoScore: true });
    document.querySelector('#secondary-controls').open = true;
  });
  await page.setViewportSize({ width: 873, height: 393 });
  await page.evaluate(() => ui.startDrawingRim());
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'true', 'Framing expands the camera by itself');
  assert.ok(await page.locator('#camera-container').evaluate(node => node.getBoundingClientRect().height) >= 192, 'Expanded landscape rim framing must retain a useful camera surface');
  assert.equal(await page.evaluate(() => {
    const image = document.querySelector('#camera-container').getBoundingClientRect();
    const restore = document.querySelector('#btn-fullscreen-toggle').getBoundingClientRect();
    return ['#score-display', '#btn-practice', '#practice-readiness'].every(id => !document.querySelector(id).offsetParent) && restore.bottom <= image.top;
  }), true, 'Framing hides the paused controls and keeps Restore outside the image so all corners remain selectable');
  if (process.env.HOOP_CAMERA_SCREENSHOTS) await page.screenshot({ path: `${process.env.HOOP_CAMERA_SCREENSHOTS}/framing-landscape.png` });
  await page.locator('#btn-cancel-draw-rim').click();
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'false', 'The camera returns to its size after framing');
  assert.equal(await page.locator('#btn-pin-rim').evaluate(node => node === document.activeElement), true, 'Cancelling restores focus to the control that opened framing');
  for (const viewport of [{ width: 375, height: 553 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(viewport);
    await page.locator('#btn-pin-rim').scrollIntoViewIfNeeded();
    await page.evaluate(() => ui.startDrawingRim());
    assert.equal(await page.evaluate(() => {
      const image = document.querySelector('#camera-container').getBoundingClientRect(), confirm = document.querySelector('#btn-confirm-draw-rim').getBoundingClientRect();
      const banner = document.querySelector('#rim-draw-banner').getBoundingClientRect();
      return image.top >= 0 && image.height >= 192 && confirm.top >= image.bottom && confirm.bottom <= Math.min(banner.bottom, innerHeight);
    }), true, 'A small phone shows the whole picture and Confirm together, without scrolling');
    await page.evaluate(() => ui.stopDrawingRim());
    assert.equal(await page.evaluate(() => document.querySelector('#camera-container').getBoundingClientRect().top >= 0 && document.querySelector('#practice-readiness').getBoundingClientRect().bottom <= innerHeight), true, 'After framing, the camera, Start and its readiness line fit the screen');
  }
  await page.setViewportSize({ width: 873, height: 393 });
  await page.locator('#btn-fullscreen-toggle').click();
  await page.evaluate(() => ui.startDrawingRim());
  await page.locator('#btn-cancel-draw-rim').click();
  assert.equal(await page.locator('#btn-fullscreen-toggle').getAttribute('aria-pressed'), 'true', 'A camera the player expanded stays expanded');
  assert.equal(await page.locator('#btn-fullscreen-toggle').evaluate(node => node === document.activeElement), true, 'Cancelling expanded framing restores focus to a visible control');
  await page.locator('#btn-fullscreen-toggle').click();
  for (const theme of ['night-rally', 'blue-line', 'clay-court']) {
    await page.locator('#btn-settings-toggle').click();
    await page.selectOption('#theme-select', theme);
    await page.locator('#btn-close-settings').click();
    for (const viewport of [{ width: 375, height: 800 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport);
      await page.locator('#btn-fullscreen-toggle').click();
      assert.deepEqual(await page.evaluate(() => expandedProblems()), [], `${theme} keeps the same expanded picture, aligned boxes and controls`);
      await page.locator('#btn-fullscreen-toggle').click();
    }
  }
  await page.locator('#btn-settings-toggle').click();
  await page.selectOption('#theme-select', 'court-journal');
  await page.locator('#btn-close-settings').click();
  console.log('PASS: every selected theme preserves the expanded camera across orientations');

  if (process.env.HOOP_CAMERA_SCREENSHOTS) {
    for (const viewport of [{ width: 393, height: 850 }, { width: 873, height: 393 }]) {
      await page.setViewportSize(viewport);
      await page.evaluate(({ width, height }) => {
        paintCameraTestFrame(width, height);
        document.querySelector('video').srcObject.getVideoTracks()[0].requestFrame();
      }, viewport.width > viewport.height ? { width: 1280, height: 720 } : { width: 720, height: 1280 });
      await page.waitForFunction(({ width, height }) => {
        const video = document.querySelector('video');
        return video.videoWidth === width && video.videoHeight === height;
      }, viewport.width > viewport.height ? { width: 1280, height: 720 } : { width: 720, height: 1280 });
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: `${process.env.HOOP_CAMERA_SCREENSHOTS}/normal-${viewport.width}.png`, fullPage: true });
    }
  }
  console.log('PASS: portrait/landscape frame alignment, rejected/unsupported fullscreen fallback, Escape and score retention');
} finally { await browser.close(); }
