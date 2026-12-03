import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { randomRoomCode, randomSeedString } from './rng.js';
import { generateStage, resolveStageConfig, wrapAngle } from './stage.js';
import { buildStageWorld } from './world.js';
import { createRallyCar } from './car.js';
import { createCarPhysics } from './physics.js';
import { createWindshieldEffect } from './windshield.js';
import { createAudioEngine } from './audio.js';
import { createNetworkSession } from './network.js';
import { createDriverUI } from './driverUI.js';
import { createNavigatorUI } from './navigatorUI.js';
import { createAiDriver } from './aiDriver.js';
import { createVoicePaceNotes } from './voiceNotes.js';
import { createReplaySystem } from './replay.js';
import { getLang, onLangChange, setLang, t } from './i18n.js';

// =========================================================
// CORE THREE.JS RENDERER & SCENE
// =========================================================
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;

const scene = new THREE.Scene();
// Crisp procedural environment reflections so rally car paint & glass look bright and vivid!
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 1.15;
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.15, 520);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const windshield = createWindshieldEffect(document.getElementById('windshield-canvas'));
const audio = createAudioEngine();
const voiceNotes = createVoicePaceNotes();
const replay = createReplaySystem();

// =========================================================
// APP STATE
// =========================================================
let mode = 'lobby'; // 'lobby' | 'playing' | 'replay'
let seatChoice = 'driver'; // Lobby seat choice: 'driver' | 'navigator'
let selectedRole = 'driver'; // Active in-game role: 'driver' | 'navigator' | 'solo' | 'solo-nav'
let invitedRoomCode = ''; // Non-empty when opened via ?room=XXXX invite link
let selectedTheme = 'random'; // 'forest' | 'desert' | 'snow' | 'random'
let selectedWeather = 'random'; // 'clear' | 'fog' | 'rain' | 'random'
let selectedTimeOfDay = 'random'; // 'day' | 'sunset' | 'night' | 'random'
let selectedGroupB = false;
let selectedSeed = randomSeedString('rally');
let resolvedConfig = resolveStageConfig({ seed: selectedSeed, theme: selectedTheme, weather: selectedWeather, timeOfDay: selectedTimeOfDay, groupB: selectedGroupB });
let selectedNotebookMode = 'newbie'; // 'newbie' | 'hardcore'
let bgReplayTimer = null;
let bgReplayActive = false;
let hostRoomCode = randomRoomCode();

let stage = null;
let world = null;
let car = null;
let physics = null;
let aiDriver = null;
let net = null;

// Remote state interpolation target for Navigator passenger view
let remoteTarget = null;
let navState = null;

let cameraMode = 'cockpit'; // 'cockpit' | 'hood' | 'chase' | 'passenger'
const smoothCam = { init: false, x: 0, y: 0, z: 0 };
let codriverAssists = 0;
let countdownTimer = null;
let lastSyncSend = 0;
let finishedHandled = false;

// =========================================================
// DOM REFERENCES
// =========================================================
const els = {
  lobbyScreen: document.getElementById('lobby-screen'),
  stageConfigSection: document.getElementById('stage-config-section'),
  notebookModeSection: document.getElementById('notebook-mode-section'),
  invitedBanner: document.getElementById('invited-banner'),
  invitedBannerText: document.getElementById('invited-banner-text'),
  clearInviteBtn: document.getElementById('clear-invite-btn'),
  joinCodeInput: document.getElementById('join-code-input'),
  seedInput: document.getElementById('seed-input'),
  randomSeedBtn: document.getElementById('random-seed-btn'),
  randomAllBtn: document.getElementById('random-all-btn'),
  groupBCheck: document.getElementById('group-b-checkbox'),
  enableVoiceCheck: document.getElementById('enable-voice-checkbox'),
  lobbyStatus: document.getElementById('lobby-status'),
  startBtn: document.getElementById('start-btn'),

  topBar: document.getElementById('top-bar'),
  leaveBtn: document.getElementById('leave-btn'),
  roomPill: document.getElementById('room-pill'),
  connDot: document.getElementById('conn-dot'),
  connLabel: document.getElementById('conn-label'),
  shareIngameBtn: document.getElementById('share-ingame-btn'),
  stageTimer: document.getElementById('stage-timer'),
  stageProgressFill: document.getElementById('stage-progress-fill'),
  voiceBtn: document.getElementById('voice-btn'),
  voiceIcon: document.getElementById('voice-icon'),
  voiceLabel: document.getElementById('voice-label'),
  solocardsBtn: document.getElementById('solocards-btn'),
  voicenotesBtn: document.getElementById('voicenotes-btn'),
  sfxBtn: document.getElementById('sfx-btn'),
  camBtn: document.getElementById('cam-btn'),
  fullscreenBtn: document.getElementById('fullscreen-btn'),
  lobbyFullscreenBtn: document.getElementById('lobby-fullscreen-btn'),

  countdownOverlay: document.getElementById('countdown-overlay'),
  countdownText: document.getElementById('countdown-text'),
  waitingBanner: document.getElementById('waiting-banner'),
  waitingHostBox: document.getElementById('waiting-host-box'),
  waitingRoomCode: document.getElementById('waiting-room-code'),
  waitingJoinBox: document.getElementById('waiting-join-box'),
  waitingJoinBtn: document.getElementById('waiting-join-btn'),
  waitingText: document.getElementById('waiting-text'),
  waitingCopyBtn: document.getElementById('waiting-copy-btn'),
  startAnywayBtn: document.getElementById('start-anyway-btn'),

  finishScreen: document.getElementById('finish-screen'),
  finishTime: document.getElementById('finish-time'),
  statTopSpeed: document.getElementById('stat-top-speed'),
  statOffroad: document.getElementById('stat-offroad'),
  statAssists: document.getElementById('stat-assists'),
  statSeed: document.getElementById('stat-seed'),
  watchReplayBtn: document.getElementById('watch-replay-btn'),
  retryStageBtn: document.getElementById('retry-stage-btn'),
  nextStageBtn: document.getElementById('next-stage-btn'),
  finishLobbyBtn: document.getElementById('finish-lobby-btn'),
  remoteVoiceAudio: document.getElementById('remote-voice-audio'),

  replayHud: document.getElementById('replay-hud'),
  replayCamBadge: document.getElementById('replay-cam-badge'),
  replayGearVal: document.getElementById('replay-gear-val'),
  replaySpeedVal: document.getElementById('replay-speed-val'),
  replayPlayBtn: document.getElementById('replay-play-btn'),
  replayScrubber: document.getElementById('replay-scrubber'),
  replayTimeLabel: document.getElementById('replay-time-label'),
  replaySpeedBtn: document.getElementById('replay-speed-btn'),
  replayExitBtn: document.getElementById('replay-exit-btn'),
};

