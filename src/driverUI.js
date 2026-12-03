import { paceNoteSvg } from './pacenotes.js';
import { getLang, localizeNote, onLangChange, t } from './i18n.js';

/**
 * Driver input controller (multi-touch mobile buttons + desktop keyboard with keycap labels
 * and live visual press highlights) and minimal rally HUD.
 */
export function createDriverUI({ onReset, onCameraToggle, onSoloWipers, onSoloLights }) {
  const touchInput = { left: false, right: false, gas: false, brake: false, drift: false };
  const keyInput = { left: false, right: false, gas: false, brake: false, drift: false };
  const input = { left: false, right: false, gas: false, brake: false, drift: false };

  // Detect desktop pointer/hover devices and show keyboard keycap badges
  const desktopQuery = window.matchMedia?.('(hover: hover) and (pointer: fine)');
  if (desktopQuery?.matches) {
    document.body.classList.add('is-desktop');
  }

  const els = {
    hud: document.getElementById('driver-hud'),
    speedVal: document.getElementById('speed-val'),
    gearBox: document.getElementById('gear-box'),
    gearVal: document.getElementById('gear-val'),
    rpmFill: document.getElementById('rpm-fill'),
    indWipers: document.getElementById('ind-wipers'),
    indLights: document.getElementById('ind-lights'),
    indSlip: document.getElementById('ind-slip'),
    soloStrip: document.getElementById('solo-pacenote-pill'),
    alertBox: document.getElementById('codriver-alert'),
    alertIcon: document.getElementById('alert-icon'),
    alertLabel: document.getElementById('alert-label'),
    btnLeft: document.getElementById('btn-steer-left'),
    btnRight: document.getElementById('btn-steer-right'),
    btnGas: document.getElementById('btn-gas'),
    btnBrake: document.getElementById('btn-brake'),
    btnDrift: document.getElementById('btn-drift'),
    btnReset: document.getElementById('btn-driver-reset'),
    camBtn: document.getElementById('cam-btn'),
  };

  const controlButtons = {
    left: els.btnLeft,
    right: els.btnRight,
    gas: els.btnGas,
    brake: els.btnBrake,
    drift: els.btnDrift,
  };

  let alertTimer = null;
  let lastSoloKey = '';
  let showSoloCards = true;
  let currentlySolo = false;
  onLangChange(() => { lastSoloKey = ''; });

  function syncInputVisual(key) {
    const active = touchInput[key] || keyInput[key];
    input[key] = active;
    controlButtons[key]?.classList.toggle('pressed', active);
  }

  function flashButton(el) {
    if (!el) return;
    el.classList.add('pressed');
    setTimeout(() => el.classList.remove('pressed'), 160);
  }

  function bindTouchButton(btn, key) {
    const activePointers = new Set();

    const setDown = (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch {}
      activePointers.add(e.pointerId);
      touchInput[key] = true;
      syncInputVisual(key);
    };

    const setUp = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        touchInput[key] = false;
        syncInputVisual(key);
      }
    };

    btn.addEventListener('pointerdown', setDown);
    btn.addEventListener('pointerup', setUp);
    btn.addEventListener('pointercancel', setUp);
    btn.addEventListener('lostpointercapture', setUp);
  }

  bindTouchButton(els.btnLeft, 'left');
  bindTouchButton(els.btnRight, 'right');
  bindTouchButton(els.btnGas, 'gas');
  bindTouchButton(els.btnBrake, 'brake');
  bindTouchButton(els.btnDrift, 'drift');

  els.btnReset.addEventListener('click', () => onReset?.());
  els.indWipers.addEventListener('click', () => onSoloWipers?.());
  els.indLights.addEventListener('click', () => onSoloLights?.());

  // Track currently held physical codes per action so releasing ArrowLeft doesn't cancel held A
  const keyMap = {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    ArrowUp: 'gas',
    KeyW: 'gas',
    ArrowDown: 'brake',
    KeyS: 'brake',
    Space: 'drift',
  };
  const heldCodes = new Set();

  function recomputeKeyboardInputs() {
    keyInput.left = heldCodes.has('ArrowLeft') || heldCodes.has('KeyA');
    keyInput.right = heldCodes.has('ArrowRight') || heldCodes.has('KeyD');
    keyInput.gas = heldCodes.has('ArrowUp') || heldCodes.has('KeyW');
    keyInput.brake = heldCodes.has('ArrowDown') || heldCodes.has('KeyS');
    keyInput.drift = heldCodes.has('Space');
    for (const k of Object.keys(controlButtons)) syncInputVisual(k);
  }

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    // Any keyboard interaction reveals desktop key hints immediately
    document.body.classList.add('is-desktop');

    if (keyMap[e.code]) {
      heldCodes.add(e.code);
      recomputeKeyboardInputs();
      e.preventDefault();
    } else if (!e.repeat) {
      if (e.code === 'KeyR') {
        flashButton(els.btnReset);
        onReset?.();
      } else if (e.code === 'KeyC') {
        flashButton(els.camBtn);
        onCameraToggle?.();
      } else if (e.code === 'KeyV') {
        onSoloWipers?.();
      } else if (e.code === 'KeyL') {
        onSoloLights?.();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (keyMap[e.code]) {
      heldCodes.delete(e.code);
      recomputeKeyboardInputs();
    }
  });

  window.addEventListener('blur', () => {
    heldCodes.clear();
    for (const k of Object.keys(controlButtons)) {
      touchInput[k] = false;
      keyInput[k] = false;
      syncInputVisual(k);
    }
  });

  function show(isSolo) {
    currentlySolo = !!isSolo;
    els.hud.classList.remove('hidden');
    els.soloStrip.classList.toggle('hidden', !isSolo || !showSoloCards);
    lastSoloKey = '';
    document.body.classList.toggle('is-solo-driver', !!isSolo);
    els.indWipers.style.pointerEvents = isSolo ? 'auto' : 'none';
    els.indLights.style.pointerEvents = isSolo ? 'auto' : 'none';
    els.indWipers.style.cursor = isSolo ? 'pointer' : 'default';
    els.indLights.style.cursor = isSolo ? 'pointer' : 'default';
  }

  function setShowCards(val) {
    showSoloCards = !!val;
    if (currentlySolo) {
      els.soloStrip.classList.toggle('hidden', !showSoloCards);
    }
  }

  function hide() {
    els.hud.classList.add('hidden');
    els.alertBox.classList.add('hidden');
    document.body.classList.remove('is-solo-driver');
  }

  function showAlert(kind) {
    const alerts = t('alerts');
    const config = alerts[kind] || alerts.caution;

    els.alertIcon.textContent = config.icon;
    els.alertLabel.textContent = config.label;
    els.alertBox.className = `codriver-alert ${config.cls}`;
    els.alertBox.classList.remove('hidden');

    if (alertTimer) clearTimeout(alertTimer);
    alertTimer = setTimeout(() => {
      els.alertBox.classList.add('hidden');
    }, 1850);
  }

  function update(state, stage, isSolo) {
    const kmh = Math.round(Math.hypot(state.speed, state.lateralSpeed || 0) * 3.6);
    els.speedVal.textContent = String(kmh);
    els.gearVal.textContent = String(state.gear);
    if (els.gearBox) {
      els.gearBox.className = `gear-box gear-${state.gear}`;
    }
    els.rpmFill.style.width = `${Math.round(state.rpm * 100)}%`;

    els.indWipers.classList.toggle('on', !!state.wipersOn);
    els.indWipers.innerHTML =
      (state.wipersOn ? 'WIPERS ON' : 'WIPERS') +
      (isSolo ? ' <kbd class="key-hint solo-key">V</kbd>' : '');

    els.indLights.classList.toggle('on', state.lightsMode === 1);
    els.indLights.classList.toggle('high', state.lightsMode === 2);
    els.indLights.innerHTML =
      (state.lightsMode === 2 ? 'HIGH BEAM' : state.lightsMode === 1 ? 'LIGHTS ON' : 'LIGHTS') +
      (isSolo ? ' <kbd class="key-hint solo-key">L</kbd>' : '');

    // Live drift / understeer grip feedback badge!
    if (state.drifting) {
      els.indSlip.textContent = 'OVERSTEER';
      els.indSlip.className = 'ind-chip slip-chip drift';
    } else if (state.understeering) {
      els.indSlip.textContent = 'UNDERSTEER';
      els.indSlip.className = 'ind-chip slip-chip understeer';
    } else {
      els.indSlip.className = 'ind-chip slip-chip hidden';
    }

    if (isSolo && showSoloCards && stage) {
      const chain = findUpcomingNoteChain(stage.paceNotes, state.distAlongStage);
      if (chain.length > 0) {
        const lang = getLang();
        const key = `${lang}:${chain.map((n) => n.id).join(',')}`;
        if (key !== lastSoloKey) {
          lastSoloKey = key;
          els.soloStrip.innerHTML = chain
            .map((note, idx) => {
              const loc = localizeNote(note, lang);
              const isPrimary = idx === 0;
              const svgSize = isPrimary ? 34 : 26;
              const numText = note.type === 'turn' ? loc.glyph : '';
              const modsHtml = (note.symbols || [])
                .slice(0, isPrimary ? 4 : 2)
                .map((s) => `<span class="sym-pill${s.warn ? ' warn' : ''}">${s.sym}</span>`)
                .join('');

              let linkHtml = '';
              if (idx > 0) {
                const prev = chain[idx - 1];
                const isInto = prev.gapToNext <= 35;
                linkHtml = `<span class="solo-chain-link${isInto ? ' is-into' : ''}">${isInto ? '→' : `${prev.gapToNext}m`}</span>`;
              }

              return `
                ${linkHtml}
                <div class="solo-symbol-card${isPrimary ? '' : ' secondary'}">
                  <div class="symbol-plaque sev-${note.severity}">
                    <div class="symbol-svg">${paceNoteSvg(note, svgSize)}</div>
                    ${numText ? `<div class="symbol-num">${numText}</div>` : ''}
                  </div>
                  ${
                    isPrimary
                      ? `<div class="symbol-meta">
                           <div class="symbol-mods">${modsHtml}</div>
                           <div class="symbol-dist" id="solo-primary-dist"></div>
                         </div>`
                      : modsHtml
                        ? `<div class="symbol-mods">${modsHtml}</div>`
                        : ''
                  }
                </div>
              `;
            })
            .join('');
        }

        const primaryDistEl = els.soloStrip.querySelector('#solo-primary-dist');
        if (primaryDistEl) {
          const distTo = Math.max(0, Math.round(chain[0].startDist - state.distAlongStage));
          primaryDistEl.textContent = distTo <= 12 ? t('nowWord') : `${distTo}m`;
        }
      }
    }
  }

  return {
    input,
    show,
    hide,
    setShowCards,
    showAlert,
    update,
  };
}

export function findUpcomingNote(notes, distAlongStage) {
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].endDist > distAlongStage + 4) {
      return notes[i];
    }
  }
  return notes[notes.length - 1] || null;
}

/**
 * Returns the primary upcoming note plus up to 2 closely chained follow-up notes
 * whenever consecutive gaps are <= 105m (so continuous S-bends & combos are visible together!).
 */
export function findUpcomingNoteChain(notes, distAlongStage) {
  let startIdx = notes.length - 1;
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].endDist > distAlongStage + 4) {
      startIdx = i;
      break;
    }
  }
  const first = notes[startIdx];
  if (!first) return [];

  const chain = [first];
  let cursor = startIdx;
  while (chain.length < 3 && cursor < notes.length - 1) {
    const cur = notes[cursor];
    const next = notes[cursor + 1];
    // Include next note if it's closely linked (<= 105m gap) or starts within 150m of car
    if (cur.gapToNext <= 105 || next.startDist - distAlongStage <= 145) {
      chain.push(next);
      cursor++;
    } else {
      break;
    }
  }
  return chain;
}
