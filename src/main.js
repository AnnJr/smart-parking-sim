import * as THREE from 'three';
import './style.css';
import { soundFX } from './audio.js';
import {
  loadAllModels,
  createScooterInstance,
  createBarrierInstance,
  createKioskInstance,
  createAttendantInstance,
} from './simulation/models.js';
import { EffectsManager } from './simulation/effects.js';
import { setupRealisticEnvironment, createSkyDomeShader } from './simulation/shaders.js';

// ======================================================
// 1. SCENE, RENDERER, CAMERA & LIGHTING
// ======================================================
const canvas = document.getElementById('sim-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xdbeafe, 0.006);

setupRealisticEnvironment(renderer, scene);
const sunDir = new THREE.Vector3(0.45, 0.68, 0.52).normalize();
const skyDome = createSkyDomeShader(sunDir);
scene.add(skyDome.mesh);

const camera = new THREE.PerspectiveCamera(
  52,
  window.innerWidth / window.innerHeight,
  0.1,
  200
);

const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x3f6212, 0.75);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.25);
sunLight.position.copy(sunDir).multiplyScalar(38);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 95;
sunLight.shadow.camera.left = -32;
sunLight.shadow.camera.right = 32;
sunLight.shadow.camera.top = 34;
sunLight.shadow.camera.bottom = -34;
sunLight.shadow.bias = -0.0004;
scene.add(sunLight);

// ======================================================
// 2. DOM ELEMENTS & STATE
// ======================================================
const dom = {
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingProgress: document.getElementById('loading-progress'),
  btnSmart: document.getElementById('btn-mode-smart'),
  btnPaper: document.getElementById('btn-mode-paper'),
  btnCompare: document.getElementById('btn-mode-compare'),
  btnCompareExit: document.getElementById('btn-mode-compare-exit'),
  btnRerunCompare: document.getElementById('btn-rerun-compare'),
  btnCamera: document.getElementById('btn-camera'),
  camLabel: document.getElementById('cam-label'),
  btnReset: document.getElementById('btn-reset'),
  btnSound: document.getElementById('btn-sound'),
  soundLabel: document.getElementById('sound-label'),
  btnDraw: document.getElementById('btn-draw'),
  btnClearDraw: document.getElementById('btn-clear-draw'),
  drawLabel: document.getElementById('draw-label'),
  drawCanvas: document.getElementById('draw-canvas'),
  statSpeed: document.getElementById('stat-speed'),
  statCard: document.getElementById('stat-card'),
  statAvgTime: document.getElementById('stat-avg-time'),
  statWaiting: document.getElementById('stat-waiting'),
  statPassed: document.getElementById('stat-passed'),
  congestionText: document.getElementById('congestion-text'),
  congestionFill: document.getElementById('congestion-fill'),
  laneHint: document.getElementById('lane-hint'),
  missionText: document.getElementById('mission-text'),
  toastBanner: document.getElementById('toast-banner'),
  toastIcon: document.getElementById('toast-icon'),
  toastText: document.getElementById('toast-text'),
  ticketProgressBox: document.getElementById('ticket-progress-box'),
  tpTime: document.getElementById('tp-time'),
  tpFill: document.getElementById('tp-fill'),
  compareHud: document.getElementById('compare-hud'),
  cmpClock: document.getElementById('cmp-clock'),
  cmpRfidPassed: document.getElementById('cmp-rfid-passed'),
  cmpRfidWait: document.getElementById('cmp-rfid-wait'),
  cmpRfidDone: document.getElementById('cmp-rfid-done'),
  cmpPaperPassed: document.getElementById('cmp-paper-passed'),
  cmpPaperWait: document.getElementById('cmp-paper-wait'),
  cmpPaperDone: document.getElementById('cmp-paper-done'),
  cmpConclusion: document.getElementById('cmp-conclusion'),
};

const LANE_RFID_X = -1.95;
const LANE_QR_X = 1.95;
const LANE_EXIT_X = 6.25;
const BARRIER_Z = 0.0;
const WHEEL_RADIUS = 0.21;
const COMPARE_PER_LANE = 10;
const PAPER_WAIT_SEC = 4.0;

const state = {
  mode: 'smart', // 'smart' | 'paper' | 'compare'
  cameraMode: 'follow', // 'follow' | 'overview'
  camYawOffset: 0.0,
  camPitch: 0.35,
  camDistance: 6.2,
  overviewYaw: 0.55,
  overviewPitch: 0.65,
  overviewDist: 28.0,
  isDragging: false,
  lastMouseX: 0,
  lastMouseY: 0,

  passedCount: 0,
  roundTrips: 0,
  passTimes: [],
  cardStatus: { text: 'Sẵn sàng', cls: 'ready' },
  toastTimer: 0,

  // Mode 3 Comparison metrics
  simSpeed: 1,
  cmpElapsed: 0,
  cmpRfidPassed: 0,
  cmpPaperPassed: 0,
  cmpRfidFinishTime: null,
  cmpPaperFinishTime: null,
};

const keys = {};

// ======================================================
// 3. HELPERS
// ======================================================
function showToast(icon, text, variant = 'normal', duration = 1.8) {
  dom.toastIcon.textContent = icon;
  dom.toastText.textContent = text;
  dom.toastBanner.className = 'toast-banner';
  if (variant === 'warn') dom.toastBanner.classList.add('warn');
  if (variant === 'danger') dom.toastBanner.classList.add('danger');
  state.toastTimer = duration;
}

function setCardStatus(text, cls) {
  if (state.cardStatus.text === text && state.cardStatus.cls === cls) return;
  state.cardStatus = { text, cls };
  dom.statCard.textContent = text;
  dom.statCard.className = `stat-pill ${cls}`;
}

function recordVehiclePass(durationSec) {
  state.passedCount += 1;
  state.passTimes.push(durationSec);
  if (state.passTimes.length > 20) state.passTimes.shift();
}

// ======================================================
// 4. COLLISION BOXES & VEHICLE PHYSICS
// ======================================================
const STATIC_OBSTACLES = [
  { minX: -0.32, maxX: 0.32, minZ: 3.2, maxZ: 20.0 },
  { minX: -0.40, maxX: 0.40, minZ: -1.1, maxZ: 3.1 },
  { minX: -0.32, maxX: 0.32, minZ: -5.2, maxZ: -1.2 },
  { minX: 3.72, maxX: 4.58, minZ: 3.4, maxZ: 24.0 },
  { minX: 3.68, maxX: 4.62, minZ: -1.4, maxZ: 3.4 },
  { minX: 3.72, maxX: 4.58, minZ: -6.2, maxZ: -1.4 },
  { minX: -5.8, maxX: -3.65, minZ: -5.5, maxZ: 26.5 },
  { minX: 7.95, maxX: 10.5, minZ: -5.5, maxZ: 26.5 },
  ...[-8.5, 0, 9.0].flatMap((cx) =>
    [-8, -14, -20, -25].map((cz) => ({
      minX: cx - 0.28,
      maxX: cx + 0.28,
      minZ: cz - 0.28,
      maxZ: cz + 0.28,
    }))
  ),
];