// =========================================================
// SUB-UIS (DRIVER & NAVIGATOR)
// =========================================================
const driverUI = createDriverUI({
  onReset: () => {
    if (physics && (selectedRole === 'driver' || selectedRole === 'solo')) {
      physics.resetToRoad();
      audio.playAlert('click');
    }
  },
  onCameraToggle: () => cycleDriverCamera(),
  onSoloWipers: () => {
    if (selectedRole === 'solo' && physics) {
      physics.state.wipersOn = !physics.state.wipersOn;
      audio.playAlert('click');
    }
  },
  onSoloLights: () => {
    if (selectedRole === 'solo' && physics) {
      physics.state.lightsMode = (physics.state.lightsMode + 1) % 3;
      audio.playAlert('click');
    }
  },
});

const navigatorUI = createNavigatorUI({
  onPageFlip: () => audio.playPageFlip(),
  onAction: (action, value) => {
    audio.ensureStarted();
    audio.playAlert(action === 'alert' ? value : 'click');
    codriverAssists++;

    if (selectedRole === 'solo-nav' && physics) {
      if (action === 'wipers') physics.state.wipersOn = !physics.state.wipersOn;
      else if (action === 'lights') physics.state.lightsMode = (physics.state.lightsMode + 1) % 3;
      else if (action === 'reset') physics.resetToRoad();
      else if (action === 'alert') {
        aiDriver?.onCoDriverCall(value);
        driverUI.showAlert(value);
      }
      return;
    }

    if (net) {
      net.send({ type: 'codriverAction', action, value });
    }
    // Optimistically reflect toggle on passenger view immediately
    if (navState) {
      if (action === 'wipers') navState.wipersOn = !navState.wipersOn;
      if (action === 'lights') navState.lightsMode = (navState.lightsMode + 1) % 3;
    }
  },
});

// =========================================================
// LOBBY INITIALIZATION & URL INVITE PARAMS
// =========================================================
els.waitingRoomCode.textContent = hostRoomCode;
els.seedInput.value = selectedSeed;

const params = new URLSearchParams(window.location.search);
if (params.get('room')) {
  const code = params.get('room').toUpperCase().slice(0, 8);
  seatChoice = params.get('role') === 'driver' ? 'driver' : 'navigator';
  selectedRole = seatChoice;
  if (seatChoice === 'driver') {
    hostRoomCode = code;
    els.waitingRoomCode.textContent = hostRoomCode;
  } else {
    invitedRoomCode = code;
    els.joinCodeInput.value = code;
  }
}
if (params.get('seed')) {
  selectedSeed = params.get('seed').toUpperCase().slice(0, 16);
  els.seedInput.value = selectedSeed;
}

function refreshLobbyUI() {
  document.querySelectorAll('.role-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.role === seatChoice);
  });
  document.querySelectorAll('.chip-btn[data-theme]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.theme === selectedTheme);
  });
  document.querySelectorAll('.weather-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.weather === selectedWeather);
  });
  document.querySelectorAll('.time-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.time === selectedTimeOfDay);
  });
  if (els.groupBCheck) {
    els.groupBCheck.checked = selectedGroupB;
  }

  const isNav = seatChoice === 'navigator';
  const hasNavInvite = isNav && !!invitedRoomCode;

  document.querySelectorAll('.nb-mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nbmode === selectedNotebookMode);
  });

  els.invitedBanner.classList.toggle('hidden', !hasNavInvite);
  if (hasNavInvite) {
    els.invitedBannerText.innerHTML = `${t('invitedToRoom')} <strong>${invitedRoomCode}</strong>`;
  }

  els.stageConfigSection.classList.toggle('hidden', hasNavInvite);
  els.notebookModeSection.classList.toggle('hidden', !isNav);

  els.startBtn.textContent = hasNavInvite
    ? t('btnJoinInvited')
    : isNav
      ? t('btnRideShotgun')
      : t('btnEnterCar');
}

function syncWaitingOverlayLanguage() {
  const setText = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.textContent = t(key);
  };
  setText('waiting-code-label', 'waitingCodeLabel');
  setText('waiting-copy-btn', 'waitingCopyLink');
  setText('waiting-join-btn', 'waitingJoinRoom');
  setText('waiting-voice-label', 'waitingVoiceLabel');
  if (els.startAnywayBtn) {
    els.startAnywayBtn.textContent =
      seatChoice === 'navigator' ? t('btnStartSoloNav') : t('btnStartSoloDriver');
  }
}

