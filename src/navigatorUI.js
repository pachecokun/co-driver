import { paceNoteSvg } from './pacenotes.js';
import { getLang, localizeNote, onLangChange, t } from './i18n.js';

const NOTES_PER_PAGE = 5;

/**
 * Navigator (Co-Driver) HUD:
 *  - Authentic spiral-bound rally pace-note notebook using standard WRC symbology
 *  - Manual page flipping via Space / ArrowRight / Enter or on-screen button (with paper SFX!)
 *  - Newbie mode (symbols + plain-English subtitles + live tracker) vs. Hardcore mode (pure WRC symbols only!)
 *  - Rotating Stage Mini-Map + Interactive Co-Driver Control Deck
 */
export function createNavigatorUI({ onAction, onPageFlip }) {
  const els = {
    hud: document.getElementById('navigator-hud'),
    minimap: document.getElementById('nav-minimap'),
    speedVal: document.getElementById('nav-speed-val'),
    stageInfo: document.getElementById('nav-stage-info'),

    pad: document.getElementById('notebook-pad'),
    pageSheet: document.getElementById('nb-page-sheet'),
    pageRange: document.getElementById('nb-page-range'),
    pageNum: document.getElementById('nb-page-num'),
    prevBtn: document.getElementById('nb-prev-btn'),
    nextBtn: document.getElementById('nb-next-btn'),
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
  let currentPage = 0;
  let totalPages = 1;
  let currentStageRef = null;
  let renderedStageSeed = null;
  let renderedPage = -1;
  let renderedLang = '';

  onLangChange(() => {
    renderedLang = '';
    setNotebookMode(notebookMode);
    els.legendPop.innerHTML = t('legendHtml');
    els.prevBtn.innerHTML = `${t('flipPrev')} <kbd class="key-hint">←</kbd>`;
    els.nextBtn.innerHTML = `${t('flipNext')} <kbd class="key-hint">SPACE</kbd>`;
    if (currentStageRef) renderCurrentPage(currentStageRef, false);
  });

  els.wipersBtn.addEventListener('click', () => onAction?.('wipers'));
  els.lightsBtn.addEventListener('click', () => onAction?.('lights'));
  els.cautionBtn.addEventListener('click', () => onAction?.('alert', 'caution'));
  els.brakeBtn.addEventListener('click', () => onAction?.('alert', 'brake'));
  els.flatoutBtn.addEventListener('click', () => onAction?.('alert', 'flatout'));
  els.resetBtn.addEventListener('click', () => onAction?.('reset'));

  els.prevBtn.addEventListener('click', () => flipPage(-1));
  els.nextBtn.addEventListener('click', () => flipPage(1));

  els.legendBtn.addEventListener('click', () => {
    els.legendPop.classList.toggle('hidden');
  });

  els.modeToggle.addEventListener('click', () => {
    setNotebookMode(notebookMode === 'newbie' ? 'hardcore' : 'newbie');
  });

  // Keyboard shortcuts for Co-Driver page flipping (Space / ArrowRight / Enter -> Next, ArrowLeft -> Prev)
  window.addEventListener('keydown', (e) => {
    if (!visible) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    document.body.classList.add('is-desktop');

    if (e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'Enter' || e.code === 'KeyD') {
      e.preventDefault();
      flipPage(1);
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      e.preventDefault();
      flipPage(-1);
    } else if (e.code === 'KeyH') {
      setNotebookMode(notebookMode === 'newbie' ? 'hardcore' : 'newbie');
    }
  });

  function setNotebookMode(modeName) {
    notebookMode = modeName === 'hardcore' ? 'hardcore' : 'newbie';
    els.pad.classList.toggle('mode-newbie', notebookMode === 'newbie');
    els.pad.classList.toggle('mode-hardcore', notebookMode === 'hardcore');
    els.modeToggle.textContent = notebookMode === 'hardcore' ? t('nbHardcoreShort') : t('nbNewbieShort');
    els.modeToggle.classList.toggle('hardcore-active', notebookMode === 'hardcore');
    if (notebookMode === 'hardcore') {
      els.nextBtn.classList.remove('needs-flip');
    }
  }

  function flipPage(delta) {
    if (!currentStageRef) return;
    const next = Math.max(0, Math.min(totalPages - 1, currentPage + delta));
    if (next === currentPage) return;
    currentPage = next;
    renderCurrentPage(currentStageRef, true);
    onPageFlip?.();
  }

  function renderCurrentPage(stage, animate = false) {
    const lang = getLang();
    const notes = stage.paceNotes;
    totalPages = Math.max(1, Math.ceil(notes.length / NOTES_PER_PAGE));
    currentPage = Math.max(0, Math.min(totalPages - 1, currentPage));
    renderedPage = currentPage;
    renderedStageSeed = stage.seed;
    renderedLang = lang;

    const startIdx = currentPage * NOTES_PER_PAGE;
    const slice = notes.slice(startIdx, startIdx + NOTES_PER_PAGE);

    const startKm = ((slice[0]?.startDist || 0) / 1000).toFixed(2);
    const endKm = ((slice[slice.length - 1]?.endDist || stage.totalDistance) / 1000).toFixed(2);
    els.pageRange.textContent = `${startKm}–${endKm} km`;
    els.pageNum.textContent = `${t('pageWord')} ${currentPage + 1} / ${totalPages}`;
    els.prevBtn.disabled = currentPage === 0;
    els.nextBtn.disabled = currentPage >= totalPages - 1;

    els.pageSheet.innerHTML = slice
      .map((n, rowIdx) => {
        const loc = localizeNote(n, lang);
        const tilt = ((n.id * 7 + rowIdx * 3) % 5 - 2) * 0.25;
        const leadCls = n.isInto ? 'nb-lead is-into' : 'nb-lead';
        const leadTxt = n.leadToken || '';
        const isDanger = !!n.caution || n.isHairpin || n.isSquare || n.type === 'bridge';

        const cautionInk = n.caution ? '<span class="ink-caution">!!</span>' : '';
        const extrasHtml = (loc.inkExtras || [])
          .map((tok) => `<span class="ink-mod${tok.red ? ' ink-red' : ''}">${tok.text}</span>`)
          .join('');

        return `
          <div class="nb-line" data-note-id="${n.id}" style="transform: rotate(${tilt}deg)">
            <div class="nb-line-main">
              <span class="${leadCls}">${leadTxt}</span>
              ${cautionInk}
              <span class="ink-sketch${isDanger ? ' ink-red' : ''}">${paceNoteSvg(n, 26)}</span>
              <span class="ink-call${isDanger ? ' ink-red ink-underline' : ''}">${loc.mainCall}</span>
              <span class="ink-extras">${extrasHtml}</span>
              <span class="nb-live-dist"></span>
            </div>
            <div class="nb-subtitle">${loc.subtitle}</div>
          </div>
        `;
      })
      .join('');

    if (animate) {
      els.pageSheet.classList.remove('flipping');
      void els.pageSheet.offsetWidth;
      els.pageSheet.classList.add('flipping');
    }
  }

  function show(initialMode = notebookMode) {
    visible = true;
    els.hud.classList.remove('hidden');
    els.legendPop.classList.add('hidden');
    setNotebookMode(initialMode);
    currentPage = 0;
    renderedPage = -1;
  }

  function hide() {
    visible = false;
    els.hud.classList.add('hidden');
  }

  function update(state, stage) {
    if (!stage) return;
    currentStageRef = stage;

    // Re-render page when a new stage loads or language switches
    if (renderedStageSeed !== stage.seed || renderedPage !== currentPage || renderedLang !== getLang()) {
      if (renderedStageSeed !== stage.seed) currentPage = 0;
      renderCurrentPage(stage, false);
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

    // Determine which note the car is approaching (for Newbie live highlight & page-turn cue)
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
    const activePage = Math.floor(activeIdx / NOTES_PER_PAGE);

    if (notebookMode === 'newbie') {
      // Gently pulse the Flip Page button when the car moves onto the next page
      els.nextBtn.classList.toggle('needs-flip', activePage > currentPage);

      const lineEls = els.pageSheet.querySelectorAll('.nb-line');
      lineEls.forEach((lineEl) => {
        const id = Number(lineEl.dataset.noteId);
        const note = notes[id];
        if (!note) return;
        const isCurrent = activeNote && id === activeNote.id;
        const isNext = !!(nextNote && id === nextNote.id);
        const isPassed = note.endDist <= state.distAlongStage + 4;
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
      });
    } else {
      els.nextBtn.classList.remove('needs-flip');
      els.pageSheet.querySelectorAll('.nb-line').forEach((lineEl) => {
        lineEl.classList.remove('is-current', 'is-next', 'is-passed');
      });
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
