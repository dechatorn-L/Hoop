/**
 * @fileoverview Main Application Controller & Mediator
 * Coordinates Camera, Object Detector, Shot Tracker, Sound Manager, and UI Controller.
 * Adheres to ARCHITECTURE.md Section 2.1, 1.2, and 4.
 */

import { DEFAULT_CONFIG, MODEL_PRESETS } from './config.js';
import { CameraManager } from './camera.js';
import { ObjectDetector } from './detector.js';
import { ShotTracker } from './shot-tracker.js';
import { SoundManager } from './sound-manager.js';
import { isBackboard, isBall, isMade, isRim } from './detections.js';
import { RimLock } from './rim-lock.js';
import { UIController } from './ui.js';
import { t, userError } from './i18n.js';

// Keep showing a rim the detector misses for a moment, so Start does not flicker
const RIM_HOLD_MS = 5000;
const RIM_FRESH_MS = 1500;
// shortcut: chosen without real footage, adjust if the alert sounds while the rim is still in the picture
const RIM_LOST_MS = 10000;
// Simulated shots: 23 of 24 makes counted at 7 checks per second or more, 5 of 12 at 3
const SLOW_CHECK_MS = 1000 / 6;

export class HoopCounterApp {
  constructor(services = {}) {
    // 1. Config initialization
    this.config = { ...DEFAULT_CONFIG };

    // 2. UI Controller
    this.ui = new UIController();
    Object.assign(this.config, this.ui.loadPreferences());
    this.videoElement = document.getElementById('camera-feed');

    // 3. Modules (Mediator Pattern — coordinated via this class)
    this.camera = services.camera || new CameraManager(this.videoElement, this.config);
    this.detector = services.detector || new ObjectDetector(this.config);
    this.tracker = new ShotTracker(this.config);
    this.sound = services.sound || new SoundManager(this.config);

    this.detector.onModelProgress = bytes => this._showModelProgress(bytes);

    this.isRunning = false;
    this.isInferring = false;
    this.latestDetections = [];
    this.lastProcessedDetections = null;
    this.primaryRim = null;
    this.rimSeenAt = 0;
    this.rimFromCloseLook = false;
    this.rimUnseenSince = null;
    this.rimLost = false;
    this.rimLock = new RimLock();
    this.lockedFrame = this.ui.manualRimRoi;
    this.wholePicture = []; // Everything but the rim, from the last check that covered the whole picture
    this.checkCount = 0;
    this.checkGaps = [];
    this.isSlow = false;
    this.scoringMode = this.config.scoringMode;
    this.practiceState = 'setup';
    this.cameraReady = false;
    this.modelReady = false;
    this.cameraLoading = false;
    this.modelLoading = false;
    this.detectionEpoch = 0;
  }

