// Paired entries keep both supported languages together. Values are plain text.
export const messages = {
  theme: ['ธีม', 'Theme'],
  themeDefault: ['Court Journal · ค่าเริ่มต้น', 'Court Journal · Default'],
  themeHelp: ['เปลี่ยนสี ปุ่ม และการจัดวาง โดยคงคะแนนและการซ้อมเดิม', 'Change colors, controls and layout while keeping your score and practice state.'],
  rimInputMethod: ['วิธีกำหนดกรอบ', 'Framing method'],
  rimDrag: ['ลากกรอบ', 'Drag a box'],
  rimCorners: ['แตะสองมุม', 'Tap two corners'],
  rimFramingHelp: ['ลากกรอบหรือเลือกแตะสองมุม แล้วกดยืนยัน คีย์บอร์ด: ใช้ปุ่มลูกศรเลื่อนจุด และ Enter เลือกแต่ละมุม', 'Drag a box or choose Tap two corners, then Confirm. Keyboard: use arrow keys to move and Enter to select each corner.'],
  confirmRim: ['ยืนยันกรอบห่วง', 'Confirm Rim'],
  rimSelectFirst: ['เลือกมุมแรกของห่วง', 'Select the first rim corner.'],
  rimSelectSecond: ['เลือกมุมตรงข้ามของห่วง', 'Select the opposite rim corner.'],
  rimDraftReady: ['กรอบร่างพร้อม ตรวจตำแหน่งแล้วกดยืนยัน', 'Draft ready. Check the position, then Confirm.'],
  rimBoxTooSmall: ['กรอบเล็กเกินไป กำหนดให้กว้างและสูงอย่างน้อย 15 พิกเซลของภาพ', 'Box too small. Choose at least 15 source-image pixels in width and height.'],
  rimGestureInterrupted: ['การเลือกถูกขัดจังหวะ กรุณากำหนดกรอบใหม่', 'Selection interrupted. Frame the rim again.'],
  rimSourceChanged: ['ขนาดภาพกล้องเปลี่ยน กรุณากำหนดกรอบใหม่ก่อนยืนยัน', 'Camera image size changed. Frame the rim again before confirming.'],
  rimCanvas: ['ภาพสำหรับกำหนดกรอบห่วง', 'Rim framing image'],
  madeBaskets: ['ลูกที่ลง', 'Made baskets'],
  undoScore: ['ยกเลิกลูกล่าสุด', 'Undo last basket'],
  cameraView: ['ภาพกล้อง', 'Camera view'],
  fullFrame: ['เต็มเฟรม', 'Full frame'],
  expandCamera: ['ขยายกล้อง', 'Expand camera'],
  restoreCamera: ['ย่อกล้อง', 'Restore camera'],
  controls: ['การควบคุม', 'Controls'],
  secondaryControls: ['ปรับการซ้อม', 'Practice settings'],
  display: ['การแสดงผล', 'Display'],
  appTitle: ['Hoop — ระบบนับคะแนนบาสเกตบอล', 'Hoop — Basketball Shot Counter'],
  appDescription: ['นับคะแนนบาสเกตบอลจากภาพกล้องขณะฝึกซ้อม', 'Count basketball shots from the camera during practice.'],
  points: ['แต้ม', 'PTS'],
  fullscreen: ['เต็มจอ', 'Fullscreen'],
  exitFullscreen: ['ออกจากโหมดเต็มจอ', 'Exit fullscreen'],
  openSettings: ['เปิดการตั้งค่า', 'Open settings'],
  settings: ['การตั้งค่า', 'Settings'],
  closeSettings: ['ปิดการตั้งค่า', 'Close settings'],
  practiceControls: ['ควบคุมการฝึกซ้อม', 'Practice controls'],
  cameraExplanation: ['กดเปิดกล้องเพื่ออนุญาตให้แอปใช้ภาพตรวจจับห่วงและลูกบาส เริ่มนับเมื่อกดเริ่มฝึกซ้อมเท่านั้น', 'Open Camera lets the app use the camera to detect the rim and ball. Counting begins only when you select Start Practice.'],
  openCamera: ['เปิดกล้อง', 'Open Camera'],
  openingCamera: ['กำลังเปิดกล้อง…', 'Opening camera…'],
  startPractice: ['เริ่มฝึกซ้อม', 'Start Practice'],
  pausePractice: ['พักการฝึกซ้อม', 'Pause Practice'],
  resumePractice: ['ฝึกซ้อมต่อ', 'Resume Practice'],
  guideTitle: ['วิธีจัดวางกล้อง', 'Positioning guidance'],
  guideSupport: ['ใช้ฐานที่มั่นคงหรือขาตั้ง', 'Use a stable support or tripod'],
  guideFrame: ['เห็นห่วงครบและเผื่อทางเดินลูก', 'Keep the rim and ball path in view'],
  guideIllustrative: ['ภาพเป็นแนวทาง ปรับตำแหน่งจากภาพกล้องจริงของคุณ', 'Diagrams are illustrative. Adjust using your live camera preview.'],
  guideStable: ['ตั้งอุปกรณ์ให้นิ่ง ไม่ขวางทางวิ่งหรือทางลูกบาส', 'Keep the device still and clear of players and the ball path.'],
  guideClear: ['ให้เห็นห่วงทั้งวงและพื้นที่เหนือ–ใต้ห่วง ไม่มีสิ่งบัง', 'Show the entire rim with clear space above and below it.'],
  guideRim: ['ตรวจกรอบให้ตรงห่วงเหล็ก ไม่ครอบทั้งแป้น หากกรอบผิดให้ล็อกห่วงเอง', 'Check that the box fits the metal rim, rather than the whole backboard. Lock the rim manually if the box is wrong.'],
  guideBody: ['ตรวจภาพและกรอบห่วงก่อนกดเริ่มฝึกซ้อม หากนับเกิน กดยกเลิกลูกล่าสุดได้หนึ่งครั้งต่อคะแนนใหม่ พักการซ้อมได้โดยคะแนนยังอยู่', 'Check the preview and rim box before Start Practice. If a basket is counted incorrectly, Undo last basket corrects the latest count once. Pause keeps your score.'],
  loading: ['กำลังโหลด...', 'Loading…'],
  initializing: ['กำลังเริ่มระบบ...', 'Initializing…'],
  drawInstruction: ['ลากกรอบสี่เหลี่ยมบนห่วงบาส', 'Drag a rectangle around the rim'],
  cancel: ['ยกเลิก', 'Cancel'],
  chooseCamera: ['เลือกกล้อง', 'Choose camera'],
  findingCameras: ['ค้นหากล้อง...', 'Finding cameras…'],
  noCamera: ['ไม่พบกล้อง', 'No camera found'],
  cameraNumber: ['กล้อง {number}', 'Camera {number}'],
  lockRim: ['ล็อกห่วง', 'Lock Rim'],
  editRim: ['แก้ไขห่วง', 'Edit Rim'],
  lockRimTitle: ['กำหนดตำแหน่งห่วงบาส', 'Set the basket rim position'],
  editRimTitle: ['ตำแหน่งห่วงถูกล็อกอยู่ (คลิกเพื่อวาดใหม่)', 'Rim position is locked (select to redraw)'],
  unlockRim: ['ปลดล็อก', 'Unlock'],
  autoRimTitle: ['คืนค่าเป็นระบบอัตโนมัติ', 'Return to automatic rim detection'],
  reset: ['รีเซ็ต', 'Reset'],
  resetTitle: ['รีเซ็ตคะแนนเป็น 0', 'Reset score to 0'],
  resetConfirm: ['รีเซ็ตคะแนนเป็น 0? กล้อง ตำแหน่งห่วง และการตั้งค่าจะยังอยู่', 'Reset score to 0? Camera, rim position, and settings will be kept.'],
  language: ['ภาษา', 'Language'],
  scoreSound: ['เสียงเมื่อลงห่วง', 'Score sound'],
  randomSound: ['สุ่มเสียง', 'Random sound'],
  yourSound: ['ไฟล์เสียงของคุณ', 'Your audio file'],
  uploadSound: ['อัปโหลดไฟล์เสียง', 'Upload custom sound'],
  testSound: ['ทดสอบเสียง', 'Test sound'],
  volume: ['ระดับเสียง', 'Volume'],
  confidence: ['ความไวตรวจจับ (Confidence)', 'Detection confidence'],
  rimPosition: ['ตำแหน่งห่วง', 'Rim position'],
  rimModeAuto: ['โหมด: ตรวจจับอัตโนมัติ', 'Mode: Automatic detection'],
  rimModeLocked: ['โหมด: ล็อกตำแหน่งห่วง', 'Mode: Locked rim position'],
  drawRim: ['ลากตำแหน่งเอง', 'Draw rim manually'],
  returnAuto: ['คืนค่าอัตโนมัติ', 'Use automatic detection'],
  turboDescription: ['ครอปโซนห่วงเฉพาะ Roboflow หลังยืนยันกรอบห่วงเอง', 'Crop around your confirmed rim frame with Roboflow only.'],
  turboLabel: ['เปิดใช้ ROI Turbo', 'Enable ROI Turbo'],
  scoringMode: ['กฎนับคะแนน', 'Scoring rule'],
  scoringBaseline: ['กฎเดิม', 'Original rule'],
  scoringTwoGate: ['ผ่านห่วงแล้วออกใต้ห่วง (แนะนำ)', 'Through the rim, then below it (recommended)'],
  scoringHelp: ['กฎแนะนำนับเมื่อเห็นลูกผ่านห่วงแล้วออกใต้ห่วง และซูมตรวจเฉพาะรอบห่วงระหว่างซ้อม ถ้านับพลาดในสนามของคุณให้ลองกฎเดิม เปลี่ยนกฎแล้วจะพักการนับโดยเก็บคะแนนไว้ โมเดล Custom Roboflow ใช้ได้เฉพาะกฎเดิม', 'The recommended rule counts a ball seen passing through the rim and coming out below it, and looks closely around the rim during practice. If it miscounts on your court, try the original rule. Changing rules pauses counting and keeps your score. Custom Roboflow models always use the original rule.'],
  advanced: ['ขั้นสูง: โมเดลและการตรวจจับ', 'Advanced: model and detection'],
  retryModel: ['ลองโหลดโมเดลอีกครั้ง', 'Try loading the model again'],
  detectionModel: ['โมเดลตรวจจับ (AI Model)', 'Detection model (AI Model)'],
  modelGuide: ['คู่มือโมเดล', 'Model guide'],
  chooseModel: ['เลือกโมเดลตรวจจับ', 'Choose detection model'],
  presetSwish: ['Local ONNX: Swish-Vision (ค่าเริ่มต้น · 11.7 MB)', 'Local ONNX: Swish-Vision (Default · 11.7 MB)'],
  presetInt8: ['Local ONNX: Swish INT8 (จิ๋ว 3.3 MB · ประหยัดแรม)', 'Local ONNX: Swish INT8 (Compact 3.3 MB · Lower memory)'],
  presetCustom: ['Roboflow: Custom Model ID', 'Roboflow: Custom Model ID'],
  modelId: ['Model ID (project/version):', 'Model ID (project/version):'],
  modelIdPlaceholder: ['เช่น your-project/1', 'e.g. your-project/1'],
  apiKey: ['Publishable API Key:', 'Publishable API Key:'],
  apiKeyPlaceholder: ['rf_... (เว้นว่างหากใช้ใน .env)', 'rf_... (leave blank to use .env)'],
  applyModel: ['เปลี่ยนโมเดล', 'Change model'],
  guideHeading: ['คู่มือโมเดล AI', 'AI model guide'],
  closeModal: ['ปิดคู่มือโมเดล', 'Close model guide'],
  guideIntro: ['เลือกโมเดลที่เหมาะกับสภาพสนามและการเชื่อมต่อของคุณ:', 'Choose a model for your court conditions and connection:'],
  defaultModel: ['ค่าเริ่มต้น', 'Default'],
  guideSwish: ['ตัวเริ่มต้น 11.7 MB ตรวจจับลูกบาสและห่วงบนอุปกรณ์ผ่าน WebGPU หรือ WASM ไม่ต้องใช้ API Key ไฟล์โมเดลและ runtime มากับแอป', 'Default 11.7 MB model detects balls and rims on your device using WebGPU or WASM. No API key needed; the model and runtime ship with the app.'],
  guideInt8: ['โมเดลบีบอัด 3.3 MB เป็นตัวเลือก local เพิ่มเติม ยังไม่ได้ยืนยันผลบนอุปกรณ์จริง', 'Compressed 3.3 MB local option. Physical-device validation is still pending.'],
  guideCustom: ['กรอก Model ID และ Publishable API Key ของคุณเอง ไม่มีโมเดล API สำเร็จรูปให้เลือก หากโหลดไม่สำเร็จจะลอง Local Swish แทน', 'Enter your own Model ID and publishable API key. No API models are bundled. If loading fails, the app tries Local Swish.'],
  close: ['ปิด', 'Close'],
  'model.local-onnx-swish': ['Local Swish (ค่าเริ่มต้น · 11.7 MB) ตรวจจับลูกบาสและห่วงบนอุปกรณ์ ไม่ต้องใช้ API Key', 'Local Swish (default · 11.7 MB) detects balls and rims on your device. No API key needed.'],
  'model.local-onnx-swish-int8': ['Local Swish INT8 (3.3 MB) โมเดลบีบอัดบนอุปกรณ์ ยังไม่ได้ยืนยันผลบนอุปกรณ์จริง', 'Local Swish INT8 (3.3 MB) compressed on-device model. Physical-device validation is pending.'],
  'model.roboflow-custom': ['ใช้โมเดล Roboflow Universe ของคุณเอง (กรอก Model ID และ API Key ด้านล่าง)', 'Use your own Roboflow Universe model (enter Model ID and API Key below)'],
  labelRim: ['ห่วง', 'RIM'], labelLockedRim: ['ห่วง (ล็อก)', 'RIM (PINNED)'],
  labelBall: ['ลูกบาส', 'BALL'], labelMade: ['ลงห่วง', 'MADE'], labelPerson: ['ผู้เล่น', 'PERSON'],
  drawingRim: ['กำหนดห่วง...', 'Framing rim…'],
  setup: ['เตรียมพร้อม', 'Setup'], practice: ['กำลังฝึกซ้อม', 'Practice'], paused: ['พักการฝึกซ้อม', 'Paused'],
  nextCamera: ['กดเปิดกล้องเพื่อเริ่ม', 'Select Open Camera to begin.'],
  nextModel: ['รอโมเดลโหลดสักครู่', 'Wait a moment for the model to load.'],
  nextRim: ['ยังไม่เห็นห่วง หันกล้องให้เห็นห่วงทั้งวง หรือกดล็อกห่วงเพื่อกำหนดเอง', 'No rim found. Show the whole rim, or select Lock Rim to frame it yourself.'],
  nextFrame: ['ตีกรอบรอบห่วง แล้วกดยืนยันกรอบห่วง', 'Frame the rim, then select Confirm Rim.'],
  nextRimMoved: ['กล้องขยับ กรอบที่ล็อกไว้ไม่ตรงห่วงแล้ว กดแก้ไขห่วงหรือปลดล็อก', 'The locked frame no longer fits the rim. Select Edit Rim or Unlock.'],
  nextRimLost: ['ไม่เห็นห่วงในกรอบที่ล็อกไว้ ตรวจว่ากล้องยังหันไปที่ห่วง', 'The rim is out of sight in the locked frame. Check that the camera still points at it.'],
  slowDevice: ['เครื่องตรวจภาพได้ช้า อาจนับตก ลองปิดแอปอื่นหรือโหมดประหยัดแบตเตอรี่', 'This device checks the picture slowly and may miss baskets. Close other apps or turn off battery saver.'],
  nextStart: ['พร้อมแล้ว กดเริ่มฝึกซ้อม', 'Ready. Select Start Practice.'],
  nextResume: ['พร้อมแล้ว กดฝึกซ้อมต่อ', 'Ready. Select Resume Practice.'],
  counting: ['กำลังนับลูกที่ลงห่วง', 'Counting made baskets.'],
  cameraRetry: ['กดเปิดกล้องเพื่อลองอีกครั้ง', 'Select Open Camera to try again.'],
  cameraFailed: ['ไม่สามารถเปิดกล้องได้ ({detail})', 'Could not open the camera ({detail})'],
  cameraStopped: ['กล้องหยุดทำงาน กดเปิดกล้องอีกครั้ง', 'Camera stopped. Select Open Camera again.'],
  cameraUnsupported: ['เบราว์เซอร์นี้ไม่รองรับการเข้าถึงกล้อง (WebRTC / getUserMedia not supported)', 'This browser does not support camera access (WebRTC / getUserMedia not supported)'],
  cameraPermission: ['กรุณาอนุญาตการเข้าถึงกล้องในเบราว์เซอร์เพื่อใช้งานระบบนับคะแนน', 'Allow camera access in your browser to count shots.'],
  cameraNotFound: ['ไม่พบอุปกรณ์กล้องบนอุปกรณ์นี้', 'No camera was found on this device.'],
  cameraInUse: ['กล้องอาจถูกใช้งานโดยโปรแกรมอื่นอยู่ กรุณาปิดโปรแกรมอื่นแล้วลองใหม่', 'The camera may be in use. Close other apps and try again.'],
  cameraTimeout: ['กล้องเปิดแล้วแต่ไม่มีภาพส่งมา กรุณาปิดแอปอื่นที่ใช้กล้อง หรือเลือกกล้องตัวอื่น', 'The camera opened but sent no picture. Close other apps using it, or choose another camera.'],
  cameraConstraints: ['อุปกรณ์ไม่รองรับความละเอียดกล้องที่ระบุ', 'The camera does not support the requested resolution.'],
  cameraSecurity: ['การเข้าถึงกล้องต้องใช้งานผ่าน HTTPS หรือ localhost เท่านั้น', 'Camera access requires HTTPS or localhost.'],
  loadingModel: ['กำลังโหลดโมเดล…', 'Loading model…'],
  loadingModelPercent: ['กำลังโหลดโมเดล {percent}%', 'Loading model {percent}%'],
  preparingModel: ['กำลังเตรียมโมเดล…', 'Preparing the model…'],
  missingModelId: ['กรุณากรอก Model ID (เช่น project-name/1)', 'Enter a Model ID (e.g. project-name/1).'],
  missingApiKey: ['กรุณากรอก Publishable API Key สำหรับ Custom Model', 'Enter a Publishable API Key for the custom model.'],
  privateApiKey: ['ใช้ได้เฉพาะ Publishable API Key ที่ขึ้นต้นด้วย rf_ ห้ามกรอก Private API Key ในแอปนี้', 'Use a Publishable API Key that starts with rf_. Never enter a private API key in this app.'],
  modelFallback: ['โหลดโมเดลหลักไม่สำเร็จ ({detail}) — สลับไปใช้ Local ONNX Model อัตโนมัติ', 'Primary model failed ({detail}) — automatically switched to Local ONNX Model.'],
  modelError: ['เกิดข้อผิดพลาดในการโหลดโมเดล: {detail}', 'Could not load model: {detail}'],
  processingSound: ['กำลังประมวลผลไฟล์เสียง...', 'Processing audio file…'],
  audioError: ['ไม่สามารถใช้ไฟล์เสียงได้: {detail}', 'Could not use audio file: {detail}'],
  noAudioFile: ['กรุณาเลือกไฟล์เสียง', 'Choose an audio file.'],
  audioTooLarge: ['ไฟล์ใหญ่เกินไป ({size} MB) ขนาดสูงสุดคือ 10 MB', 'File is too large ({size} MB). Maximum size is 10 MB.'],
  audioDecodeError: ['ไม่สามารถอ่านไฟล์เสียงได้: {detail}', 'Failed to decode audio file: {detail}'],
};

