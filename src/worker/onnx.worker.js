/**
 * @fileoverview Dedicated ONNX Inference Web Worker
 * Offloads ONNX tensor generation, execution, and NMS postprocessing off the main UI thread.
 */

import * as ort from 'onnxruntime-web/all';
import runtimeUrl from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url';
import { computeContainment, computeIoU } from '../detections.js';

// The runtime's .wasm ships with the app (bundled by Vite), so no CDN is needed.
// Threads need a cross-origin isolated page (see the headers in vite.config.js and vercel.json).
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.ceil((navigator.hardwareConcurrency || 1) / 2)) : 1;
ort.env.wasm.simd = true;

const COCO_CLASSES = [
  'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light',
  'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow',
  'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee',
  'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard',
  'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple',
  'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch',
  'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone',
  'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear',
  'hair drier', 'toothbrush'
];

let session = null;
let modelPath = '';
let inputSize = 640;
let confidenceThreshold = 0.35;
let iouThreshold = 0.25;

// Offscreen canvas in Worker for fast GPU-to-texture rendering
let offscreenCanvas = null;
let ctx = null;
let cachedFloatArray = null;

function initCanvas(size) {
  inputSize = size;
  if (typeof OffscreenCanvas !== 'undefined') {
    offscreenCanvas = new OffscreenCanvas(inputSize, inputSize);
    ctx = offscreenCanvas.getContext('2d', { willReadFrequently: true });
  }
  cachedFloatArray = new Float32Array(3 * inputSize * inputSize);
}