function resolveObstacleCollisions(pos, radius = 0.42) {
  let collided = false;
  const boxes = [...STATIC_OBSTACLES];

  if (state.mode === 'paper') {
    boxes.push({ minX: -3.6, maxX: -0.35, minZ: 14.1, maxZ: 14.9 });
  } else if (state.mode === 'smart') {
    boxes.push({ minX: 0.35, maxX: 3.6, minZ: 14.1, maxZ: 14.9 });
  }

  for (const b of boxes) {
    const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      collided = true;
      const dist = Math.sqrt(distSq) || 0.0001;
      const overlap = radius - dist;
      pos.x += (dx / dist) * overlap;
      pos.z += (dz / dist) * overlap;
    }
  }

  pos.x = Math.max(-8.1, Math.min(8.6, pos.x));
  pos.z = Math.max(-24.0, Math.min(26.5, pos.z));
  return collided;
}

// ======================================================
// 5. MAIN INITIALIZATION
// ======================================================
async function init() {
  const models = await loadAllModels((pct) => {
    dom.loadingProgress.textContent = `${pct}%`;
  });

  scene.add(models.env);

  const effects = new EffectsManager(scene);

  // Entry Lane 1 (RFID)
  const barrierRfid = createBarrierInstance(models.barrier);
  barrierRfid.root.position.set(-3.55, 0.0, BARRIER_Z);
  scene.add(barrierRfid.root);

  const kioskRfid = createKioskInstance(models.kiosk, 'rfid');
  kioskRfid.root.position.set(-4.15, 0.13, 2.0);
  kioskRfid.root.rotation.y = -0.25;
  kioskRfid.setScreenState('ready_rfid');
  scene.add(kioskRfid.root);

  // Entry Lane 2 (QR Kiosk in Mode 1 | Security Attendant in Mode 2 & Mode 3)
  const barrierQr = createBarrierInstance(models.barrier);
  barrierQr.root.position.set(0.15, 0.0, BARRIER_Z);
  scene.add(barrierQr.root);

  const kioskQr = createKioskInstance(models.kiosk, 'qr');
  kioskQr.root.position.set(4.15, 0.13, 2.0);
  kioskQr.root.rotation.y = 0.25;
  kioskQr.setScreenState('ready');
  scene.add(kioskQr.root);

  const attendantIn = createAttendantInstance();
  attendantIn.root.position.set(3.82, 0.12, 1.65);
  attendantIn.root.visible = false;
  scene.add(attendantIn.root);

  // Exit Lane 3 (EXIT Gate)
  const barrierExit = createBarrierInstance(models.barrier);
  barrierExit.root.position.set(4.35, 0.0, BARRIER_Z);
  scene.add(barrierExit.root);

  const kioskExit = createKioskInstance(models.kiosk, 'qr');
  kioskExit.root.position.set(8.55, 0.13, -1.15);
  kioskExit.root.rotation.y = Math.PI + 0.3;
  kioskExit.setScreenState('ready');
  scene.add(kioskExit.root);

  const attendantOut = createAttendantInstance();
  attendantOut.root.position.set(8.35, 0.12, -1.35);
  attendantOut.root.visible = false;
  scene.add(attendantOut.root);

  // ======================================================
  // PLAYER CONTROLLER
  // ======================================================
  const playerMesh = createScooterInstance(models.scooter, false);
  scene.add(playerMesh.root);

  const headSpot = new THREE.SpotLight(0xfffbeb, 1.4, 9.0, Math.PI / 5, 0.5, 1.2);
  headSpot.position.set(0, 0.9, -0.5);
  const headTarget = new THREE.Object3D();
  headTarget.position.set(0, 0, -5.0);
  playerMesh.root.add(headSpot, headTarget);
  headSpot.target = headTarget;

  const player = {
    pos: new THREE.Vector3(LANE_RFID_X, 0, 21.0),
    heading: 0,
    speed: 0,
    steerAngle: 0,
    leanAngle: 0,
    stage: 'enter', // 'enter' | 'park' | 'exit'
    rfidGranted: false,
    swipeActive: false,
    swipeProgress: 0,
    swipeDuration: 1.0,
    swipeGate: null, // 'rfid_in' | 'qr_in' | 'exit_out'
    qrGranted: false,
    exitGranted: false,
    paperTimer: 0,
    paperActive: false,
    paperGate: null,
    stationEnterTime: null,
    stationRecorded: false,
    bumpCooldown: 0,
    promptShown: false,
  };

  function updateMissionUI() {
    if (state.mode === 'compare') {
      dom.missionText.textContent = 'So sánh lúc vào: 10 xe Quét thẻ nhanh vs 10 xe Thủ công';
      effects.setStage('compare');
      return;
    }
    if (state.mode === 'compare_exit') {
      dom.missionText.textContent = 'So sánh khi ra về: 10 xe Quét thẻ nhanh vs 10 xe Thủ công';
      effects.setStage('compare');
      return;
    }
    if (player.stage === 'enter') {
      dom.missionText.textContent =
        state.mode === 'smart'
          ? '1. Vào nhà xe (Làn trái: Quét thẻ nhanh • Làn phải: Thủ công)'
          : '1. Chạy vào Làn phải & dừng hẳn trước bảo vệ để kiểm tra vé';
    } else if (player.stage === 'park') {
      dom.missionText.textContent = '2. Chạy vào ô xanh dương dưới mái che để gửi xe';
    } else {
      dom.missionText.textContent =
        state.mode === 'smart'
          ? '3. Tan tầm! Quay xe ra Làn EXIT bên phải & bấm [E] quét ra'
          : '3. Tan tầm! Quay xe ra Làn EXIT & dừng trả vé bảo vệ';
    }
    effects.setStage(player.stage);
  }

  function resetPlayer() {
    player.pos.set(state.mode === 'smart' ? LANE_RFID_X : LANE_QR_X, 0, 21.0);
    player.heading = 0;
    player.speed = 0;
    player.steerAngle = 0;
    player.leanAngle = 0;
    player.stage = 'enter';
    player.rfidGranted = false;
    player.swipeActive = false;
    player.swipeProgress = 0;
    player.swipeGate = null;
    player.qrGranted = false;
    player.exitGranted = false;
    player.paperTimer = 0;
    player.paperActive = false;
    player.paperGate = null;
    player.stationEnterTime = null;
    player.stationRecorded = false;
    player.promptShown = false;
    if (playerMesh.swipePivot) playerMesh.swipePivot.visible = false;
    dom.ticketProgressBox.classList.add('hidden');
    setCardStatus('Sẵn sàng', 'ready');
    effects.hideQRScan();
    updateMissionUI();
  }

  // ======================================================
  // AI TRAFFIC POOL (Used ONLY in Mode 3: Compare!)
  // ======================================================
  const TOTAL_COMPARE_AI = COMPARE_PER_LANE * 2;
  const aiVehicles = [];

  for (let i = 0; i < TOTAL_COMPARE_AI; i++) {
    const mesh = createScooterInstance(models.scooter, true, i);
    mesh.root.visible = false;
    scene.add(mesh.root);
    aiVehicles.push({
      id: i,
      mesh,
      lane: i < COMPARE_PER_LANE ? 'rfid' : 'paper',
      x: i < COMPARE_PER_LANE ? LANE_RFID_X : LANE_QR_X,
      z: 10,
      speed: 0,
      maxSpeed: 7.0,
      state: 'approaching', // 'approaching' | 'scanning' | 'passing' | 'finished'
      scanTimer: 0,
      stationWaitTime: 0,
      enteredZone: false,
      passedRecorded: false,
      rfidTriggered: false,
    });
  }

  function startComparisonRun(isExit = false) {
    state.passedCount = 0;
    state.passTimes = [];
    state.cmpElapsed = 0;
    state.cmpRfidPassed = 0;
    state.cmpPaperPassed = 0;
    state.cmpRfidFinishTime = null;
    state.cmpPaperFinishTime = null;

    barrierRfid.forceRatio(0);
    barrierQr.forceRatio(0);
    barrierExit.forceRatio(0);

    dom.cmpConclusion.classList.add('hidden');
    dom.cmpRfidDone.textContent = 'Đang chạy...';
    dom.cmpPaperDone.textContent = 'Đang chạy...';

    const dirSign = isExit ? 1 : -1;
    const rotY = isExit ? Math.PI : 0;

    // Spawn 10 identical bikes on Lane 1 (Fast Scan) and 10 on Lane 2 (Manual Guard)
    for (let k = 0; k < COMPARE_PER_LANE; k++) {
      const startZ = isExit ? -10.5 - k * 4.2 : 10.5 + k * 4.2;

      const aiRfid = aiVehicles[k];
      aiRfid.lane = 'rfid';
      aiRfid.dir = dirSign;
      aiRfid.x = LANE_RFID_X;
      aiRfid.z = startZ;
      aiRfid.speed = 5.5;
      aiRfid.maxSpeed = 7.0;
      aiRfid.state = 'approaching';
      aiRfid.scanTimer = 0;
      aiRfid.stationWaitTime = 0;
      aiRfid.enteredZone = false;
      aiRfid.passedRecorded = false;
      aiRfid.rfidTriggered = false;
      aiRfid.mesh.root.position.set(aiRfid.x, 0, aiRfid.z);
      aiRfid.mesh.root.rotation.y = rotY;
      aiRfid.mesh.root.visible = true;

      const aiPaper = aiVehicles[COMPARE_PER_LANE + k];
      aiPaper.lane = 'paper';
      aiPaper.dir = dirSign;
      aiPaper.x = LANE_QR_X;
      aiPaper.z = startZ;
      aiPaper.speed = 5.5;
      aiPaper.maxSpeed = 7.0;
      aiPaper.state = 'approaching';
      aiPaper.scanTimer = 0;
      aiPaper.stationWaitTime = 0;
      aiPaper.enteredZone = false;
      aiPaper.passedRecorded = false;
      aiPaper.rfidTriggered = false;
      aiPaper.mesh.root.position.set(aiPaper.x, 0, aiPaper.z);
      aiPaper.mesh.root.rotation.y = rotY;
      aiPaper.mesh.root.visible = true;
    }

    showToast(
      '🏁',
      isExit
        ? 'So sánh khi ra về: 10 xe Quét thẻ nhanh vs 10 xe Thủ công!'
        : 'So sánh lúc vào: 10 xe Quét thẻ nhanh vs 10 xe Thủ công!',
      'normal',
      2.4
    );
  }

  // ======================================================
  // MODE & CAMERA SWITCHING
  // ======================================================
  function applyMode(mode /* 'smart' | 'paper' | 'compare' | 'compare_exit' */) {
    state.mode = mode;
    state.passedCount = 0;
    state.passTimes = [];

    const isCmp = mode === 'compare' || mode === 'compare_exit';

    dom.btnSmart.classList.toggle('active', mode === 'smart');
    dom.btnPaper.classList.toggle('active', mode === 'paper');
    dom.btnPaper.classList.toggle('paper-active', mode === 'paper');
    dom.btnCompare.classList.toggle('active', mode === 'compare');
    dom.btnCompare.classList.toggle('compare-active', mode === 'compare');
    dom.btnCompareExit.classList.toggle('active', mode === 'compare_exit');
    dom.btnCompareExit.classList.toggle('compare-active', mode === 'compare_exit');

    dom.compareHud.classList.toggle('hidden', !isCmp);
    dom.ticketProgressBox.classList.add('hidden');

    barrierRfid.forceRatio(0);
    barrierQr.forceRatio(0);
    barrierExit.forceRatio(0);

    // Default kiosk & attendant positions (entry side)
    kioskRfid.root.position.set(-4.15, 0.13, 2.0);
    kioskRfid.root.rotation.y = -0.25;
    attendantIn.root.position.set(3.82, 0.12, 1.65);
    attendantIn.root.rotation.y = 0;

    if (mode === 'smart') {
      aiVehicles.forEach((a) => (a.mesh.root.visible = false));
      playerMesh.root.visible = true;
      kioskRfid.root.visible = true;
      kioskQr.root.visible = true;
      kioskExit.root.visible = true;
      attendantIn.root.visible = false;
      attendantOut.root.visible = false;
      effects.setMode('smart');
      kioskRfid.setScreenState('ready_rfid');
      kioskQr.setScreenState('ready');
      kioskExit.setScreenState('ready');
      dom.laneHint.textContent = 'Mở Làn Quét thẻ nhanh • Chặn Làn Thủ công';
      state.cameraMode = 'follow';
      dom.camLabel.textContent = 'Góc nhìn thứ 3';
      resetPlayer();
      showToast('⚡', 'Chế độ 1: Quét thẻ nhanh (Làn Thủ công đã chặn)', 'normal', 2.2);
    } else if (mode === 'paper') {
      aiVehicles.forEach((a) => (a.mesh.root.visible = false));
      playerMesh.root.visible = true;
      kioskRfid.root.visible = false;
      kioskQr.root.visible = false;
      kioskExit.root.visible = false;
      attendantIn.root.visible = true;
      attendantOut.root.visible = true;
      effects.setMode('paper');
      dom.laneHint.textContent = 'Bảo vệ kiểm tra vé thủ công';
      state.cameraMode = 'follow';
      dom.camLabel.textContent = 'Góc nhìn thứ 3';
      resetPlayer();
      showToast('👮', 'Chế độ 2: Bảo vệ trực (Dừng hẳn xe trước bảo vệ để kiểm tra vé)', 'warn', 2.5);
    } else if (mode === 'compare') {
      playerMesh.root.visible = false;
      kioskRfid.root.visible = true;
      kioskQr.root.visible = false;
      kioskExit.root.visible = false;
      attendantIn.root.visible = true;
      attendantOut.root.visible = false;
      effects.setMode('compare');
      kioskRfid.setScreenState('ready_rfid');
      dom.laneHint.textContent = 'So sánh lúc vào: Quét thẻ nhanh vs Thủ công';
      state.cameraMode = 'overview';
      state.overviewYaw = 0.55;
      dom.camLabel.textContent = 'Toàn cảnh trên cao';
      updateMissionUI();
      startComparisonRun(false);
    } else {
      // Mode 4: compare_exit (10 exiting bikes per lane from garage toward outside!)
      playerMesh.root.visible = false;
      kioskRfid.root.visible = true;
      kioskRfid.root.position.set(-4.15, 0.13, -2.0);
      kioskRfid.root.rotation.y = Math.PI + 0.25;
      kioskQr.root.visible = false;
      kioskExit.root.visible = false;
      attendantIn.root.visible = true;
      attendantIn.root.position.set(3.82, 0.12, -1.65);
      attendantOut.root.visible = false;
      effects.setMode('compare_exit');
      kioskRfid.setScreenState('ready_rfid');
      dom.laneHint.textContent = 'So sánh khi ra về: Quét thẻ nhanh vs Thủ công';
      state.cameraMode = 'overview';
      state.overviewYaw = 2.55;
      dom.camLabel.textContent = 'Toàn cảnh trên cao';
      updateMissionUI();
      startComparisonRun(true);
    }
  }

  function toggleCamera() {
    state.cameraMode = state.cameraMode === 'follow' ? 'overview' : 'follow';
    dom.camLabel.textContent =
      state.cameraMode === 'follow' ? 'Góc nhìn thứ 3' : 'Toàn cảnh trên cao';
  }

  dom.btnSmart.addEventListener('click', () => {
    soundFX.unlock();
    applyMode('smart');
  });
  dom.btnPaper.addEventListener('click', () => {
    soundFX.unlock();
    applyMode('paper');
  });
  dom.btnCompare.addEventListener('click', () => {
    soundFX.unlock();
    applyMode('compare');
  });
  dom.btnCompareExit.addEventListener('click', () => {
    soundFX.unlock();
    applyMode('compare_exit');
  });
  dom.btnRerunCompare.addEventListener('click', () => {
    soundFX.unlock();
    if (state.mode === 'compare') startComparisonRun(false);
    else if (state.mode === 'compare_exit') startComparisonRun(true);
  });
  document.querySelectorAll('.speed-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundFX.unlock();
      state.simSpeed = Number(btn.dataset.speed) || 1;
      document.querySelectorAll('.speed-btn').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });
  dom.btnCamera.addEventListener('click', () => {
    soundFX.unlock();
    toggleCamera();
  });
  dom.btnReset.addEventListener('click', () => {
    soundFX.unlock();
    if (state.mode === 'compare') startComparisonRun(false);
    else if (state.mode === 'compare_exit') startComparisonRun(true);
    else resetPlayer();
  });
  dom.btnSound.addEventListener('click', () => {
    soundFX.setEnabled(!soundFX.enabled);
    dom.soundLabel.textContent = soundFX.enabled ? 'Bật' : 'Tắt';
    if (soundFX.enabled) soundFX.unlock();
  });

  // ======================================================
  // PEN / SCREEN ANNOTATION TOOL (RED STROKES + DELETE)
  // ======================================================
  const drawCtx = dom.drawCanvas.getContext('2d');
  const strokes = [];
  let currentStroke = null;
  let drawMode = false;

  function resizeDrawCanvas() {
    dom.drawCanvas.width = window.innerWidth;
    dom.drawCanvas.height = window.innerHeight;
    redrawStrokes();
  }

  function redrawStrokes() {
    drawCtx.clearRect(0, 0, dom.drawCanvas.width, dom.drawCanvas.height);
    drawCtx.strokeStyle = '#ef4444';
    drawCtx.lineWidth = 4;
    drawCtx.lineCap = 'round';
    drawCtx.lineJoin = 'round';
    for (const stroke of strokes) {
      if (stroke.length === 0) continue;
      drawCtx.beginPath();
      drawCtx.moveTo(stroke[0].x, stroke[0].y);
      if (stroke.length === 1) {
        drawCtx.lineTo(stroke[0].x + 0.1, stroke[0].y + 0.1);
      } else {
        for (let i = 1; i < stroke.length; i++) {
          drawCtx.lineTo(stroke[i].x, stroke[i].y);
        }
      }
      drawCtx.stroke();
    }
  }

  resizeDrawCanvas();

  dom.btnDraw.addEventListener('click', () => {
    drawMode = !drawMode;
    dom.drawCanvas.classList.toggle('active', drawMode);
    dom.btnDraw.classList.toggle('draw-active', drawMode);
    dom.drawLabel.textContent = drawMode ? 'Đang bật' : 'Tắt';
    if (drawMode) {
      showToast('✏️', 'Đã bật bút vẽ đỏ! Giữ chuột để vẽ • Nhấn Delete để xóa nét', 'warn', 2.4);
    }
  });

  dom.btnClearDraw.addEventListener('click', () => {
    if (strokes.length > 0) {
      strokes.length = 0;
      currentStroke = null;
      redrawStrokes();
      showToast('🗑️', 'Đã xóa hết toàn bộ nét vẽ!', 'normal', 1.5);
    }
  });

  dom.drawCanvas.addEventListener('pointerdown', (e) => {
    if (!drawMode || e.button !== 0) return;
    currentStroke = [{ x: e.clientX, y: e.clientY }];
    strokes.push(currentStroke);
    redrawStrokes();
  });

  window.addEventListener('pointermove', (e) => {
    if (!currentStroke) return;
    currentStroke.push({ x: e.clientX, y: e.clientY });
    redrawStrokes();
  });

  window.addEventListener('pointerup', () => {
    currentStroke = null;
  });

  // ======================================================
  // SWIPE ANIMATION (MODE 1)
  // ======================================================
  function startSwipeAnimation(gateType) {
    if (player.swipeActive) return;
    player.swipeActive = true;
    player.swipeProgress = 0;
    player.swipeGate = gateType;
    player.swipeDuration = gateType === 'rfid_in' ? 0.45 : 1.0;
    player.speed = 0;

    if (playerMesh.swipeCardMesh) {
      playerMesh.swipeCardMesh.material.color.setHex(0xf8fafc);
      playerMesh.swipeCardMesh.material.emissive.setHex(
        gateType === 'rfid_in' ? 0x22c55e : 0x38bdf8
      );
    }
  }

  // ======================================================
  // INPUT EVENTS
  // ======================================================
  window.addEventListener('keydown', (e) => {
    soundFX.unlock();
    const code = e.code;
    keys[code] = true;

    if (code === 'Delete' && !e.repeat) {
      if (strokes.length > 0) {
        strokes.pop();
        redrawStrokes();
      }
    }
    if (code === 'KeyC' && !e.repeat) toggleCamera();
    if (code === 'KeyR' && !e.repeat) {
      if (state.mode === 'compare') startComparisonRun(false);
      else if (state.mode === 'compare_exit') startComparisonRun(true);
      else resetPlayer();
    }

    if (code === 'KeyE' && !e.repeat && state.mode === 'smart') {
      const inRfidZone =
        player.pos.x < -0.35 &&
        player.pos.x > -3.65 &&
        player.pos.z >= 1.0 &&
        player.pos.z <= 5.5;
      const inQrZone =
        player.pos.x > 0.35 &&
        player.pos.x < 3.65 &&
        player.pos.z >= 0.45 &&
        player.pos.z <= 3.1;
      const inExitZone =
        player.stage === 'exit' &&
        player.pos.x > 4.65 &&
        player.pos.x < 7.9 &&
        player.pos.z <= -0.45 &&
        player.pos.z >= -3.2;

      if (inRfidZone && !player.rfidGranted) {
        startSwipeAnimation('rfid_in');
      } else if (inQrZone && !player.qrGranted) {
        startSwipeAnimation('qr_in');
      } else if (inExitZone && !player.exitGranted) {
        startSwipeAnimation('exit_out');
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  canvas.addEventListener('mousedown', (e) => {
    soundFX.unlock();
    state.isDragging = true;
    state.lastMouseX = e.clientX;
    state.lastMouseY = e.clientY;
  });
  window.addEventListener('mouseup', () => {
    state.isDragging = false;
  });
  window.addEventListener('mousemove', (e) => {
    if (!state.isDragging) return;
    const dx = e.clientX - state.lastMouseX;
    const dy = e.clientY - state.lastMouseY;
    state.lastMouseX = e.clientX;
    state.lastMouseY = e.clientY;
    if (state.cameraMode === 'follow') {
      state.camYawOffset -= dx * 0.006;
      state.camPitch = Math.max(0.12, Math.min(1.05, state.camPitch + dy * 0.005));
    } else {
      state.overviewYaw -= dx * 0.006;
      state.overviewPitch = Math.max(0.25, Math.min(1.3, state.overviewPitch + dy * 0.005));
    }
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (state.cameraMode === 'follow') {
        state.camDistance = Math.max(3.5, Math.min(14.0, state.camDistance + e.deltaY * 0.005));
      } else {
        state.overviewDist = Math.max(12.0, Math.min(48.0, state.overviewDist + e.deltaY * 0.015));
      }
    },
    { passive: true }
  );

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    resizeDrawCanvas();
  });

  applyMode('smart');
  dom.loadingOverlay.classList.add('done');

  // ======================================================
  // 6. SIMULATION LOOP
  // ======================================================
  let lastTime = performance.now();
  let rfidScreenCooldown = 0;
  let qrScreenCooldown = 0;
  let exitScreenCooldown = 0;

  function updatePlayer(dt, elapsed) {
    if (state.mode === 'compare' || state.mode === 'compare_exit') return;

    if (player.swipeActive) {
      player.speed *= Math.max(0, 1 - dt * 10);
      player.swipeProgress += dt / player.swipeDuration;

      const p = Math.min(1, player.swipeProgress);
      const targetKiosk =
        player.swipeGate === 'rfid_in'
          ? kioskRfid
          : player.swipeGate === 'exit_out'
            ? kioskExit
            : kioskQr;

      if (playerMesh.swipePivot) {
        playerMesh.swipePivot.visible = true;
        let reach = 0;
        let sweep = 0;
        if (p < 0.35) reach = p / 0.35;
        else if (p < 0.75) {
          reach = 1.0;
          sweep = Math.sin(((p - 0.35) / 0.4) * Math.PI);
        } else {
          reach = 1.0 - (p - 0.75) / 0.25;
        }
        const smoothReach = reach * reach * (3 - 2 * reach);
        const dirToKiosk = new THREE.Vector2(
          targetKiosk.root.position.x - player.pos.x,
          targetKiosk.root.position.z - player.pos.z
        );
        const worldAngle = Math.atan2(-dirToKiosk.x, -dirToKiosk.y);
        let relYaw = worldAngle - player.heading;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;

        playerMesh.swipePivot.rotation.y = relYaw * smoothReach - sweep * 0.26;
        playerMesh.swipePivot.rotation.x = smoothReach * 0.15 - sweep * 0.32;
      }

      targetKiosk.setScreenState('scanning');
      effects.showQRScan(player.pos, targetKiosk.root.position, elapsed);

      const pct = Math.min(100, Math.round(p * 100));
      setCardStatus(`Đang quét (${pct}%)`, 'scanning');

      if (p >= 1.0) {
        player.swipeActive = false;
        effects.hideQRScan();
        if (playerMesh.swipePivot) playerMesh.swipePivot.visible = false;
        targetKiosk.setScreenState('rfid_success');

        if (player.swipeGate === 'rfid_in') {
          player.rfidGranted = true;
          rfidScreenCooldown = 2.0;
          soundFX.playBeepRFID();
          effects.spawnRFIDWave(kioskRfid.root.position);
          showToast('📡', 'Đã quét thẻ nhanh! Barie Làn 1 đang mở...', 'normal', 1.8);
        } else if (player.swipeGate === 'qr_in') {
          player.qrGranted = true;
          qrScreenCooldown = 2.0;
          soundFX.playBeepQR();
          showToast('🎫', 'Quét xong! Barie Làn Thủ công đang mở...', 'normal', 1.8);
        } else {
          player.exitGranted = true;
          exitScreenCooldown = 2.0;
          soundFX.playBeepQR();
          showToast('🎉', 'Quét xong! Barie Cổng Ra đang mở, mời bạn ra về!', 'normal', 2.0);
        }
        setCardStatus('Barie Mở', 'open');
      }
    } else {
      const accelInput =
        (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) -
        (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const steerInput =
        (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) -
        (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);

      const maxFwd = 9.5;
      const maxRev = -3.4;

      if (accelInput > 0) {
        player.speed += 9.5 * dt;
      } else if (accelInput < 0) {
        if (player.speed > 0.2) player.speed -= 16.0 * dt;
        else player.speed -= 5.2 * dt;
      } else {
        const drag = Math.min(Math.abs(player.speed), 4.2 * dt);
        player.speed -= Math.sign(player.speed) * drag;
      }
      player.speed = Math.max(maxRev, Math.min(maxFwd, player.speed));

      const targetSteer = steerInput * 0.85;
      player.steerAngle += (targetSteer - player.steerAngle) * Math.min(1, dt * 8.0);
      const speedFactor = Math.min(1, Math.abs(player.speed) / 2.2);
      const turnDir = player.speed >= -0.05 ? 1 : -1;
      player.heading += player.steerAngle * 2.2 * speedFactor * turnDir * dt;

      const targetLean = player.steerAngle * 0.24 * speedFactor;
      player.leanAngle += (targetLean - player.leanAngle) * Math.min(1, dt * 8.0);

      const forwardX = -Math.sin(player.heading);
      const forwardZ = -Math.cos(player.heading);
      player.pos.x += forwardX * player.speed * dt;
      player.pos.z += forwardZ * player.speed * dt;
    }

    if (player.bumpCooldown > 0) player.bumpCooldown -= dt;
    const hitStatic = resolveObstacleCollisions(player.pos);
    if (hitStatic && Math.abs(player.speed) > 1.5) {
      player.speed *= 0.35;
      if (player.bumpCooldown <= 0) {
        soundFX.playBump();
        player.bumpCooldown = 0.45;
      }
    }

    // Barrier collisions
    if (Math.abs(player.pos.z - BARRIER_Z) < 0.55) {
      const inLane1 = player.pos.x < -0.35 && player.pos.x > -3.65;
      const inLane2 = player.pos.x > 0.35 && player.pos.x < 3.65;
      const inLane3 = player.pos.x > 4.65 && player.pos.x < 7.9;

      if (inLane1 && barrierRfid.openRatio < 0.72) {
        player.pos.z = player.pos.z >= BARRIER_Z ? 0.56 : -0.56;
        if (Math.abs(player.speed) > 0.8 && player.bumpCooldown <= 0) {
          soundFX.playBump();
          kioskRfid.setScreenState('error');
          rfidScreenCooldown = 0.8;
          setCardStatus('Barie Đóng!', 'blocked');
          showToast('⛔', 'Barie Làn 1 đang đóng! Nhấn [E] trong vùng xanh', 'danger', 1.5);
          player.bumpCooldown = 0.6;
        }
        player.speed = 0;
      } else if (inLane2 && barrierQr.openRatio < 0.72) {
        player.pos.z = player.pos.z >= BARRIER_Z ? 0.56 : -0.56;
        if (Math.abs(player.speed) > 0.8 && player.bumpCooldown <= 0) {
          soundFX.playBump();
          if (state.mode === 'smart') {
            kioskQr.setScreenState('error');
            qrScreenCooldown = 0.8;
          }
          setCardStatus('Barie Đóng!', 'blocked');
          showToast(
            '⛔',
            state.mode === 'smart'
              ? 'Dừng lại và nhấn phím [E] để quét thẻ!'
              : 'Dừng hẳn xe trước bảo vệ để nhận/kiểm tra vé!',
            'danger',
            1.8
          );
          player.bumpCooldown = 0.6;
        }
        player.speed = 0;
      } else if (inLane3 && barrierExit.openRatio < 0.72) {
        player.pos.z = player.pos.z <= BARRIER_Z ? -0.56 : 0.56;
        if (Math.abs(player.speed) > 0.8 && player.bumpCooldown <= 0) {
          soundFX.playBump();
          if (state.mode === 'smart') {
            kioskExit.setScreenState('error');
            exitScreenCooldown = 0.8;
          }
          setCardStatus('Barie Đóng!', 'blocked');
          showToast(
            '⛔',
            state.mode === 'smart'
              ? 'Cổng Ra đang đóng! Nhấn [E] để quét thẻ ra về'
              : 'Dừng hẳn xe trước bảo vệ để trả vé giấy!',
            'danger',
            1.8
          );
          player.bumpCooldown = 0.6;
        }
        player.speed = 0;
      }
    }

    // Stages: Enter -> Park -> Exit
    if (player.stage === 'enter' && player.pos.z < -4.0) {
      player.stage = 'park';
      updateMissionUI();
      showToast('🅿️', 'Đã vào nhà xe! Hãy lái vào ô xanh phát sáng để gửi xe', 'normal', 2.4);
    }

    if (player.stage === 'park') {
      const inAnySpot = effects.parkingSpots.some(
        (sp) => Math.abs(player.pos.x - sp.x) < 1.9 && Math.abs(player.pos.z - sp.z) < 1.1
      );
      if (inAnySpot && Math.abs(player.speed) < 3.5) {
        player.stage = 'exit';
        player.stationEnterTime = null;
        player.stationRecorded = false;
        soundFX.playBeepRFID();
        updateMissionUI();
        showToast('🎒', 'Đã gửi xe! Quay đầu xe chạy ra Làn EXIT bên phải!', 'normal', 3.0);
      }
    }

    if (player.stage === 'exit' && player.pos.x > 4.5 && player.pos.z > 14.0) {
      state.roundTrips += 1;
      showToast('🏆', `Hoàn thành lượt Vào & Ra #${state.roundTrips}!`, 'normal', 2.6);
      resetPlayer();
      return;
    }

    // Station Timing for Player
    if (player.stage === 'enter') {
      if (player.pos.z <= 12.0 && player.pos.z > 0 && player.stationEnterTime === null) {
        player.stationEnterTime = elapsed;
      }
      if (player.pos.z <= -0.6 && player.stationEnterTime !== null && !player.stationRecorded) {
        recordVehiclePass(elapsed - player.stationEnterTime);
        player.stationRecorded = true;
      }
    } else if (player.stage === 'exit' && player.pos.x > 4.5) {
      if (player.pos.z >= -10.0 && player.pos.z < 0 && player.stationEnterTime === null) {
        player.stationEnterTime = elapsed;
      }
      if (player.pos.z >= 0.6 && player.stationEnterTime !== null && !player.stationRecorded) {
        recordVehiclePass(elapsed - player.stationEnterTime);
        player.stationRecorded = true;
      }
    }

    // ---- MODE 1: Smart Kiosk Prompts ----
    if (state.mode === 'smart' && !player.swipeActive) {
      const inRfidZone =
        player.pos.x < -0.35 &&
        player.pos.x > -3.65 &&
        player.pos.z >= 1.0 &&
        player.pos.z <= 5.5;
      const inQrZone =
        player.pos.x > 0.35 &&
        player.pos.x < 3.65 &&
        player.pos.z >= 0.45 &&
        player.pos.z <= 3.1;
      const inExitZone =
        player.stage === 'exit' &&
        player.pos.x > 4.65 &&
        player.pos.x < 7.9 &&
        player.pos.z <= -0.45 &&
        player.pos.z >= -3.2;

      if (inRfidZone && !player.rfidGranted) {
        setCardStatus('Nhấn [E] quét nhanh', 'scanning');
        if (!player.promptShown) {
          player.promptShown = true;
          showToast('📡', 'Làn Quét thẻ nhanh! Nhấn [E] để quét thẻ', 'normal', 2.0);
        }
      } else if (inQrZone && !player.qrGranted) {
        setCardStatus('Nhấn [E] thủ công', 'scanning');
        if (!player.promptShown) {
          player.promptShown = true;
          showToast('🎫', 'Làn Thủ công! Nhấn [E] để quét thẻ mở cổng', 'warn', 2.2);
        }
      } else if (inExitZone && !player.exitGranted) {
        setCardStatus('Nhấn [E] quét ra', 'scanning');
        if (!player.promptShown) {
          player.promptShown = true;
          showToast('💳', 'Cổng Ra! Nhấn [E] để quét thẻ ra về', 'warn', 2.2);
        }
      } else {
        player.promptShown = false;
      }
    }

    // ---- MODE 2: Security Attendant Manual Paper Ticket (4.0s stop required!) ----
    if (state.mode === 'paper') {
      const inQrZone =
        player.pos.x > 0.35 &&
        player.pos.x < 3.65 &&
        player.pos.z >= 0.45 &&
        player.pos.z <= 3.2;
      const inExitZone =
        player.stage === 'exit' &&
        player.pos.x > 4.65 &&
        player.pos.x < 7.9 &&
        player.pos.z <= -0.45 &&
        player.pos.z >= -3.2;

      if (inQrZone && !player.qrGranted) {
        if (Math.abs(player.speed) < 0.75) {
          if (!player.paperActive) {
            player.paperActive = true;
            player.paperGate = 'qr_in';
            soundFX.playPaperTicket();
          }
          player.paperTimer += dt;
          attendantIn.setHandingTicket(true, dt);
          dom.ticketProgressBox.classList.remove('hidden');
          const pct = Math.min(100, (player.paperTimer / PAPER_WAIT_SEC) * 100);
          dom.tpFill.style.width = `${pct}%`;
          dom.tpTime.textContent = `${Math.round(pct)}%`;
          setCardStatus(`Kiểm tra vé (${Math.round(pct)}%)`, 'scanning');

          if (player.paperTimer >= PAPER_WAIT_SEC) {
            player.qrGranted = true;
            player.paperActive = false;
            player.paperTimer = 0;
            dom.ticketProgressBox.classList.add('hidden');
            attendantIn.setHandingTicket(false, dt);
            soundFX.playBeepQR();
            setCardStatus('Barie Mở', 'open');
            showToast('🎫', 'Bảo vệ đã giao vé giấy! Mời chạy qua trạm', 'warn', 2.0);
          }
        } else {
          attendantIn.setHandingTicket(false, dt);
          dom.ticketProgressBox.classList.add('hidden');
          setCardStatus('Dừng hẳn xe!', 'blocked');
          if (!player.promptShown) {
            player.promptShown = true;
            showToast('🛑', 'Hãy giảm tốc & dừng hẳn xe trước mặt bảo vệ!', 'warn', 2.0);
          }
        }
      } else if (inExitZone && !player.exitGranted) {
        if (Math.abs(player.speed) < 0.75) {
          if (!player.paperActive) {
            player.paperActive = true;
            player.paperGate = 'exit_out';
            soundFX.playPaperTicket();
          }
          player.paperTimer += dt;
          attendantOut.setHandingTicket(true, dt);
          dom.ticketProgressBox.classList.remove('hidden');
          const pct = Math.min(100, (player.paperTimer / PAPER_WAIT_SEC) * 100);
          dom.tpFill.style.width = `${pct}%`;
          dom.tpTime.textContent = `${Math.round(pct)}%`;
          setCardStatus(`Kiểm tra vé (${Math.round(pct)}%)`, 'scanning');

          if (player.paperTimer >= PAPER_WAIT_SEC) {
            player.exitGranted = true;
            player.paperActive = false;
            player.paperTimer = 0;
            dom.ticketProgressBox.classList.add('hidden');
            attendantOut.setHandingTicket(false, dt);
            soundFX.playBeepQR();
            setCardStatus('Barie Mở', 'open');
            showToast('🎫', 'Đã kiểm tra vé xong! Mời bạn ra về', 'warn', 2.0);
          }
        } else {
          attendantOut.setHandingTicket(false, dt);
          dom.ticketProgressBox.classList.add('hidden');
          setCardStatus('Dừng hẳn xe!', 'blocked');
        }
      } else {
        player.paperActive = false;
        player.paperTimer = 0;
        player.promptShown = false;
        attendantIn.setHandingTicket(false, dt);
        attendantOut.setHandingTicket(false, dt);
        dom.ticketProgressBox.classList.add('hidden');
      }
    }

    if (player.rfidGranted && player.pos.z < -3.0) {
      player.rfidGranted = false;
      setCardStatus('Sẵn sàng', 'ready');
    }
    if (player.qrGranted && player.pos.z < -3.0) {
      player.qrGranted = false;
      setCardStatus('Sẵn sàng', 'ready');
    }
    if (player.exitGranted && player.pos.z > 3.0) {
      player.exitGranted = false;
      setCardStatus('Sẵn sàng', 'ready');
    }

    playerMesh.root.position.copy(player.pos);
    playerMesh.root.rotation.y = player.heading;
    playerMesh.leanGroup.rotation.z = player.leanAngle;
    const wheelDelta = (player.speed * dt) / WHEEL_RADIUS;
    if (playerMesh.wheelFront) playerMesh.wheelFront.rotation.x -= wheelDelta;
    if (playerMesh.wheelRear) playerMesh.wheelRear.rotation.x -= wheelDelta;
  }

  function updateComparisonAI(dt) {
    if (state.mode !== 'compare' && state.mode !== 'compare_exit') return;
    const isExit = state.mode === 'compare_exit';
    const dir = isExit ? 1 : -1;

    const bothDone =
      state.cmpRfidFinishTime !== null && state.cmpPaperFinishTime !== null;
    if (!bothDone) {
      state.cmpElapsed += dt;
    }

    let attendantHanding = false;

    for (const ai of aiVehicles) {
      if (ai.state === 'finished') continue;

      // Safe spacing in same lane along travel direction
      let minDistAhead = 999;
      for (const other of aiVehicles) {
        if (other.id === ai.id || other.lane !== ai.lane || other.state === 'finished') continue;
        const d = (other.z - ai.z) * dir;
        if (d > 0 && d < minDistAhead) minDistAhead = d;
      }

      let desiredSpeed = ai.maxSpeed;
      if (minDistAhead < 2.6) desiredSpeed = 0;
      else if (minDistAhead < 4.5) {
        desiredSpeed = Math.min(desiredSpeed, ((minDistAhead - 2.6) / 1.9) * ai.maxSpeed);
      }

      const distToGate = -ai.z * dir; // positive while approaching gate at Z=0

      if (distToGate <= 12.0 && distToGate > 0 && !ai.enteredZone) {
        ai.enteredZone = true;
        ai.stationWaitTime = 0;
      }
      if (ai.enteredZone && !ai.passedRecorded) ai.stationWaitTime += dt;

      if (ai.lane === 'rfid') {
        const gateBusy = aiVehicles.some(
          (o) =>
            o.id !== ai.id &&
            o.lane === 'rfid' &&
            o.state === 'passing' &&
            o.z * dir <= 1.2
        );
        if (
          ai.state === 'approaching' &&
          distToGate <= 2.6 &&
          distToGate >= 0.1 &&
          !gateBusy
        ) {
          ai.state = 'scanning';
          ai.scanTimer = 0;
          kioskRfid.setScreenState('scanning');
          rfidScreenCooldown = 0.85;
        }
        if (ai.state === 'scanning') {
          desiredSpeed = 0;
          ai.scanTimer += dt;
          if (ai.scanTimer >= 0.85) {
            ai.state = 'passing';
            ai.rfidTriggered = true;
            effects.spawnRFIDWave(kioskRfid.root.position);
            kioskRfid.setScreenState('rfid_success');
            rfidScreenCooldown = 0.7;
          }
        }
        if (distToGate <= 1.4 && distToGate > 0.1 && (barrierRfid.openRatio < 0.72 || ai.state !== 'passing')) {
          desiredSpeed = 0;
        }
      } else {
        if (ai.state === 'approaching' && distToGate <= 2.6 && distToGate >= 0.1) {
          ai.state = 'scanning';
          ai.scanTimer = 0;
        }
        if (ai.state === 'scanning') {
          desiredSpeed = 0;
          attendantHanding = true;
          ai.scanTimer += dt;
          if (ai.scanTimer >= PAPER_WAIT_SEC) {
            ai.state = 'passing';
          }
        }
        if (distToGate <= 1.3 && distToGate > 0.2 && barrierQr.openRatio < 0.72 && ai.state !== 'passing') {
          desiredSpeed = 0;
        }
      }

      const rate = desiredSpeed < ai.speed ? 11.0 : 5.5;
      ai.speed += (desiredSpeed - ai.speed) * Math.min(1, dt * rate);
      ai.z += dir * ai.speed * dt;

      // Crossed barrier!
      if (ai.z * dir >= 0.6 && !ai.passedRecorded) {
        ai.passedRecorded = true;
        recordVehiclePass(ai.stationWaitTime);
        if (ai.lane === 'rfid') {
          state.cmpRfidPassed += 1;
          if (state.cmpRfidPassed === COMPARE_PER_LANE && state.cmpRfidFinishTime === null) {
            state.cmpRfidFinishTime = state.cmpElapsed;
            soundFX.playBeepRFID();
            dom.cmpRfidDone.textContent = `${state.cmpRfidFinishTime.toFixed(1)}s`;
            dom.cmpConclusion.classList.remove('hidden');
            dom.cmpConclusion.textContent = `⚡ Làn Quét thẻ nhanh đã giải phóng xong 10/10 xe trong ${state.cmpRfidFinishTime.toFixed(1)}s! (Làn Thủ công vẫn đang xếp hàng...)`;
          }
        } else {
          state.cmpPaperPassed += 1;
          if (state.cmpPaperPassed === COMPARE_PER_LANE && state.cmpPaperFinishTime === null) {
            state.cmpPaperFinishTime = state.cmpElapsed;
            dom.cmpPaperDone.textContent = `${state.cmpPaperFinishTime.toFixed(1)}s`;
            if (state.cmpRfidFinishTime !== null) {
              const diff = (state.cmpPaperFinishTime - state.cmpRfidFinishTime).toFixed(1);
              const pct = Math.round(
                ((state.cmpPaperFinishTime - state.cmpRfidFinishTime) / state.cmpPaperFinishTime) * 100
              );
              dom.cmpConclusion.classList.remove('hidden');
              dom.cmpConclusion.textContent = `🏆 Kết luận: Làn Quét thẻ nhanh nhanh hơn ${diff} giây — Giảm ${pct}% thời gian chờ, không ùn tắc!`;
            }
          }
        }
      }

      if (ai.z * dir > 21.5) {
        ai.state = 'finished';
        ai.mesh.root.visible = false;
      }

      ai.mesh.root.position.set(ai.x, 0, ai.z);
      const wDelta = (ai.speed * dt) / WHEEL_RADIUS;
      if (ai.mesh.wheelFront) ai.mesh.wheelFront.rotation.x -= wDelta;
      if (ai.mesh.wheelRear) ai.mesh.wheelRear.rotation.x -= wDelta;
    }

    attendantIn.setHandingTicket(attendantHanding, dt);
  }

  function updateBarriers(dt) {
    let openLane1 = false;
    let openLane2 = false;
    let openLane3 = false;

    if (state.mode === 'compare' || state.mode === 'compare_exit') {
      const dir = state.mode === 'compare_exit' ? 1 : -1;
      for (const ai of aiVehicles) {
        if (ai.state === 'finished') continue;
        const posAlong = ai.z * dir;
        if (ai.lane === 'rfid' && ai.state === 'passing' && posAlong >= -3.0 && posAlong <= 1.0) {
          openLane1 = true;
        }
        if (ai.lane === 'paper' && ai.state === 'passing' && posAlong >= -3.0 && posAlong <= 1.0) {
          openLane2 = true;
        }
      }
    } else {
      if (state.mode === 'smart' && player.rfidGranted && player.pos.x < -0.2 && player.pos.z <= 5.5 && player.pos.z >= -3.0) {
        openLane1 = true;
      }
      if (player.qrGranted && player.pos.x > 0.2 && player.pos.x < 3.8 && player.pos.z <= 3.5 && player.pos.z >= -3.0) {
        openLane2 = true;
      }
      if (player.exitGranted && player.pos.x > 4.5 && player.pos.z >= -3.5 && player.pos.z <= 3.0) {
        openLane3 = true;
      }
    }

    barrierRfid.setTargetOpen(openLane1, dt);
    barrierQr.setTargetOpen(openLane2, dt);
    barrierExit.setTargetOpen(openLane3, dt);

    if (rfidScreenCooldown > 0 && (rfidScreenCooldown -= dt) <= 0) {
      kioskRfid.setScreenState('ready_rfid');
    }
    if (qrScreenCooldown > 0 && (qrScreenCooldown -= dt) <= 0) {
      kioskQr.setScreenState('ready');
    }
    if (exitScreenCooldown > 0 && (exitScreenCooldown -= dt) <= 0) {
      kioskExit.setScreenState('ready');
    }
  }

  function updateCamera(dt) {
    const isCmp = state.mode === 'compare' || state.mode === 'compare_exit';
    if (state.cameraMode === 'follow' && !isCmp) {
      const totalYaw = player.heading + state.camYawOffset;
      const horizDist = Math.cos(state.camPitch) * state.camDistance;
      const vertDist = Math.sin(state.camPitch) * state.camDistance + 1.1;

      const targetCamPos = new THREE.Vector3(
        player.pos.x + Math.sin(totalYaw) * horizDist,
        player.pos.y + vertDist,
        player.pos.z + Math.cos(totalYaw) * horizDist
      );
      camera.position.lerp(targetCamPos, Math.min(1, dt * 8.5));
      camera.lookAt(player.pos.x, player.pos.y + 1.05, player.pos.z);
    } else {
      const centerZ = state.mode === 'compare_exit' ? -4.0 : 4.0;
      const center = new THREE.Vector3(0.0, 0.5, centerZ);
      const horiz = Math.cos(state.overviewPitch) * state.overviewDist;
      const vert = Math.sin(state.overviewPitch) * state.overviewDist;
      const targetPos = new THREE.Vector3(
        center.x + Math.sin(state.overviewYaw) * horiz,
        center.y + vert,
        center.z + Math.cos(state.overviewYaw) * horiz
      );
      camera.position.lerp(targetPos, Math.min(1, dt * 6.0));
      camera.lookAt(center);
    }
  }

  function updateHUD(dt) {
    const isCmp = state.mode === 'compare' || state.mode === 'compare_exit';
    dom.statSpeed.textContent = isCmp ? '0' : Math.round(Math.abs(player.speed) * 3.6);

    let waiting = 0;
    let rfidWait = 0;
    let paperWait = 0;

    if (isCmp) {
      const dir = state.mode === 'compare_exit' ? 1 : -1;
      for (const ai of aiVehicles) {
        if (ai.state === 'finished') continue;
        if (ai.z * dir < -0.3 && ai.speed < 1.8) {
          waiting += 1;
          if (ai.lane === 'rfid') rfidWait += 1;
          else paperWait += 1;
        }
      }
      dom.cmpClock.textContent = `${state.cmpElapsed.toFixed(1)}s`;
      dom.cmpRfidPassed.textContent = `${state.cmpRfidPassed} / ${COMPARE_PER_LANE} xe`;
      dom.cmpRfidWait.textContent = `${rfidWait} xe`;
      dom.cmpPaperPassed.textContent = `${state.cmpPaperPassed} / ${COMPARE_PER_LANE} xe`;
      dom.cmpPaperWait.textContent = `${paperWait} xe`;
      setCardStatus('So sánh 2 làn', 'open');
    } else if (
      ((player.stage === 'enter' && player.pos.z > 0.3 && player.pos.z < 26.0) ||
        (player.stage === 'exit' && player.pos.x > 4.5 && player.pos.z < -0.3)) &&
      Math.abs(player.speed) < 1.0
    ) {
      waiting = 1;
    }

    dom.statWaiting.textContent = waiting;
    dom.statPassed.textContent = state.passedCount;

    if (state.passTimes.length > 0) {
      const avg = state.passTimes.reduce((a, b) => a + b, 0) / state.passTimes.length;
      dom.statAvgTime.textContent = avg.toFixed(1);
    } else {
      dom.statAvgTime.textContent = '0.0';
    }

    const pct = Math.min(100, Math.round((waiting / 7) * 100));
    dom.congestionFill.style.width = `${Math.max(6, pct)}%`;
    if (waiting <= 1) {
      dom.congestionFill.style.background = '#22c55e';
      dom.congestionText.textContent = 'Thông thoáng';
      dom.congestionText.className = 'cong-ok';
    } else if (waiting <= 3) {
      dom.congestionFill.style.background = '#f59e0b';
      dom.congestionText.textContent = 'Đông nhẹ';
      dom.congestionText.className = 'cong-med';
    } else {
      dom.congestionFill.style.background = '#ef4444';
      dom.congestionText.textContent = 'Ùn tắc kéo dài!';
      dom.congestionText.className = 'cong-high';
    }

    if (state.toastTimer > 0) {
      state.toastTimer -= dt;
      if (state.toastTimer <= 0) {
        dom.toastBanner.classList.add('hidden');
      }
    }
  }

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastTime) * 0.001);
    lastTime = now;
    const elapsed = now * 0.001;

    const isCmp = state.mode === 'compare' || state.mode === 'compare_exit';
    if (isCmp) {
      const totalSimDt = dt * state.simSpeed;
      const steps = Math.max(1, Math.ceil(totalSimDt / 0.035));
      const subDt = totalSimDt / steps;
      for (let s = 0; s < steps; s++) {
        updateComparisonAI(subDt);
        updateBarriers(subDt);
      }
    } else {
      updatePlayer(dt, elapsed);
      updateBarriers(dt);
    }

    skyDome.update(elapsed);
    effects.update(dt, elapsed);
    updateCamera(dt);
    updateHUD(dt);

    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

init().catch((err) => {
  console.error('Lỗi khởi tạo mô phỏng:', err);
  dom.loadingProgress.textContent = `Lỗi tải mô hình: ${err.message}`;
});