function applyLanguageUI() {
  const lang = getLang();
  document.querySelectorAll('.lang-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === lang);
  });

  const setText = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.textContent = t(key);
  };
  setText('lobby-subtitle', 'subtitle');
  setText('label-seat', 'seatLabel');
  setText('label-stage', 'stageLabel');
  setText('group-b-label-text', 'groupBLabel');
  setText('random-all-btn', 'randomAllBtn');
  setText('watch-replay-btn', 'watchReplayBtn');
  setText('label-nbmode', 'nbModeLabel');
  setText('role-title-driver', 'roleDriver');
  setText('role-desc-driver', 'roleDriverDesc');
  setText('role-title-navigator', 'roleNav');
  setText('role-desc-navigator', 'roleNavDesc');
  setText('nb-opt-newbie', 'nbNewbie');
  setText('nb-opt-hardcore', 'nbHardcore');
  setText('cd-wipers-title', 'cdWipers');
  setText('cd-lights-title', 'cdLights');
  setText('cd-caution-title', 'cdCaution');
  setText('cd-brake-title', 'cdBrake');
  setText('cd-flatout-title', 'cdFlatout');
  setText('cd-reset-title', 'cdReset');

  syncWaitingOverlayLanguage();
  syncSoloCardsButton();
  refreshLobbyUI();
}

document.querySelectorAll('.lang-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    setLang(btn.dataset.lang);
  });
});

onLangChange(applyLanguageUI);

document.querySelectorAll('.role-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    seatChoice = btn.dataset.role === 'navigator' ? 'navigator' : 'driver';
    selectedRole = seatChoice;
    refreshLobbyUI();
  });
});

els.clearInviteBtn?.addEventListener('click', () => {
  invitedRoomCode = '';
  els.joinCodeInput.value = '';
  refreshLobbyUI();
});

function currentStageRequest() {
  return {
    seed: selectedSeed,
    theme: selectedTheme,
    weather: selectedWeather,
    timeOfDay: selectedTimeOfDay,
    groupB: selectedGroupB,
  };
}

document.querySelectorAll('.chip-btn[data-theme]').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedTheme = btn.dataset.theme;
    selectedSeed = randomSeedString(selectedTheme === 'random' ? 'forest' : selectedTheme);
    els.seedInput.value = selectedSeed;
    refreshLobbyUI();
    loadStageWorld(currentStageRequest());
  });
});

document.querySelectorAll('.weather-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedWeather = btn.dataset.weather;
    refreshLobbyUI();
    loadStageWorld(currentStageRequest());
  });
});

document.querySelectorAll('.time-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedTimeOfDay = btn.dataset.time;
    refreshLobbyUI();
    loadStageWorld(currentStageRequest());
  });
});

els.groupBCheck.addEventListener('change', () => {
  selectedGroupB = !!els.groupBCheck.checked;
  loadStageWorld(currentStageRequest());
});

els.randomAllBtn.addEventListener('click', () => {
  selectedTheme = 'random';
  selectedWeather = 'random';
  selectedTimeOfDay = 'random';
  selectedSeed = randomSeedString('rally');
  els.seedInput.value = selectedSeed;
  refreshLobbyUI();
  loadStageWorld(currentStageRequest());
});

document.querySelectorAll('.nb-mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedNotebookMode = btn.dataset.nbmode;
    refreshLobbyUI();
  });
});

els.seedInput.addEventListener('input', () => {
  selectedSeed = els.seedInput.value.trim().toUpperCase() || 'PINE-101';
});

els.randomSeedBtn.addEventListener('click', () => {
  selectedSeed = randomSeedString(selectedTheme === 'random' ? 'rally' : selectedTheme);
  els.seedInput.value = selectedSeed;
  loadStageWorld(currentStageRequest());
});

function buildInviteUrl() {
  const url = new URL(window.location.href);
  url.search = `?room=${encodeURIComponent(hostRoomCode)}&role=navigator`;
  return url.toString();
}

async function copyInviteLink(btnEl) {
  const url = buildInviteUrl();
  try {
    await navigator.clipboard.writeText(url);
    const old = btnEl.textContent;
    btnEl.textContent = '✓ Copied!';
    setTimeout(() => { btnEl.textContent = old; }, 1600);
  } catch {
    window.prompt('Share this link with your Navigator:', url);
  }
}

els.waitingCopyBtn.addEventListener('click', () => copyInviteLink(els.waitingCopyBtn));
els.shareIngameBtn.addEventListener('click', () => copyInviteLink(els.shareIngameBtn));

els.waitingJoinBtn?.addEventListener('click', () => {
  audio.ensureStarted();
  const code = els.joinCodeInput.value.trim().toUpperCase();
  if (!code || code.length < 2) {
    els.waitingText.textContent = t('waitingBadCode');
    els.joinCodeInput.focus();
    return;
  }
  connectAsNavigator(code);
});

els.joinCodeInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    els.waitingJoinBtn?.click();
  }
});

els.startBtn.addEventListener('click', () => {
  audio.ensureStarted();
  voiceNotes.unlock();
  enterGame();
});

els.leaveBtn.addEventListener('click', () => returnToLobby());
els.finishLobbyBtn.addEventListener('click', () => returnToLobby());

els.startAnywayBtn.addEventListener('click', () => {
  audio.ensureStarted();
  voiceNotes.unlock();
  startSoloFromWaiting();
});

els.camBtn.addEventListener('click', () => cycleDriverCamera());

// Fullscreen toggle (hides browser nav/address bar on Android & Desktop; helpful hint on iOS Safari!)
let fsToastEl = null;
let fsToastTimer = null;
function showFsToast(msg) {
  if (!fsToastEl) {
    fsToastEl = document.createElement('div');
    fsToastEl.className = 'fs-toast';
    document.body.appendChild(fsToastEl);
  }
  fsToastEl.textContent = msg;
  fsToastEl.classList.remove('hidden');
  if (fsToastTimer) clearTimeout(fsToastTimer);
  fsToastTimer = setTimeout(() => fsToastEl.classList.add('hidden'), 3600);
}

function isInFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

const FS_ENTER_SVG =
  '<svg class="fs-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const FS_EXIT_SVG =
  '<svg class="fs-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