  /**
   * Filter and normalize raw detections into single primary rim & tracking list
   * @private
   */
  _processDetections(rawDetections) {
    // Throttled detectors return the same array until a new inference completes.
    if (rawDetections === this.lastProcessedDetections) return;
    this.lastProcessedDetections = rawDetections;
    const timestamp = performance.now();
    this._measureSpeed(timestamp);
    this.checkCount++;
    const manualRim = this.ui.getManualRimRoi();
    const detections = rawDetections || [];
    const closeLook = !!detections.isCloseLook;
    let rims = detections.filter(isRim).sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
    // A backboard only stands in for a rim the model does not see
    if ([this.primaryRim, ...rims].some(d => d && !isBackboard(d))) rims = rims.filter(d => !isBackboard(d));
    let filtered = detections.filter(d => !isRim(d)).map(d => ({ ...d, _timestamp: timestamp }));
    // Setup alternates close looks with the whole picture; keep showing what the whole picture had
    if (this.practiceState !== 'practice') {
      if (closeLook) filtered = [...this.wholePicture];
      else this.wholePicture = [...filtered];
    }

    let rim = manualRim;
    if (manualRim) {
      const wasMoved = this.rimLock.moved;
      // A custom Roboflow model may draw its rim box differently, for example around the backboard
      if (this.detector.currentProvider === 'onnx') this.rimLock.update(manualRim.bbox, rims.map(d => d.bbox), timestamp);
      if (this.rimLock.moved && !wasMoved && this.practiceState === 'practice') return this._interruptPractice();
    } else if (rims.length) {
      // A close look is surer than the whole picture, so only a more certain rim replaces what it found
      const replaces = closeLook || !this.rimFromCloseLook || !this.primaryRim || timestamp - this.rimSeenAt > RIM_FRESH_MS
        || rims[0].confidence >= this.primaryRim.confidence;
      if (replaces) {
        rim = rims[0];
        this.rimFromCloseLook = closeLook;
        filtered.push({ ...rim, _timestamp: timestamp });
      }
    }

    if (rim) {
      this.primaryRim = rim;
      this.rimSeenAt = timestamp;
    } else if (this.primaryRim && timestamp - this.rimSeenAt < RIM_HOLD_MS) {
      filtered.push({ ...this.primaryRim, _timestamp: timestamp });
    } else {
      this.primaryRim = null;
    }
    // A custom Roboflow model is never compared with a locked frame, so it cannot lose sight of it
    this._watchRim(manualRim ? this.detector.currentProvider === 'onnx' && this.rimLock.lostSight(timestamp) : !rims.length, timestamp);
    this.latestDetections = filtered;
    this._updatePracticeControls();

    // Only observed detections can score; canvas extrapolation is presentation.
    const ball = filtered.find(isBall);
    const madeBasket = filtered.find(isMade);
    const scored = this.practiceState === 'practice' && this.cameraReady && this.modelReady
      && this.tracker.update(rim, ball, madeBasket);
    if (scored) {
      console.log('🎯 SCORE EVENT TRIGGERED!');
      this.sound.playScoreSound();
      this.ui.incrementScore();
      this._saveScore();
      this._updatePracticeControls();
    }
  }

  /** Nobody watches the screen during practice, so say it once when the rim stays out of sight. */
  _watchRim(unseen, timestamp) {
    if (!unseen || this.practiceState !== 'practice') {
      this.rimUnseenSince = null;
      this.rimLost = false;
      return;
    }
    this.rimUnseenSince ??= timestamp;
    if (this.rimLost || timestamp - this.rimUnseenSince < RIM_LOST_MS) return;
    this.rimLost = true;
    this.sound.playAlert();
  }

  /** Checks further apart than this lose baskets, so tell the player. Typical gaps ignore a single pause. */
  _measureSpeed(timestamp) {
    if (this.lastCheckAt) this.checkGaps.push(timestamp - this.lastCheckAt);
    this.lastCheckAt = timestamp;
    if (this.checkGaps.length < 10) return;
    const typical = [...this.checkGaps].sort((a, b) => a - b)[5];
    this.checkGaps = [];
    // Leaving the warning takes a clear improvement, so it does not blink
    this.isSlow = typical > SLOW_CHECK_MS * (this.isSlow ? 0.8 : 1);
  }

  /**
   * Choose where the next check looks: closely around the rim, at the whole picture (null), or closely
   * at one part of it, because a rim across the court is too small to find in the whole picture.
   */
  _nextLook() {
    const manualRim = this.ui.getManualRimRoi()?.bbox;
    const now = performance.now();
    const practising = this.practiceState === 'practice';
    const rim = manualRim || (practising ? this.tracker.getFreshRim() : this.primaryRim?.bbox);
    const missing = manualRim ? this.rimLock.isMissing(now) : !rim || now - this.rimSeenAt > RIM_FRESH_MS;
    let turn = this.checkCount;
    if (rim) {
      if (practising && !missing) return rim;
      // Setup shares its checks equally. Practice spends one in four on finding a missing rim.
      const share = practising ? 4 : 2;
      if (turn % share) return rim;
      turn /= share;
    }
    return missing && turn % 2 ? this._partOfPicture((turn - 1) / 2 % 3) : null;
  }

