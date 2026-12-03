import { paceNoteSvg } from './pacenotes.js';
import { getLang, localizeNote, onLangChange, t } from './i18n.js';

/**
 * Navigator (Co-Driver) HUD:
 *  - Authentic spiral-bound rally pace-note notebook using standard WRC symbology
 *  - Continuous auto-scrolling sheet that smoothly tracks the car's active & next instruction
 *  - Newbie mode (symbols + subtitles + focus blur on current & next note) vs. Hardcore mode (pure WRC symbols)
 *  - Rotating Stage Mini-Map + Interactive Co-Driver Control Deck
 */
export function createNavigatorUI({ onAction }) {
  const els = {
    hud: document.getElementById('navigator-hud'),
    minimap: document.getElementById('nav-minimap'),
    speedVal: document.getElementById('nav-speed-val'),
    stageInfo: document.getElementById('nav-stage-info'),

    pad: document.getElementById('notebook-pad'),
    pageSheet: document.getElementById('nb-page-sheet'),
    pageRange: document.getElementById('nb-page-range'),
    modeToggle: document.getElementById('nb-mode-toggle'),
    legendBtn: document.getElementById('nb-legend-btn'),
    legendPop: document.getElementById('nb-legend-pop'),

    wipersBtn: document.getElementById('cd-wipers-btn'),
    wipersState: document.getElementById('cd-wipers-state'),
    lightsBtn: document.getElementById('cd-lights-btn'),
    lightsState: document.getElementById('cd-lights-state'),
    cautionBtn: document.getElementById('cd-caution-btn'),
    brakeBtn: document.getElementById('cd-brake-btn'),
    flatoutBtn: document.getElementById('cd-flatout-btn'),
    resetBtn: document.getElementById('cd-reset-btn'),
  };

  const mapCtx = els.minimap.getContext('2d');
  let visible = false;
  let notebookMode = 'newbie'; // 'newbie' | 'hardcore'
  let currentStageRef = null;
  let renderedStageSeed = null;
  let renderedLang = '';
  let lastScrolledIdx = -1;
  let manualScrollUntil = 0;

  onLangChange(() => {
    renderedLang = '';
    setNotebookMode(notebookMode);
    els.legendPop.innerHTML = t('legendHtml');
    if (currentStageRef) renderAllNotes(currentStageRef);
  });

  els.wipersBtn.addEventListener('click', () => onAction?.('wipers'));
  els.lightsBtn.addEventListener('click', () => onAction?.('lights'));
  els.cautionBtn.addEventListener('click', () => onAction?.('alert', 'caution'));
  els.brakeBtn.addEventListener('click', () => onAction?.('alert', 'brake'));
  els.flatoutBtn.addEventListener('click', () => onAction?.('alert', 'flatout'));
  els.resetBtn.addEventListener('click', () => onAction?.('reset'));

  // Let Navigator peek ahead by touch/wheel scrolling; resume auto-scroll cleanly after 2.2s
  const pauseAutoScroll = () => { manualScrollUntil = performance.now() + 2200; };
  els.pageSheet.addEventListener('wheel', pauseAutoScroll, { passive: true });
  els.pageSheet.addEventListener('touchstart', pauseAutoScroll, { passive: true });

  els.legendBtn.addEventListener('click', () => {
    els.legendPop.classList.toggle('hidden');
  });

  els.modeToggle.addEventListener('click', () => {
    setNotebookMode(notebookMode === 'newbie' ? 'hardcore' : 'newbie');
  });

  window.addEventListener('keydown', (e) => {
    if (!visible) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    document.body.classList.add('is-desktop');

    if (e.code === 'KeyH') {
      setNotebookMode(notebookMode === 'newbie' ? 'hardcore' : 'newbie');
    }
  });

  function setNotebookMode(modeName) {
    notebookMode = modeName === 'hardcore' ? 'hardcore' : 'newbie';
    els.pad.classList.toggle('mode-newbie', notebookMode === 'newbie');
    els.pad.classList.toggle('mode-hardcore', notebookMode === 'hardcore');
    els.modeToggle.textContent = notebookMode === 'hardcore' ? t('nbHardcoreShort') : t('nbNewbieShort');
    els.modeToggle.classList.toggle('hardcore-active', notebookMode === 'hardcore');
  }

  function renderAllNotes(stage) {
    const lang = getLang();
    const notes = stage.paceNotes;
    renderedStageSeed = stage.seed;
    renderedLang = lang;
    lastScrolledIdx = -1;

    els.pageRange.textContent = `1 / ${notes.length}`;
    els.pageSheet.innerHTML = notes
      .map((n, rowIdx) => {
        const loc = localizeNote(n, lang);
        const tilt = ((n.id * 7 + rowIdx * 3) % 5 - 2) * 0.2;
        const leadCls = n.isInto ? 'nb-lead is-into' : 'nb-lead';
        const leadTxt = n.leadToken || '';
        const isDanger = !!n.caution || n.isHairpin || n.isSquare || n.type === 'bridge';

        const cautionInk = n.caution ? '<span class="ink-caution">!!</span>' : '';
        const extrasHtml = (loc.inkExtras || [])
          .map((tok) => `<span class="ink-mod${tok.red ? ' ink-red' : ''}">${tok.text}</span>`)
          .join('');

        return `
          <div class="nb-line" data-note-id="${n.id}" data-note-idx="${rowIdx}" style="transform: rotate(${tilt}deg)">
            <div class="nb-line-main">
              <span class="${leadCls}">${leadTxt}</span>
              ${cautionInk}
              <span class="ink-sketch${isDanger ? ' ink-red' : ''}">${paceNoteSvg(n, 24)}</span>
              <span class="ink-call${isDanger ? ' ink-red ink-underline' : ''}">${loc.mainCall}</span>
              <span class="ink-extras">${extrasHtml}</span>
              <span class="nb-live-dist"></span>
            </div>
            <div class="nb-subtitle">${loc.subtitle}</div>
          </div>
        `;
      })
      .join('');
    els.pageSheet.scrollTop = 0;
  }

  function show(initialMode = notebookMode) {
    visible = true;
    els.hud.classList.remove('hidden');
    els.legendPop.classList.add('hidden');
    setNotebookMode(initialMode);
    lastScrolledIdx = -1;
    els.pageSheet.scrollTop = 0;
  }

  function hide() {
    visible = false;
    els.hud.classList.add('hidden');
  }

  function update(state, stage) {
    if (!stage) return;
    currentStageRef = stage;

    // Render full continuous notepad when stage loads or language switches
    if (renderedStageSeed !== stage.seed || renderedLang !== getLang()) {
      renderAllNotes(stage);
    }

    const kmh = Math.round(Math.hypot(state.speed, state.lateralSpeed || 0) * 3.6);
    els.speedVal.textContent = String(kmh);
    els.stageInfo.textContent = `TRIP ${(state.distAlongStage / 1000).toFixed(2)} km`;

    // Sync Co-Driver Deck switch lights
    els.wipersBtn.classList.toggle('active', !!state.wipersOn);
    els.wipersState.textContent = state.wipersOn ? 'ON' : 'OFF';

    els.lightsBtn.classList.toggle('active', state.lightsMode > 0);
    els.lightsState.textContent =
      state.lightsMode === 2 ? 'HIGH' : state.lightsMode === 1 ? 'LOW' : 'OFF';

    // Determine which note the car is approaching
    const notes = stage.paceNotes;
    let activeIdx = notes.length - 1;
    for (let i = 0; i < notes.length; i++) {
      if (notes[i].endDist > state.distAlongStage + 4) {
        activeIdx = i;
        break;
      }
    }
    const activeNote = notes[activeIdx];
    const nextNote = notes[activeIdx + 1];
    els.pageRange.textContent = `${activeIdx + 1} / ${notes.length}`;

    const lineEls = els.pageSheet.querySelectorAll('.nb-line');
    let activeEl = null;

    lineEls.forEach((lineEl) => {
      const idx = Number(lineEl.dataset.noteIdx);
      const note = notes[idx];
      if (!note) return;
      const isCurrent = idx === activeIdx;
      const isNext = idx === activeIdx + 1;
      const isPassed = note.endDist <= state.distAlongStage + 4;
      if (isCurrent) activeEl = lineEl;

      if (notebookMode === 'newbie') {
        lineEl.classList.toggle('is-current', isCurrent);
        lineEl.classList.toggle('is-next', isNext);
        lineEl.classList.toggle('is-passed', isPassed);

        const distSpan = lineEl.querySelector('.nb-live-dist');
        if (distSpan) {
          if (isPassed) {
            distSpan.textContent = '✓';
          } else {
            const d = Math.max(0, Math.round(note.startDist - state.distAlongStage));
            distSpan.textContent = d <= 12 ? t('nowWord') : `${d}m`;
          }
        }
      } else {
        lineEl.classList.remove('is-current', 'is-next', 'is-passed');
      }
    });

    // Smooth auto-scroll keeping the active instruction pinned at top so 4 upcoming notes stay visible below!
    if (activeEl && activeIdx !== lastScrolledIdx && performance.now() > manualScrollUntil) {
      lastScrolledIdx = activeIdx;
      const targetTop = Math.max(0, activeEl.offsetTop - 2);
      els.pageSheet.scrollTo({ top: targetTop, behavior: activeIdx === 0 ? 'auto' : 'smooth' });
    }

    drawMiniMap(mapCtx, els.minimap.width, els.minimap.height, stage, state);
  }

  return {
    show,
    hide,
    update,
    setNotebookMode,
    getNotebookMode: () => notebookMode,
  };
}