function syncFullscreenButtons() {
  const active = isInFullscreen();
  const iconHtml = active ? FS_EXIT_SVG : FS_ENTER_SVG;
  const label = active ? 'Exit Fullscreen' : 'Enter Fullscreen';
  for (const btn of [els.fullscreenBtn, els.lobbyFullscreenBtn]) {
    if (!btn) continue;
    btn.innerHTML = iconHtml;
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
}

async function toggleFullscreen() {
  const docEl = document.documentElement;
  try {
    if (isInFullscreen()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) await exit.call(document);
    } else {
      const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
      if (req) {
        await req.call(docEl, { navigationUI: 'hide' }).catch(() => req.call(docEl));
      } else {
        window.scrollTo(0, 1);
        showFsToast(
          getLang() === 'es'
            ? 'En iPhone: Compartir → Agregar a pantalla de inicio para pantalla completa'
            : 'On iPhone: tap Share → Add to Home Screen for true fullscreen'
        );
      }
    }
  } catch {
    window.scrollTo(0, 1);
    showFsToast(
      getLang() === 'es'
        ? 'Usa Compartir → Agregar a pantalla de inicio para ocultar la barra'
        : 'Tip: Add to Home Screen to hide the browser bar'
    );
  }
  syncFullscreenButtons();
}

els.fullscreenBtn?.addEventListener('click', toggleFullscreen);
els.lobbyFullscreenBtn?.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreenButtons);
document.addEventListener('webkitfullscreenchange', syncFullscreenButtons);

// Mobile-friendly Force Refresh (busts iOS Safari & Android Chrome HTTP caches in 1 tap!)
async function forceHardReload() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  const url = new URL(window.location.href);
  url.searchParams.set('v', String(Date.now()));
  window.location.replace(url.toString());
}

// Auto-detect newer GitHub Pages deploy via version.json and reload cleanly while in lobby!
(function checkLatestVersion() {
  const scriptEl = document.querySelector('script[src*="src/main.js"]');
  const curVer = scriptEl ? new URL(scriptEl.src, window.location.href).searchParams.get('v') : null;
  if (!curVer) return;
  fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.version && String(data.version) !== String(curVer) && mode === 'lobby') {
        const lastAttempt = sessionStorage.getItem('codriver_reload_ver');
        if (lastAttempt !== String(data.version)) {
          sessionStorage.setItem('codriver_reload_ver', String(data.version));
          forceHardReload();
        }
      }
    })
    .catch(() => {});
})();

els.sfxBtn.addEventListener('click', () => {
  audio.ensureStarted();
  const nextMuted = !audio.isMuted();
  audio.setMuted(nextMuted);
  els.sfxBtn.textContent = nextMuted ? '🔇' : '🔊';
});

let soloCardsEnabled = true;

function syncSoloCardsButton() {
  if (!els.solocardsBtn) return;
  const isEs = getLang() === 'es';
  els.solocardsBtn.textContent = soloCardsEnabled
    ? (isEs ? '🃏 Tarjetas' : '🃏 Cards')
    : (isEs ? '🎧 Solo Audio' : '🎧 Audio Only');
}

els.solocardsBtn.addEventListener('click', () => {
  soloCardsEnabled = !soloCardsEnabled;
  driverUI.setShowCards(soloCardsEnabled);
  syncSoloCardsButton();
});

els.voicenotesBtn.addEventListener('click', () => {
  const next = !voiceNotes.isEnabled();
  voiceNotes.setEnabled(next);
  els.voicenotesBtn.textContent = next ? '🗣️ Notes' : '🔇 Notes';
});

els.voiceBtn.addEventListener('click', () => {
  if (!net) return;
  net.toggleMute();
});

els.watchReplayBtn.addEventListener('click', () => {
  enterReplayMode();
});

els.retryStageBtn.addEventListener('click', () => {
  if (selectedRole === 'navigator') return;
  restartStage(false);
});

els.nextStageBtn.addEventListener('click', () => {
  if (selectedRole === 'navigator') return;
  restartStage(true);
});

// TV Replay Broadcast Deck Controls
els.replayPlayBtn.addEventListener('click', () => {
  const isPlaying = replay.togglePlay();
  els.replayPlayBtn.textContent = isPlaying ? '⏸' : '▶';
});

els.replayScrubber.addEventListener('input', () => {
  replay.seek(Number(els.replayScrubber.value) / 1000);
});

els.replaySpeedBtn.addEventListener('click', () => {
  const spd = replay.cycleSpeed();
  els.replaySpeedBtn.textContent = `${spd.toFixed(1)}x`;
});

document.querySelectorAll('.replay-cam-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    replay.setCamMode(btn.dataset.rcam);
    refreshReplayCamButtons();
  });
});

els.replayExitBtn.addEventListener('click', () => {
  exitReplayMode();
});

window.addEventListener('keydown', (e) => {
  if (mode !== 'replay') return;
  if (e.code === 'Space') {
    e.preventDefault();
    const isPlaying = replay.togglePlay();
    els.replayPlayBtn.textContent = isPlaying ? '⏸' : '▶';
  } else if (e.code === 'KeyC') {
    replay.cycleCamMode();
    refreshReplayCamButtons();
  } else if (e.code === 'Escape') {
    exitReplayMode();
  }
});

function refreshReplayCamButtons() {
  const activeMode = replay.getCamMode();
  document.querySelectorAll('.replay-cam-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.rcam === activeMode);
  });
}

function cancelBackgroundReplay() {
  if (bgReplayTimer) {
    clearTimeout(bgReplayTimer);
    bgReplayTimer = null;
  }
  if (bgReplayActive) {
    bgReplayActive = false;
    replay.stop(camera);
  }
}

function enterReplayMode() {
  if (bgReplayTimer) {
    clearTimeout(bgReplayTimer);
    bgReplayTimer = null;
  }
  // If background replay is already rolling smoothly behind the finish card, seamlessly promote it!
  if (bgReplayActive && replay.isActive()) {
    bgReplayActive = false;
  } else if (!replay.start(camera)) {
    return;
  }
  mode = 'replay';
  els.finishScreen.classList.add('hidden');
  els.topBar.classList.add('hidden');
  driverUI.hide();
  navigatorUI.hide();
  windshield.clear();
  els.replayHud.classList.remove('hidden');
  els.replayPlayBtn.textContent = '⏸';
  els.replaySpeedBtn.textContent = '1.0x';
  refreshReplayCamButtons();
}