  /** One of three overlapping squares along the picture, given as the rim frame that would show it. */
  _partOfPicture(index) {
    const { videoWidth, videoHeight } = this.videoElement;
    const side = Math.min(videoWidth, videoHeight);
    // The detector shows four rim widths around a rim
    return {
      x: (videoWidth - side) * index / 2 + side * 0.375, y: (videoHeight - side) * index / 2 + side * 0.45,
      width: side * 0.25, height: side * 0.1,
    };
  }

  /**
   * Main Application Frame Loop (requestAnimationFrame)
   * Adheres to ARCHITECTURE.md Section 2.1 — True Decoupled 60 FPS Render Loop
   */
  mainLoop() {
    if (!this.isRunning) return;
    // Scheduled first so an error in one frame cannot end the loop
    requestAnimationFrame(() => this.mainLoop());

    if (this.videoElement && this.videoElement.readyState >= 2) {
      // 1. Asynchronous Non-Blocking Inference Trigger (Runs in background without pausing UI)
      if (!this.isInferring && this.cameraReady && this.modelReady && !this.ui.isDrawingRim) {
        this.isInferring = true;
        const epoch = this.detectionEpoch;
        const focusRim = this.tracker.mode === 'two-gate' ? this._nextLook() : null;
        const cropRoi = focusRim || (this.ui.isHoopRoiEnabled() ? this.ui.getManualRimRoi()?.bbox : null);
        this.detector
          .detect(this.videoElement, cropRoi, !!focusRim)
          .then((rawDetections) => {
            if (epoch === this.detectionEpoch) this._processDetections(rawDetections);
            this.isInferring = false;
          })
          .catch((err) => {
            console.warn('[MainLoop] Inference warning:', err);
            this.isInferring = false;
            if (epoch !== this.detectionEpoch) return;
            this.modelReady = false;
            this.modelError = err.userMessage || { key: 'modelError', params: { detail: err.message } };
            this._interruptPractice();
            this.ui.showError(this.modelError);
          });
      }

      // 2. Unblocked 60 FPS Render & HUD Update Loop (Never pauses, 60 FPS Interpolator runs continuously)
      this.ui.drawDetections(this.latestDetections);
    }
  }

  /**
   * Application Initialization Sequence
   */
  async init() {
    console.log('🏀 Initializing Hoop Shot Counter App...');

    this.camera.onError(({ type, message, originalError }) => {
      if (this.ui.isDrawingRim) this.ui.stopDrawingRim();
      this.cameraReady = false;
      const keys = { UNSUPPORTED: 'cameraUnsupported', PERMISSION_DENIED: 'cameraPermission', DEVICE_NOT_FOUND: 'cameraNotFound', CAMERA_IN_USE: 'cameraInUse', TIMEOUT: 'cameraTimeout', OVERCONSTRAINED: 'cameraConstraints', SECURITY_ERROR: 'cameraSecurity' };
      this.cameraError = { key: keys[type] || 'cameraFailed', params: { detail: originalError?.message || message } };
      this.pausePractice();
    });

    // Wire UI Events (Mediator Pattern)
    this._wireEvents();

    // A phone browser may reload the page mid-session; the count survives until the tab closes
    try {
      const saved = Number(sessionStorage.getItem('hoop_score'));
      if (Number.isInteger(saved) && saved > 0) {
        this.tracker.score = saved;
        this.ui.setScore(saved);
      }
    } catch { /* Counting works without browser storage. */ }

    document.addEventListener('visibilitychange', () => {
      this._syncWakeLock();
      if (this.cameraReady && document.visibilityState === 'visible' && this.videoElement.paused) this.videoElement.play().catch(() => {});
    });

    this._updatePracticeControls();
    this.isRunning = true;
    requestAnimationFrame(() => this.mainLoop());
  }

  _saveScore() {
    try { sessionStorage.setItem('hoop_score', String(this.tracker.getScore())); } catch { /* Keep the in-memory score. */ }
  }