/** Download a file, reporting progress so a slow connection is not mistaken for a stalled one. */
async function download(url, onProgress) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} when fetching ${url}`);
  const chunks = [];
  let received = 0;
  for (const reader = response.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(received);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/**
 * Create a session and run it once. The first run compiles shaders, which can
 * outlast the inference watchdog, and it exposes providers that load but cannot run.
 */
async function openSession(provider, model) {
  const candidate = await ort.InferenceSession.create(model, {
    executionProviders: [provider],
    graphOptimizationLevel: 'all',
  });
  let tensor = null;
  let results = null;

  try {
    // Dynamically detect model input resolution (e.g. 384x384 vs 640x640)
    let detectedSize = 640;
    const inputName = candidate.inputNames[0];
    const dims = candidate.inputMetadata?.[inputName]?.dimensions;
    if (dims && typeof dims[2] === 'number' && dims[2] > 0) {
      detectedSize = dims[2];
    } else if (modelPath.includes('384')) {
      detectedSize = 384;
    }
    initCanvas(detectedSize);

    tensor = new ort.Tensor('float32', cachedFloatArray, [1, 3, inputSize, inputSize]);
    results = await candidate.run({ [inputName]: tensor });
    return candidate;
  } catch (err) {
    await candidate.release().catch(() => {});
    throw err;
  } finally {
    tensor?.dispose();
    Object.values(results || {}).forEach((result) => result.dispose());
  }
}

async function handleMessage(e) {
  const { type, data, id } = e.data;

  switch (type) {
    case 'INIT_MODEL':
      try {
        modelPath = data.modelPath || '/models/basketball_swish_yolov8.onnx';
        confidenceThreshold = data.confidenceThreshold ?? confidenceThreshold;
        
        console.log(`[ONNX Worker] Loading session: ${modelPath}`);

        let lastReport = 0;
        let modelBytes = 0;
        const report = () => {
          if (performance.now() - lastReport < 200) return;
          lastReport = performance.now();
          self.postMessage({ type: 'INIT_PROGRESS', id, modelBytes });
        };
        const [model, runtime] = await Promise.all([
          download(modelPath, received => { modelBytes = received; report(); }),
          download(runtimeUrl, report),
        ]);
        ort.env.wasm.wasmBinary = runtime;

        // Attempt WebGPU first for 10x hardware acceleration, with graceful fallback to WASM
        try {
          console.log('[ONNX Worker] 🚀 Attempting WebGPU Hardware Acceleration...');
          session = await openSession('webgpu', model);
          console.log('[ONNX Worker] ✅ WebGPU Execution Provider successfully initialized!');
        } catch (gpuErr) {
          console.warn('[ONNX Worker] ⚠️ WebGPU unavailable, falling back to CPU WASM:', gpuErr);
          session = await openSession('wasm', model);
          console.log('[ONNX Worker] 💻 Fallback to CPU WASM SIMD active.');
        }

        console.log(`[ONNX Worker] Initialized model with inputSize: ${inputSize}x${inputSize}`);

        self.postMessage({ type: 'INIT_SUCCESS', id, modelPath, inputSize });
      } catch (err) {
        console.error('[ONNX Worker] Session load failed:', err);
        self.postMessage({ type: 'INIT_ERROR', id, error: err.message });
      }
      break;

    case 'SET_CONFIDENCE':
      if (typeof data.confidenceThreshold === 'number') {
        confidenceThreshold = data.confidenceThreshold;
      }
      break;

    case 'INFER_FRAME':
      if (!session || !data.imageBitmap) {
        if (data.imageBitmap) data.imageBitmap.close();
        self.postMessage({ type: 'INFER_RESULT', id, detections: [] });
        return;
      }

      const startTime = performance.now();
      const { imageBitmap, originalWidth, originalHeight } = data;

      try {
        const detections = await runInference(imageBitmap, originalWidth, originalHeight);
        const inferenceTimeMs = Math.round(performance.now() - startTime);

        self.postMessage({
          type: 'INFER_RESULT',
          id,
          detections,
          inferenceTimeMs,
        });
      } catch (inferErr) {
        console.warn('[ONNX Worker] Inference error:', inferErr);
        self.postMessage({ type: 'INFER_RESULT', id, detections: [], error: inferErr.message });
      } finally {
        // Free transfer bitmap memory immediately
        if (imageBitmap && typeof imageBitmap.close === 'function') {
          imageBitmap.close();
        }
      }
      break;
  }
}

// The production build bundles the runtime into this file, and the runtime starts its threads from
// the same file. Those threads need their own message handler, so leave it alone there.
if (!self.name.startsWith('em-pthread')) self.onmessage = handleMessage;

/**
 * Execute preprocessing, ONNX run, and letterbox inverse
 */
async function runInference(imageBitmap, originalWidth, originalHeight) {
  if (!ctx) return [];

  const scale = Math.min(inputSize / originalWidth, inputSize / originalHeight);
  const newW = Math.round(originalWidth * scale);
  const newH = Math.round(originalHeight * scale);
  const padX = (inputSize - newW) >> 1;
  const padY = (inputSize - newH) >> 1;

  // 1. Draw with Neutral Gray Padding
  ctx.fillStyle = '#727272';
  ctx.fillRect(0, 0, inputSize, inputSize);
  ctx.drawImage(imageBitmap, padX, padY, newW, newH);

  // 2. Extract Pixels & Normalize to Float32 Tensor
  const { data } = ctx.getImageData(0, 0, inputSize, inputSize);
  const numPixels = inputSize * inputSize;
  const floatArray = (cachedFloatArray && cachedFloatArray.length === 3 * numPixels)
    ? cachedFloatArray
    : new Float32Array(3 * numPixels);
  const inv255 = 1.0 / 255.0;

  const offsetG = numPixels;
  const offsetB = numPixels << 1;

  for (let i = 0, p = 0; i < numPixels; i++, p += 4) {
    floatArray[i] = data[p] * inv255;
    floatArray[offsetG + i] = data[p + 1] * inv255;
    floatArray[offsetB + i] = data[p + 2] * inv255;
  }

  let tensor = null;
  let results = null;

  try {
    tensor = new ort.Tensor('float32', floatArray, [1, 3, inputSize, inputSize]);

    // 3. Session Run
    const feeds = { [session.inputNames[0]]: tensor };
    results = await session.run(feeds);
    const outputTensor = results[session.outputNames[0]];

    // 4. Postprocess & NMS
    const candidates = postprocessTensor(outputTensor, originalWidth, originalHeight, scale, padX, padY);
    return applyNMS(candidates);
  } finally {
    if (tensor && typeof tensor.dispose === 'function') {
      try { tensor.dispose(); } catch (_) {}
    }
    if (results) {
      for (const name of Object.keys(results)) {
        if (results[name] && typeof results[name].dispose === 'function') {
          try { results[name].dispose(); } catch (_) {}
        }
      }
    }
  }
}

/**
 * Postprocess raw YOLO output tensor
 */
function postprocessTensor(outputTensor, originalWidth, originalHeight, scale, padX, padY) {
  if (!outputTensor || !outputTensor.data) return [];

  const data = outputTensor.data;
  const dims = outputTensor.dims;

  let numChannels = 0;
  let numBoxes = 0;
  let isTransposed = false;

  if (dims.length === 3) {
    if (dims[1] < dims[2]) {
      numChannels = dims[1];
      numBoxes = dims[2];
      isTransposed = false;
    } else {
      numBoxes = dims[1];
      numChannels = dims[2];
      isTransposed = true;
    }
  } else {
    return [];
  }

  const numClasses = numChannels - 4;
  const candidates = [];
  const maxBoxWidth = originalWidth * 0.75;
  const maxBoxHeight = originalHeight * 0.75;

  for (let i = 0; i < numBoxes; i++) {
    let cx, cy, w, h;
    if (!isTransposed) {
      cx = data[0 * numBoxes + i];
      cy = data[1 * numBoxes + i];
      w = data[2 * numBoxes + i];
      h = data[3 * numBoxes + i];
    } else {
      const offset = i * numChannels;
      cx = data[offset];
      cy = data[offset + 1];
      w = data[offset + 2];
      h = data[offset + 3];
    }

    let maxScore = 0;
    let classId = -1;

    for (let c = 0; c < numClasses; c++) {
      const score = !isTransposed
        ? data[(4 + c) * numBoxes + i]
        : data[i * numChannels + 4 + c];

      if (score > maxScore) {
        maxScore = score;
        classId = c;
      }
    }

    if (maxScore >= confidenceThreshold && classId >= 0) {
      const x = (cx - w / 2 - padX) / scale;
      const y = (cy - h / 2 - padY) / scale;
      const boxWidth = w / scale;
      const boxHeight = h / scale;

      if (boxWidth > maxBoxWidth || boxHeight > maxBoxHeight || boxWidth < 10 || boxHeight < 10) {
        continue;
      }

      let className = '';
      if (numClasses === 80) {
        className = COCO_CLASSES[classId] || `class_${classId}`;
        if (className === 'sports ball') className = 'ball';
      } else if (numClasses === 12) {
        if (classId <= 3) className = 'ball';
        else if (classId === 11) className = 'rim';
        else if (classId >= 5 && classId <= 9) className = 'person';
        else className = `class_${classId}`;
      } else if (numClasses === 3) {
        if (classId === 0) className = 'ball';
        else if (classId === 1) className = 'rim';
        else if (classId === 2) className = (modelPath.includes('world')) ? 'person' : 'ball';
        else className = `class_${classId}`;
      } else {
        if (classId === 0) className = 'ball';
        else if (classId === 1) className = 'rim';
        else className = `class_${classId}`;
      }

      candidates.push({
        bbox: {
          x: Math.max(0, Math.round(x)),
          y: Math.max(0, Math.round(y)),
          width: Math.round(boxWidth),
          height: Math.round(boxHeight),
        },
        class: className,
        confidence: Math.round(maxScore * 100) / 100,
      });
    }
  }

  return candidates;
}

/**
 * Apply NMS and Containment Filtering
 */
function applyNMS(boxes) {
  if (boxes.length <= 1) return boxes;

  boxes.sort((a, b) => b.confidence - a.confidence);

  const selected = [];
  const isSuppressed = new Array(boxes.length).fill(false);

  for (let i = 0; i < boxes.length; i++) {
    if (isSuppressed[i]) continue;
    const current = boxes[i];
    selected.push(current);

    for (let j = i + 1; j < boxes.length; j++) {
      if (isSuppressed[j]) continue;
      const candidate = boxes[j];

      if (current.class === candidate.class) {
        const iou = computeIoU(current.bbox, candidate.bbox);
        const containment = computeContainment(current.bbox, candidate.bbox);

        if (iou > iouThreshold || containment > 0.35) {
          isSuppressed[j] = true;
        }
      }
    }
  }

  return selected;
}