function exitReplayMode() {
  mode = 'playing';
  els.replayHud.classList.add('hidden');
  els.topBar.classList.remove('hidden');
  els.finishScreen.classList.remove('hidden');
  // Keep dynamic TV replay rolling quietly in the background behind the Finish modal!
  if (replay.isActive()) {
    bgReplayActive = true;
    replay.setCamMode('auto');
  }
  audio.updateEngine({ rpm: 0, speed: 0 }, false);
  audio.updateCrowd(0, false);
}

// =========================================================
// STAGE LOADING & LIFECYCLE
// =========================================================
function loadStageWorld(config) {
  cancelBackgroundReplay();
  if (world) world.dispose();
  if (car) car.dispose();
  windshield.clear();
  voiceNotes.reset();
  replay.reset();

  resolvedConfig = resolveStageConfig(config);
  stage = generateStage(resolvedConfig);
  world = buildStageWorld(scene, stage);
  car = createRallyCar(scene, stage.theme.dustColor);
  physics = createCarPhysics(stage);
  // Turn on headlights automatically at Night (or dim beams at Sunset!) so the Driver sees immediately!
  if (stage.timeOfDay?.isNight) {
    physics.state.lightsMode = 1;
  }
  aiDriver = createAiDriver(stage);
  smoothCam.init = false;
  finishedHandled = false;
  codriverAssists = 0;

  // Snapshot initial navState for passenger view
  navState = { ...physics.state };
  remoteTarget = { ...physics.state };

  car.updateVisuals(0.016, physics.state);
}

function startNetworkSession(role, roomCode) {
  if (net) {
    net.destroy();
    net = null;
  }
  els.roomPill.classList.remove('hidden');
  els.voiceBtn.classList.toggle('hidden', !els.enableVoiceCheck?.checked);
  els.shareIngameBtn.classList.toggle('hidden', role !== 'driver');

  net = createNetworkSession({
    role,
    roomCode,
    enableVoice: () => !!els.enableVoiceCheck?.checked,
    remoteAudioEl: els.remoteVoiceAudio,
    onStatus: (stateName, label) => {
      els.connLabel.textContent = label;
      els.connDot.className = 'dot ' + (stateName === 'connected' ? 'connected' : stateName === 'error' ? 'error' : '');
    },
    onConnected: () => {
      if (selectedRole === 'driver') {
        els.waitingBanner.classList.add('hidden');
        // Send exact resolved stage config so Navigator generates the identical 3D world, weather, time & Group B crowd!
        net.send({
          type: 'stageConfig',
          seed: resolvedConfig.seed,
          theme: resolvedConfig.theme,
          weather: resolvedConfig.weather,
          timeOfDay: resolvedConfig.timeOfDay,
          groupB: resolvedConfig.groupB,
        });
        if (!physics.state.running && !physics.state.finished) {
          setTimeout(() => {
            if (mode === 'playing' && selectedRole === 'driver' && !physics.state.running) startCountdown();
          }, 450);
        }
      } else if (selectedRole === 'navigator') {
        els.waitingText.textContent = t('waitingConnected');
      }
    },
    onDisconnected: () => {
      if (mode === 'playing' && (selectedRole === 'driver' || selectedRole === 'navigator')) {
        els.waitingBanner.classList.remove('hidden');
        els.waitingText.innerHTML = `${t('waitingDisconnected')} <strong>${roomCode}</strong>…`;
      }
    },
    onVoiceState: ({ enabled, active, muted, error }) => {
      if (!enabled) {
        els.voiceBtn.classList.add('hidden');
        return;
      }
      els.voiceBtn.classList.remove('hidden');
      els.voiceBtn.classList.toggle('live', active && !muted);
      els.voiceBtn.classList.toggle('muted', muted || !!error);
      els.voiceIcon.textContent = muted ? '🔇' : '🎙️';
      els.voiceLabel.textContent = error ? 'No Mic' : muted ? 'Muted' : active ? 'Voice Live' : 'Mic On';
    },
    onMessage: (msg) => handleNetworkMessage(msg),
  });
}

function connectAsNavigator(code) {
  hostRoomCode = code.toUpperCase();
  selectedRole = 'navigator';
  els.waitingText.innerHTML = `${t('waitingConnecting')} <strong>${hostRoomCode}</strong>…`;
  startNetworkSession('navigator', hostRoomCode);
}

function startSoloFromWaiting() {
  if (net) {
    net.destroy();
    net = null;
  }
  els.waitingBanner.classList.add('hidden');
  els.shareIngameBtn.classList.add('hidden');
  els.voiceBtn.classList.add('hidden');

  if (seatChoice === 'navigator') {
    selectedRole = 'solo-nav';
    cameraMode = 'passenger';
    els.camBtn.classList.add('hidden');
    els.solocardsBtn.classList.add('hidden');
    els.voicenotesBtn.classList.add('hidden');
    els.roomPill.classList.remove('hidden');
    els.connLabel.textContent = 'AI DRIVER';
    els.connDot.className = 'dot connected';
    driverUI.hide();
    navigatorUI.show(selectedNotebookMode);
  } else {
    selectedRole = 'solo';
    cameraMode = 'cockpit';
    updateCamBtnLabel();
    els.camBtn.classList.remove('hidden');
    els.roomPill.classList.add('hidden');
    els.solocardsBtn.classList.remove('hidden');
    els.voicenotesBtn.classList.toggle('hidden', !voiceNotes.supported);
    syncSoloCardsButton();
    driverUI.show(true);
    driverUI.setShowCards(soloCardsEnabled);
    navigatorUI.hide();
    voiceNotes.reset();
  }
  startCountdown();
}