let language = 'th';
try {
  const saved = localStorage.getItem('hoop_language');
  if (saved === 'th' || saved === 'en') language = saved;
} catch { /* The current visit remains usable without browser storage. */ }

export function getLanguage() { return language; }

export function setLanguage(value) {
  if (value !== 'th' && value !== 'en') return;
  language = value;
  try { localStorage.setItem('hoop_language', value); } catch { /* Keep the in-memory choice. */ }
}

export function t(key, params = {}) {
  const template = messages[key]?.[language === 'en' ? 1 : 0] ?? key;
  return template.replace(/\{(\w+)\}/g, (token, name) => String(params[name] ?? token));
}

export function translateMessage(message) {
  return message && typeof message === 'object' ? t(message.key, message.params) : String(message ?? '');
}

export function userError(key, params = {}) {
  return Object.assign(new Error(t(key, params)), { userMessage: { key, params } });
}

export function translateDocument() {
  document.documentElement.lang = language;
  for (const [attribute, target] of [['data-i18n', null], ['data-i18n-title', 'title'], ['data-i18n-aria-label', 'aria-label'], ['data-i18n-placeholder', 'placeholder'], ['data-i18n-content', 'content']]) {
    for (const node of document.querySelectorAll(`[${attribute}]`)) {
      const value = t(node.getAttribute(attribute));
      if (target) node.setAttribute(target, value);
      else node.textContent = value;
    }
  }
}