  /** Nobody touches the device during practice, so the screen must not sleep while the camera is on. */
  _syncWakeLock() {
    const wanted = this.cameraReady && document.visibilityState === 'visible';
    if (wanted === !!this.wakeLockWanted) return;
    this.wakeLockWanted = wanted;
    this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    if (!wanted) return;
    navigator.wakeLock?.request('screen').then(
      lock => { if (this.wakeLockWanted) this.wakeLock = lock; else lock.release(); },
      err => console.warn('[WakeLock] The screen may sleep:', err),
    );
  }

  _updatePracticeControls() {
    this._syncWakeLock();
    const rim = this.ui.getManualRimRoi() || this.primaryRim;
    const box = rim?.bbox || rim;
    const rimMoved = !!rim?.isManual && this.rimLock.moved;
    const rimReady = !this.ui.isDrawingRim && !rimMoved && !!box
      && [box.x, box.y, box.width, box.height].every(Number.isFinite)
      && box.width > 0 && box.height > 0;
    this.canPractice = this.cameraReady && this.modelReady && rimReady;
    this.ui.updatePracticeControls({
      state: this.practiceState, cameraReady: this.cameraReady, modelReady: this.modelReady,
      rimReady, canPractice: this.canPractice, cameraLoading: this.cameraLoading,
      modelLoading: this.modelLoading, modelProgress: this.modelProgress, cameraError: this.cameraError, modelError: this.modelError,
      canUndoScore: this.tracker.canUndoScore,
      isDrawingRim: this.ui.isDrawingRim, rimMoved, rimLost: this.rimLost, isSlow: this.isSlow, rimBox: box,
      scoringMode: this.tracker.mode, localScoringAvailable: this._localScoringAvailable(),
    });
  }

  _clearTracking() {
    this.detectionEpoch++;
    this.lastProcessedDetections = null;
    this.latestDetections = [];
    this.wholePicture = [];
    this.ui.clearDetections();
    this.detector.clearDetections();
    this.tracker.clearTrajectory();
  }

  pausePractice() {
    if (this.practiceState === 'practice') this.practiceState = 'paused';
    this._clearTracking();
    this._updatePracticeControls();
  }

  /** Practice stopped by itself. The player is on the court, so make it heard. */
  _interruptPractice() {
    const wasCounting = this.practiceState === 'practice';
    this.pausePractice();
    if (wasCounting) this.sound.playAlert();
  }

  /** Only a loaded Custom Roboflow model rules out the recommended rule; without a model either can be chosen. */
  _localScoringAvailable() {
    return !this.modelReady || this.detector.currentProvider === 'onnx';
  }

  setScoringMode(mode) {
    if (!['baseline', 'two-gate'].includes(mode)) return this._updatePracticeControls();
    if (mode === 'two-gate' && !this._localScoringAvailable()) {
      return this._updatePracticeControls();
    }
    this.scoringMode = mode;
    if (mode === this.tracker.mode) return;
    this.pausePractice();
    this.tracker.setMode(mode);
    this._updatePracticeControls();
  }

  undoLastScore() {
    if (!this.tracker.undoLastScore()) return;
    this._clearTracking();
    this.ui.setScore(this.tracker.getScore());
    this._saveScore();
    this._updatePracticeControls();
  }

  togglePractice() {
    if (this.practiceState === 'practice') return this.pausePractice();
    this._updatePracticeControls();
    if (!this.canPractice) return;
    this._hideSoundError();
    this._clearTracking();
    if (this.primaryRim && !this.primaryRim.isManual) this.tracker.setRimAnchor(this.primaryRim.bbox);
    this.practiceState = 'practice';
    this._updatePracticeControls();
  }

  /** A rejected sound file matters until the player moves on. Other messages stay. */
  _hideSoundError() {
    if (this.soundError && this.ui.statusMessage?.message === this.soundError) this.ui.hideLoading();
    this.soundError = null;
  }

  _initSound() {
    if (!this.soundInitialization) {
      this.soundInitialization = this.sound.init().catch(soundErr => {
        console.warn('🔊 Sound initialization warning:', soundErr);
        this.soundInitialization = null;
      });
    }
    return this.soundInitialization;
  }