function enterGame() {
  els.lobbyStatus.classList.add('hidden');
  selectedRole = seatChoice;
  selectedSeed = els.seedInput.value.trim().toUpperCase() || randomSeedString(selectedTheme === 'random' ? 'rally' : selectedTheme);
  loadStageWorld(currentStageRequest());

  mode = 'playing';
  els.lobbyScreen.classList.add('hidden');
  els.finishScreen.classList.add('hidden');
  els.topBar.classList.remove('hidden');
  els.solocardsBtn.classList.add('hidden');
  els.voicenotesBtn.classList.add('hidden');
  syncWaitingOverlayLanguage();

  if (seatChoice === 'driver') {
    cameraMode = 'cockpit';
    updateCamBtnLabel();
    els.camBtn.classList.remove('hidden');
    driverUI.show(false);
    navigatorUI.hide();

    els.waitingRoomCode.textContent = hostRoomCode;
    els.waitingHostBox.classList.remove('hidden');
    els.waitingJoinBox.classList.add('hidden');
    els.waitingText.textContent = t('waitingForNav');
    els.waitingBanner.classList.remove('hidden');

    startNetworkSession('driver', hostRoomCode);
  } else {
    cameraMode = 'passenger';
    els.camBtn.classList.add('hidden');
    els.shareIngameBtn.classList.add('hidden');
    driverUI.hide();
    navigatorUI.show(selectedNotebookMode);

    els.waitingHostBox.classList.add('hidden');
    els.waitingJoinBox.classList.remove('hidden');
    els.waitingBanner.classList.remove('hidden');

    if (invitedRoomCode) {
      els.joinCodeInput.value = invitedRoomCode;
      connectAsNavigator(invitedRoomCode);
    } else {
      els.roomPill.classList.add('hidden');
      els.voiceBtn.classList.add('hidden');
      els.waitingText.textContent = t('waitingNavPrompt');
    }
  }
}

function restoreActiveRoleHUD() {
  els.topBar.classList.remove('hidden');
  if (selectedRole === 'navigator' || selectedRole === 'solo-nav') {
    driverUI.hide();
    navigatorUI.show(selectedNotebookMode);
  } else {
    navigatorUI.hide();
    driverUI.show(selectedRole === 'solo');
    if (selectedRole === 'solo') {
      driverUI.setShowCards(soloCardsEnabled);
    }
  }
}

function handleNetworkMessage(msg) {
  if (!msg || !msg.type) return;

  if (selectedRole === 'navigator') {
    if (msg.type === 'stageConfig') {
      cancelBackgroundReplay();
      replay.stop(camera);
      selectedSeed = msg.seed;
      selectedTheme = msg.theme;
      selectedWeather = msg.weather;
      selectedTimeOfDay = msg.timeOfDay || 'day';
      selectedGroupB = !!msg.groupB;
      loadStageWorld({
        seed: selectedSeed,
        theme: selectedTheme,
        weather: selectedWeather,
        timeOfDay: selectedTimeOfDay,
        groupB: selectedGroupB,
      });
      els.waitingBanner.classList.add('hidden');
      els.finishScreen.classList.add('hidden');
      els.replayHud.classList.add('hidden');
      mode = 'playing';
      restoreActiveRoleHUD();
    } else if (msg.type === 'countdown') {
      showCountdownVisual(msg.step);
    } else if (msg.type === 'state' && navState) {
      remoteTarget = msg.s;
      if (msg.s.finished && !finishedHandled) {
        finishedHandled = true;
        showFinishModal(msg.s);
      }
    }
  } else if (selectedRole === 'driver' && physics) {
    if (msg.type === 'codriverAction') {
      codriverAssists++;
      if (msg.action === 'wipers') {
        physics.state.wipersOn = !physics.state.wipersOn;
        audio.playAlert('click');
      } else if (msg.action === 'lights') {
        physics.state.lightsMode = (physics.state.lightsMode + 1) % 3;
        audio.playAlert('click');
      } else if (msg.action === 'alert') {
        driverUI.showAlert(msg.value);
        audio.playAlert(msg.value);
      } else if (msg.action === 'reset') {
        physics.resetToRoad();
        driverUI.showAlert('caution');
        audio.playAlert('click');
      }
    }
  }
}

function startCountdown() {
  if (countdownTimer) clearInterval(countdownTimer);
  if (physics) {
    physics.state.running = false;
    physics.state.finished = false;
    physics.state.elapsed = 0;
  }
  finishedHandled = false;
  let step = 3;

  const fire = (val) => {
    showCountdownVisual(val);
    if (net && selectedRole === 'driver') {
      net.send({ type: 'countdown', step: val });
    }
  };

  fire(step);
  countdownTimer = setInterval(() => {
    step--;
    if (step > 0) {
      fire(step);
    } else if (step === 0) {
      fire(t('goWord'));
      if (physics) physics.state.running = true;
    } else {
      clearInterval(countdownTimer);
      countdownTimer = null;
      els.countdownOverlay.classList.add('hidden');
    }
  }, 850);
}

function showCountdownVisual(val) {
  els.countdownOverlay.classList.remove('hidden');
  els.countdownText.textContent = String(val);
  els.countdownText.style.animation = 'none';
  void els.countdownText.offsetWidth;
  els.countdownText.style.animation = '';
  const isGo = val === 'GO!' || val === '¡YA!';
  audio.playCountdown(isGo);
  if (isGo) {
    setTimeout(() => els.countdownOverlay.classList.add('hidden'), 750);
  }
}

function restartStage(newRandomSeed) {
  cancelBackgroundReplay();
  replay.stop(camera);
  els.replayHud.classList.add('hidden');
  mode = 'playing';
  if (newRandomSeed) {
    selectedSeed = randomSeedString(selectedTheme === 'random' ? 'rally' : selectedTheme);
    els.seedInput.value = selectedSeed;
  }
  els.finishScreen.classList.add('hidden');
  loadStageWorld(currentStageRequest());
  restoreActiveRoleHUD();
  if (net && selectedRole === 'driver') {
    net.send({
      type: 'stageConfig',
      seed: resolvedConfig.seed,
      theme: resolvedConfig.theme,
      weather: resolvedConfig.weather,
      timeOfDay: resolvedConfig.timeOfDay,
      groupB: resolvedConfig.groupB,
    });
  }
  startCountdown();
}