function drawMiniMap(ctx, w, h, stage, state) {
  ctx.clearRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.68;
  const scale = 0.56;
  const cosH = Math.cos(state.heading);
  const sinH = Math.sin(state.heading);

  const toMap = (wx, wz) => {
    const dx = wx - state.x;
    const dz = wz - state.z;
    const localRight = dx * cosH + dz * sinH;
    const localFwd = dx * sinH - dz * cosH;
    return [cx + localRight * scale, cy - localFwd * scale];
  };

  const pts = stage.points;
  const approxIdx = Math.max(0, Math.min(pts.length - 1, Math.floor(state.distAlongStage / stage.step)));
  const start = Math.max(0, approxIdx - 28);
  const end = Math.min(pts.length - 1, approxIdx + 105);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  for (let i = start; i <= end; i++) {
    const [mx, my] = toMap(pts[i].x, pts[i].z);
    if (i === start) ctx.moveTo(mx, my);
    else ctx.lineTo(mx, my);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 9;
  ctx.stroke();

  for (let i = start; i < end; i++) {
    const [x0, y0] = toMap(pts[i].x, pts[i].z);
    const [x1, y1] = toMap(pts[i + 1].x, pts[i + 1].z);
    const absC = Math.abs(pts[i].curvature);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle =
      absC > 0.045 ? '#ef4444' : absC > 0.025 ? '#f97316' : absC > 0.012 ? '#eab308' : '#38bdf8';
    ctx.lineWidth = 4.5;
    ctx.stroke();
  }

  const fin = pts[pts.length - 6];
  const [fx, fy] = toMap(fin.x, fin.z);
  if (fx >= 0 && fx <= w && fy >= 0 && fy <= h) {
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(fx, fy, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ff5b2e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx + 6, cy + 6);
  ctx.lineTo(cx, cy + 3);
  ctx.lineTo(cx - 6, cy + 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}