  async openCamera(deviceId = null) {
    if (this.cameraLoading) return;
    if (this.ui.isDrawingRim) this.ui.stopDrawingRim();
    this.pausePractice();
    this.cameraReady = false;
    this.cameraLoading = true;
    this.cameraError = null;
    this.primaryRim = null;
    this.rimLock.reset(false); // The camera may show another place, so check a locked frame again
    this._updatePracticeControls();
    // Audio loading must not delay camera access or overwrite the player's choices.
    this._initSound();
    // The model downloads while the player answers the camera permission prompt.
    const modelLoad = this.modelReady ? null : this.loadActiveModel(this.ui.getModelSettings());

    // Start Camera Stream
    try {
      const stream = deviceId ? await this.camera.switchCamera(deviceId) : await this.camera.start();
      if (!stream) throw Object.assign(new Error('Camera start failed'), { userMessage: this.cameraError || { key: 'cameraFailed', params: { detail: 'No stream' } } });
      this.ui.initCanvas(this.videoElement);
      this.cameraReady = true;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (stream !== this.camera.currentStream) return;
          if (this.ui.isDrawingRim) this.ui.stopDrawingRim();
          this.cameraReady = false;
          this.primaryRim = null;
          this.cameraError = { key: 'cameraStopped' };
          this._interruptPractice();
        });
      }
    } catch (camErr) {
      this.cameraReady = false;
      this.cameraError = camErr.userMessage || { key: 'cameraFailed', params: { detail: camErr.message } };
    } finally {
      // Listed after a failure too, so another camera can be chosen
      this.ui.populateCameraList(await this.camera.listDevices(), this.camera.currentDeviceId);
      this.cameraLoading = false;
      this._updatePracticeControls();
    }

    await modelLoad;
  }

  _showModelProgress(bytes) {
    if (!this.modelLoading || !bytes) return;
    // Steps of 5% keep screen readers from announcing every chunk
    const percent = Math.floor(20 * bytes / this.loadingBytes) * 5;
    this.modelProgress = percent < 100 ? { key: 'loadingModelPercent', params: { percent } } : { key: 'preparingModel' };
    this._updatePracticeControls();
  }

  /**
   * Load or switch active detection model
   * @param {{modelType: string, customModelId?: string, customApiKey?: string}} settings
   */
  async loadActiveModel(settings) {
    if (this.modelLoading) return;
    this.pausePractice();
    this.modelReady = false;
    this.modelLoading = true;
    this.modelProgress = undefined;
    this.modelError = null;
    this.ui.hideLoading(); // An earlier error no longer applies
    this.primaryRim = null;
    this.isSlow = false;
    this.checkGaps = [];
    this.lastCheckAt = 0;
    this._updatePracticeControls();
    const { modelType, customModelId, customApiKey } = settings;
    const preset = Object.hasOwn(MODEL_PRESETS, modelType) ? MODEL_PRESETS[modelType] : MODEL_PRESETS[DEFAULT_CONFIG.modelType];

    // Clear old visual bounding boxes immediately
    this.ui.clearDetections();

    try {
      this.loadingBytes = preset.sizeBytes || MODEL_PRESETS[DEFAULT_CONFIG.modelType].sizeBytes;

      let loadOptions = {};

      if (preset.provider === 'onnx') {
        loadOptions = {
          provider: 'onnx',
          modelPath: preset.modelPath || this.config.onnxModelPath,
        };
      } else if (modelType === 'roboflow-custom') {
        const apiKey = customApiKey || this.config.publishableKey;
        if (!customModelId) {
          throw userError('missingModelId');
        }
        if (!apiKey || apiKey === 'rf_live_placeholder') {
          throw userError('missingApiKey');
        }
        // inferencejs puts the key in request URLs, so a private key must never get that far
        if (!apiKey.startsWith('rf_')) {
          throw userError('privateApiKey');
        }
        loadOptions = {
          provider: 'roboflow',
          modelId: customModelId,
          apiKey: apiKey,
          autoFallback: true,
        };
      }

      const result = await this.detector.loadModel(loadOptions);
      this.modelReady = true;
      // Custom Roboflow models may label rims and made baskets differently, so they keep the original rule
      this.tracker.setMode(this.detector.currentProvider === 'onnx' ? this.scoringMode : 'baseline');

      if (result && result.fallback) {
        console.warn('⚠️ Switched to Local ONNX Model due to Roboflow error:', result.originalError);
        this.ui.setActiveModelUI('local-onnx-swish');
        this.ui.showError({ key: 'modelFallback', params: { detail: result.originalError } });
      } else {
        this.ui.saveModelChoice(modelType);
      }
    } catch (err) {
      console.error('🤖 Model load error:', err);
      this.modelError = err.userMessage || { key: 'modelError', params: { detail: err.message } };
      this.ui.showError(this.modelError);
    } finally {
      this.modelLoading = false;
      this._updatePracticeControls();
    }
  }

  /**
   * Wire UI and Module events
   * @private
   */
  _wireEvents() {
    this.ui.bindPractice(() => this.togglePractice());
    this.ui.bindUndoScore(() => this.undoLastScore());
    this.ui.bindOpenCamera(() => this.openCamera(this.camera.currentDeviceId));
    this.ui.bindRetryModel(() => this.loadActiveModel(this.ui.getModelSettings()));
    this.ui.bindScoringMode(mode => this.setScoringMode(mode));
    this.ui.bindRimChange(() => {
      this.pausePractice();
      this.primaryRim = null;
      if (this.ui.manualRimRoi !== this.lockedFrame) { // Opening or cancelling the framing keeps the old frame
        this.lockedFrame = this.ui.manualRimRoi;
        this.rimLock.reset(!!this.lockedFrame);
      }
      this._updatePracticeControls();
    });
    // Reset Score
    this.ui.bindReset(() => {
      if (!window.confirm(t('resetConfirm'))) return;
      this._clearTracking();
      this.tracker.reset();
      this.ui.resetScore();
      this._saveScore();
      this._updatePracticeControls();
    });

    // Camera Switch
    this.ui.bindCameraChange(async (deviceId) => {
      if (deviceId) {
        await this.openCamera(deviceId);
      }
    });

    // Sound Selection & Custom Upload
    this.ui.bindSoundChange(async (soundId, customFile) => {
      this._hideSoundError();
      await this._initSound();
      if (soundId === 'custom' && customFile) {
        try {
          this.ui.showLoading({ key: 'processingSound' });
          await this.sound.loadCustomSound(customFile);
          this.ui.hideLoading();
          this.sound.playScoreSound();
        } catch (err) {
          this.soundError = err.userMessage || { key: 'audioError', params: { detail: err.message } };
          this.ui.showError(this.soundError);
        }
      } else if (soundId) {
        await this.sound.setActiveSound(soundId);
        // No custom sound uploaded yet, or another sound was picked while this one loaded
        if (this.sound.activeSoundId !== soundId) return;
        this.sound.playScoreSound(); // Play preview sound so user can hear it
      }
    });

    // Volume Slider
    this.ui.bindVolumeChange((level) => {
      this.sound.setVolume(level);
    });

    // Sensitivity / Confidence Slider
    this.ui.bindSensitivityChange((threshold) => {
      this.detector.setConfidence(threshold);
    });

    // Test Sound Button
    this.ui.bindTestSound(async () => {
      await this._initSound();
      console.log('🔊 Test sound button clicked');
      this.sound.playScoreSound();
    });

    // Model Change / Switch Button
    this.ui.bindModelChange(async (settings) => {
      console.log('🤖 Model change requested:', settings.modelType); // settings also holds the API key
      await this.loadActiveModel(settings);
    });
  }
}

// Bootstrap Application on DOM Ready
window.addEventListener('DOMContentLoaded', () => {
  const app = new HoopCounterApp();
  app.init();

  window.addEventListener('beforeunload', () => {
    try {
      if (app.detector && app.detector.onnxDetector) {
        app.detector.onnxDetector.dispose();
      }
    } catch (_) {}
  });
});