function showFinishModal(st) {
  cancelBackgroundReplay();
  audio.playFinish();
  els.finishTime.textContent = formatTime(st.elapsed || 0);
  els.statTopSpeed.textContent = `${Math.round(st.topSpeedKmh || 0)} km/h`;
  els.statOffroad.textContent = String(st.offRoadCount || 0);
  els.statAssists.textContent = String(codriverAssists);
  els.statSeed.textContent = resolvedConfig.seed;

  const isNav = selectedRole === 'navigator';
  els.watchReplayBtn.classList.toggle('hidden', !replay.hasReplay());
  els.retryStageBtn.classList.toggle('hidden', isNav);
  els.nextStageBtn.classList.toggle('hidden', isNav);
  els.finishScreen.classList.remove('hidden');

  // Auto-launch cinematic TV replay behind the finish modal after 2.2 seconds!
  if (replay.hasReplay()) {
    bgReplayTimer = setTimeout(() => {
      bgReplayTimer = null;
      if (mode === 'playing' && finishedHandled && !els.finishScreen.classList.contains('hidden')) {
        if (replay.start(camera)) {
          bgReplayActive = true;
          driverUI.hide();
          navigatorUI.hide();
          windshield.clear();
        }
      }
    }, 2200);
  }
}

function returnToLobby() {
  cancelBackgroundReplay();
  replay.stop(camera);
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (net) {
    net.destroy();
    net = null;
  }
  mode = 'lobby';
  selectedRole = seatChoice;
  els.lobbyScreen.classList.remove('hidden');
  els.topBar.classList.add('hidden');
  els.waitingBanner.classList.add('hidden');
  els.countdownOverlay.classList.add('hidden');
  els.finishScreen.classList.add('hidden');
  els.replayHud.classList.add('hidden');
  driverUI.hide();
  navigatorUI.hide();
  windshield.clear();
  voiceNotes.reset();
  audio.updateEngine({ rpm: 0, speed: 0 }, false);
  audio.updateCrowd(0, false);

  loadStageWorld(currentStageRequest());
  refreshLobbyUI();
}

function cycleDriverCamera() {
  const order = ['cockpit', 'hood', 'chase'];
  const idx = (order.indexOf(cameraMode) + 1) % order.length;
  cameraMode = order[idx];
  smoothCam.init = false;
  updateCamBtnLabel();
}

function updateCamBtnLabel() {
  const names = { cockpit: '🎥 Cockpit', hood: '🎥 Hood', chase: '🎥 Chase' };
  els.camBtn.textContent = names[cameraMode] || '🎥 Cam';
}

function showLobbyStatus(msg, isError = false) {
  els.lobbyStatus.textContent = msg;
  els.lobbyStatus.className = `lobby-status ${isError ? 'error' : ''}`;
  els.lobbyStatus.classList.remove('hidden');
}

function formatTime(sec) {
  const totalTenths = Math.floor(sec * 10);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

// =========================================================
// MAIN 60FPS ANIMATION LOOP
// =========================================================
let prevTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
  prevTime = now;

  if (!stage || !car || !physics) {
    renderer.render(scene, camera);
    return;
  }

  if (mode === 'lobby') {
    // Cinematic slow orbit around the rally car at the start line!
    const t = now * 0.00028;
    const p = stage.points[1];
    camera.position.set(p.x + Math.sin(t) * 7.2, p.y + 2.65, p.z + Math.cos(t) * 7.2);
    camera.lookAt(p.x, p.y + 1.0, p.z - 1.2);
    world.update(dt, camera.position, physics.state, false);
    renderer.render(scene, camera);
    return;
  }

  if (mode === 'replay' || bgReplayActive) {
    const info = replay.stepAndRenderCamera(dt, camera, stage, world, car);
    if (info && mode === 'replay') {
      const st = info.state;
      const kmh = Math.round(Math.hypot(st.speed, st.lateralSpeed || 0) * 3.6);
      els.replaySpeedVal.textContent = String(kmh);
      els.replayGearVal.textContent = String(st.gear || 1);
      const camLabels = {
        trackside: 'TRACKSIDE CAM',
        heli: 'HELI CAM',
        chase: 'CHASE CAM',
        bumper: 'FENDER CAM',
        onboard: 'ONBOARD CAM',
      };
      els.replayCamBadge.textContent = camLabels[info.activeAngle] || 'TV CAM';
      const frac = info.duration > 0 ? info.playTime / info.duration : 0;
      els.replayScrubber.value = String(Math.round(frac * 1000));
      els.replayTimeLabel.textContent = `${formatTime(info.playTime)} / ${formatTime(info.duration)}`;
      audio.updateEngine(st, info.playing, stage);
      audio.updateCrowd(info.crowdIntensity || 0, info.playing);
    }
    renderer.render(scene, camera);
    return;
  }

  let activeState = physics.state;

  if (selectedRole === 'driver' || selectedRole === 'solo' || selectedRole === 'solo-nav') {
    const stepInput =
      selectedRole === 'solo-nav' && aiDriver
        ? aiDriver.computeInput(physics.state, dt)
        : driverUI.input;
    physics.step(dt, stepInput);
    activeState = physics.state;

    // Broadcast compact telemetry (including full 3D cannon-es quaternion!) to Navigator at ~25 Hz
    if (selectedRole === 'driver' && net && now - lastSyncSend > 38) {
      lastSyncSend = now;
      net.send({
        type: 'state',
        s: {
          x: activeState.x,
          y: activeState.y,
          z: activeState.z,
          qx: activeState.qx,
          qy: activeState.qy,
          qz: activeState.qz,
          qw: activeState.qw,
          heading: activeState.heading,
          speed: activeState.speed,
          lateralSpeed: activeState.lateralSpeed,
          steer: activeState.steer,
          slipAngle: activeState.slipAngle,
          pitch: activeState.pitch,
          roll: activeState.roll,
          slope: activeState.slope,
          braking: activeState.braking,
          throttle: activeState.throttle,
          drifting: activeState.drifting,
          offRoad: activeState.offRoad,
          inSplash: activeState.inSplash,
          airborne: activeState.airborne,
          surfaceId: activeState.surfaceId,
          surfaceDustColor: activeState.surfaceDustColor,
          surfaceMudRate: activeState.surfaceMudRate,
          wipersOn: activeState.wipersOn,
          lightsMode: activeState.lightsMode,
          distAlongStage: activeState.distAlongStage,
          progress: activeState.progress,
          gear: activeState.gear,
          elapsed: activeState.elapsed,
          running: activeState.running,
          finished: activeState.finished,
          topSpeedKmh: activeState.topSpeedKmh,
          offRoadCount: activeState.offRoadCount,
        },
      });
    }

    if (selectedRole === 'solo-nav') {
      navigatorUI.update(activeState, stage);
    } else {
      driverUI.update(activeState, stage, selectedRole === 'solo');
      if (selectedRole === 'solo') {
        voiceNotes.update(activeState, stage);
      }
    }
    audio.updateEngine(activeState, activeState.running && !activeState.finished, stage);

    if (activeState.finished && !finishedHandled) {
      finishedHandled = true;
      voiceNotes.reset();
      showFinishModal(activeState);
    }
  } else {
    // Navigator smoothly interpolates remote car state & 3D quaternion for buttery 60fps passenger view
    if (remoteTarget && navState) {
      const k = Math.min(1, dt * 16);
      navState.x += (remoteTarget.x - navState.x) * k;
      navState.y += (remoteTarget.y - navState.y) * k;
      navState.z += (remoteTarget.z - navState.z) * k;
      if (remoteTarget.qw !== undefined && navState.qw !== undefined) {
        const qa = new THREE.Quaternion(navState.qx, navState.qy, navState.qz, navState.qw);
        const qb = new THREE.Quaternion(remoteTarget.qx, remoteTarget.qy, remoteTarget.qz, remoteTarget.qw);
        qa.slerp(qb, k);
        navState.qx = qa.x;
        navState.qy = qa.y;
        navState.qz = qa.z;
        navState.qw = qa.w;
      }
      navState.heading = wrapAngle(navState.heading + wrapAngle(remoteTarget.heading - navState.heading) * k);
      navState.speed += (remoteTarget.speed - navState.speed) * k;
      navState.lateralSpeed = (navState.lateralSpeed || 0) + ((remoteTarget.lateralSpeed || 0) - (navState.lateralSpeed || 0)) * k;
      navState.steer += (remoteTarget.steer - navState.steer) * k;
      navState.slipAngle += (remoteTarget.slipAngle - navState.slipAngle) * k;
      navState.pitch += (remoteTarget.pitch - navState.pitch) * k;
      navState.roll += (remoteTarget.roll - navState.roll) * k;
      navState.slope += (remoteTarget.slope - navState.slope) * k;
      navState.braking = remoteTarget.braking;
      navState.throttle = remoteTarget.throttle || 0;
      navState.drifting = !!remoteTarget.drifting;
      navState.offRoad = remoteTarget.offRoad;
      navState.inSplash = remoteTarget.inSplash;
      navState.airborne = remoteTarget.airborne;
      navState.surfaceId = remoteTarget.surfaceId || navState.surfaceId;
      navState.surfaceDustColor = remoteTarget.surfaceDustColor ?? navState.surfaceDustColor;
      navState.surfaceMudRate = remoteTarget.surfaceMudRate ?? 0;
      navState.wipersOn = remoteTarget.wipersOn;
      navState.lightsMode = remoteTarget.lightsMode;
      navState.distAlongStage = remoteTarget.distAlongStage;
      navState.progress = remoteTarget.progress;
      navState.gear = remoteTarget.gear || 1;
      navState.elapsed = remoteTarget.elapsed;
      navState.running = remoteTarget.running;
      navState.finished = remoteTarget.finished;
      navState.rpm = Math.min(1, 0.2 + Math.abs(navState.speed) / 38);
      activeState = navState;
    }

    navigatorUI.update(activeState, stage);
    audio.updateEngine(activeState, activeState.running && !activeState.finished, stage);
  }

  // Record telemetry frame for post-stage TV Broadcast Replay!
  if (activeState.running && (!activeState.finished || !finishedHandled)) {
    replay.record(activeState);
  }

  // Shared top bar timer & progress
  els.stageTimer.textContent = formatTime(activeState.elapsed || 0);
  els.stageProgressFill.style.width = `${Math.round((activeState.progress || 0) * 100)}%`;

  // Update 3D car visuals, camera, spectators/flares/heli, and windshield splatters!
  const wiperSweep = car.updateVisuals(dt, activeState);
  car.positionCamera(camera, cameraMode, activeState, smoothCam);
  const amb = world.update(dt, camera.position, activeState, false);
  audio.updateCrowd(amb?.crowdIntensity || 0, activeState.running && !activeState.finished);

  const showGlass = cameraMode === 'cockpit' || cameraMode === 'passenger';
  windshield.update(dt, {
    active: showGlass,
    weather: stage.weather,
    theme: stage.theme,
    speed: activeState.speed,
    offRoad: activeState.offRoad,
    inSplash: activeState.inSplash,
    surfaceMudRate: activeState.surfaceMudRate,
    wipersOn: activeState.wipersOn,
    wiperSweep,
  });

  renderer.render(scene, camera);
}

// Initial boot
applyLanguageUI();
loadStageWorld(currentStageRequest());
requestAnimationFrame(animate);
