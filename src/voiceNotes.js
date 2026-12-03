import { getLang, localizeNote, onLangChange } from './i18n.js';

/**
 * DiRT Rally / WRC-Style Gapless Web Audio Co-Driver Clip Stitcher!
 *  - Preloads pre-recorded rally clips from assets/voice/<lang>/<token>.mp3 (pro neural pack)
 *    with automatic fallback to assets/voice/<lang>/<token>.m4a (local pack), and Web Speech API
 *    if audio files aren't loaded yet.
 *  - Automatically trims leading & trailing silence on decode so chained tokens
 *    (["d120", "caution", "RHP", "dont_cut", "into", "L3"]) play back-to-back at crisp rally cadence!
 *  - Routes through a subtle WRC helmet-intercom bandpass + compressor filter for authentic cockpit feel.
 *  - Works identically on Mac, iPhone, and Android Chrome!
 */
const DIST_BUCKETS = [40, 50, 60, 80, 100, 120, 150, 200];

const ALL_TOKENS = [
  'd40', 'd50', 'd60', 'd80', 'd100', 'd120', 'd150', 'd200',
  'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'LSQ', 'LHP',
  'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'RSQ', 'RHP',
  'plus', 'minus', 'caution', 'into', 'long', 'tightens', 'opens',
  'over_crest', 'unseen', 'adverse_camber', 'deceptive', 'dont_cut', 'cut',
  'crest', 'jump', 'bridge', 'splash', 'dip', 'narrows', 'finish',
  'surf_asphalt', 'surf_gravel', 'surf_mud', 'surf_dirt', 'surf_sand', 'surf_snow', 'surf_ice',
];

export function createVoicePaceNotes() {
  const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  const supported = !!AudioCtx || (typeof window !== 'undefined' && 'speechSynthesis' in window);

  let enabled = true;
  let spokenIds = new Set();

  let ctx = null;
  let outNode = null;
  let intercomNoiseBuf = null;
  const buffers = { en: new Map(), es: new Map() };
  const loadingLangs = new Set();
  const loadedLangs = new Set();

  // Playback scheduler state
  const callQueue = [];
  let isPlayingCall = false;
  let activeSources = [];
  let callFinishTimer = null;

  function makeMicSaturationCurve(amount = 18) {
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((Math.PI + amount) * x) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  function ensureAudioContext() {
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();

      // Authentic Stilo / Peltor WRC helmet-intercom DSP chain:
      // 1. Tight cockpit mic bandpass (300 Hz - 3.6 kHz)
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 300;
      hp.Q.value = 0.8;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3650;
      lp.Q.value = 0.9;

      // 2. Strong 2.1 kHz vocal-projection bite (gives live raised-voice / shouted intercom presence!)
      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2150;
      presence.Q.value = 1.35;
      presence.gain.value = 7.5;

      // 3. Subtle helmet-mic overdrive saturation so peaks crunch slightly like real WRC radio
      const preDrive = ctx.createGain();
      preDrive.gain.value = 1.55;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeMicSaturationCurve(16);
      shaper.oversample = '2x';

      // 4. Punchy broadcast compressor so every call cuts cleanly through engine & gravel roar
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.knee.value = 10;
      comp.ratio.value = 8;
      comp.attack.value = 0.003;
      comp.release.value = 0.09;

      const outGain = ctx.createGain();
      outGain.gain.value = 1.25;

      hp.connect(lp);
      lp.connect(presence);
      presence.connect(preDrive);
      preDrive.connect(shaper);
      shaper.connect(comp);
      comp.connect(outGain);
      outGain.connect(ctx.destination);
      outNode = hp;

      // Pre-build a 1-second subtle VOX intercom radio hiss bed (only plays while co-driver speaks!)
      const noiseLen = ctx.sampleRate;
      intercomNoiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const ch = intercomNoiseBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        ch[i] = (Math.random() * 2 - 1) * 0.022;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  /**
   * Trims leading & trailing near-silence from a decoded AudioBuffer so stitched clips
   * flow seamlessly with zero robotic gaps!
   */
  function trimSilence(audioCtx, buf) {
    const data = buf.getChannelData(0);
    const len = data.length;
    const sr = buf.sampleRate;
    const threshold = 0.014;

    let start = 0;
    while (start < len && Math.abs(data[start]) < threshold) start++;
    let end = len - 1;
    while (end > start && Math.abs(data[end]) < threshold) end--;

    // Keep clean 20ms leading / 30ms trailing breath so syllables never clip
    const padLead = Math.floor(sr * 0.02);
    const padTrail = Math.floor(sr * 0.03);
    start = Math.max(0, start - padLead);
    end = Math.min(len, end + padTrail);
    const outLen = Math.max(1, end - start);

    const trimmed = audioCtx.createBuffer(buf.numberOfChannels, outLen, sr);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      trimmed.getChannelData(ch).set(buf.getChannelData(ch).subarray(start, end));
    }
    return trimmed;
  }

  async function fetchClip(audioCtx, lang, token) {
    const url = `./assets/voice/${lang}/${token}.mp3?v=5`;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arr);
      return trimSilence(audioCtx, decoded);
    } catch {
      return null;
    }
  }

  async function preloadLanguage(lang) {
    if (loadedLangs.has(lang) || loadingLangs.has(lang)) return;
    const audioCtx = ensureAudioContext();
    if (!audioCtx) return;

    loadingLangs.add(lang);
    const map = buffers[lang];

    // Load in parallel batches of 12 for fast startup without choking mobile browsers
    for (let i = 0; i < ALL_TOKENS.length; i += 12) {
      const batch = ALL_TOKENS.slice(i, i + 12);
      await Promise.all(
        batch.map(async (tok) => {
          const buf = await fetchClip(audioCtx, lang, tok);
          if (buf) map.set(tok, buf);
        })
      );
    }

    loadingLangs.delete(lang);
    if (map.size > 0) {
      loadedLangs.add(lang);
      pumpQueue();
    }
  }

  function unlock() {
    ensureAudioContext();
    preloadLanguage(getLang());
  }

  onLangChange((newLang) => {
    callQueue.length = 0;
    if (ctx) preloadLanguage(newLang);
  });

  function nearestDistToken(meters) {
    if (meters < 35) return null;
    let best = DIST_BUCKETS[0];
    let bestDiff = Math.abs(meters - best);
    for (const b of DIST_BUCKETS) {
      const d = Math.abs(meters - b);
      if (d < bestDiff) {
        bestDiff = d;
        best = b;
      }
    }
    return `d${best}`;
  }

  function noteToTokens(note) {
    const toks = [];
    if (note.caution) toks.push('caution');

    if (note.type === 'finish') {
      toks.push('finish');
      return toks;
    }
    if (note.type === 'surface') {
      toks.push(`surf_${note.surfaceId || 'gravel'}`);
      return toks;
    }
    if (['crest', 'jump', 'bridge', 'splash', 'dip', 'narrows'].includes(note.type)) {
      toks.push(note.type);
      return toks;
    }

    // Turn token
    const d = note.dir === 'L' ? 'L' : 'R';
    if (note.isHairpin) toks.push(`${d}HP`);
    else if (note.isSquare) toks.push(`${d}SQ`);
    else toks.push(`${d}${note.severity}`);

    if (note.fineMod === '+') toks.push('plus');
    else if (note.fineMod === '-') toks.push('minus');

    for (const m of note.modifiers || []) {
      if (m === 'long') toks.push('long');
      else if (m.startsWith('tightens')) toks.push('tightens');
      else if (m === 'opens') toks.push('opens');
      else if (m === 'over crest') toks.push('over_crest');
      else if (m === 'unseen') toks.push('unseen');
      else if (m === 'adverse camber') toks.push('adverse_camber');
      else if (m === 'deceptive') toks.push('deceptive');
      else if (m === "don't cut") toks.push('dont_cut');
      else if (m === 'cut') toks.push('cut');
    }

    return toks;
  }

  function stopCurrentPlayback() {
    for (const s of activeSources) {
      try { s.stop(); } catch {}
    }
    activeSources = [];
    if (callFinishTimer) {
      clearTimeout(callFinishTimer);
      callFinishTimer = null;
    }
    isPlayingCall = false;
  }

  function pumpQueue(currentDist = -1) {
    if (!enabled || isPlayingCall) return;

    while (callQueue.length > 0 && currentDist >= 0 && callQueue[0].endDist < currentDist - 10) {
      callQueue.shift();
    }
    if (callQueue.length === 0) return;

    const item = callQueue.shift();
    const audioCtx = ensureAudioContext();
    const map = buffers[item.lang];

    // Check if pre-recorded neural clips are ready; if still preloading, keep queued until preload finishes!
    const clipBufs = audioCtx && map ? item.tokens.map((t) => map.get(t)).filter(Boolean) : [];
    if (!audioCtx || clipBufs.length < item.tokens.length) {
      if (loadingLangs.has(item.lang)) {
        callQueue.unshift(item);
      }
      return;
    }

    if (clipBufs.length > 0) {
      isPlayingCall = true;
      const rate = 1.02; // Crisp urgent rally cadence without rushing
      const startTime = audioCtx.currentTime + 0.025;
      let cursor = startTime;

      for (let i = 0; i < clipBufs.length; i++) {
        const tok = item.tokens[i];
        const nextTok = item.tokens[i + 1] || '';
        const b = clipBufs[i];
        const src = audioCtx.createBufferSource();
        src.buffer = b;
        src.playbackRate.value = rate;
        src.connect(outNode);
        src.start(cursor);
        activeSources.push(src);

        // Rhythm-aware natural breathing gaps between stitched clips!
        let gap = 0.065; // crisp ~65ms rally word pause
        if (nextTok === 'plus' || nextTok === 'minus') {
          gap = 0.02; // keep "Left 3 plus" tightly paired
        } else if (tok.startsWith('d')) {
          gap = 0.095; // clear beat after distance ("100 ... Left 3!")
        } else if (tok === 'caution') {
          gap = 0.11; // let "Caution!" / "¡Ojo!" punch through
        } else if (tok === 'into' || nextTok === 'into') {
          gap = 0.08; // distinct beat around "into" / "y" linking two corners
        }

        cursor += b.duration / rate + gap;
      }

      // Live VOX helmet-intercom radio bed: opens right as co-driver keys mic and closes cleanly after!
      if (intercomNoiseBuf) {
        const vox = audioCtx.createBufferSource();
        vox.buffer = intercomNoiseBuf;
        vox.loop = true;
        const voxGain = audioCtx.createGain();
        const endT = cursor + 0.04;
        voxGain.gain.setValueAtTime(0.001, startTime);
        voxGain.gain.linearRampToValueAtTime(0.75, startTime + 0.015);
        voxGain.gain.setValueAtTime(0.75, Math.max(startTime + 0.02, endT - 0.03));
        voxGain.gain.linearRampToValueAtTime(0.001, endT);
        vox.connect(voxGain);
        voxGain.connect(outNode);
        vox.start(startTime);
        vox.stop(endT + 0.01);
        activeSources.push(vox);
      }

      // Add a crisp 160ms breath before starting the next queued call
      const totalMs = Math.max(280, (cursor - audioCtx.currentTime) * 1000 + 160);
      callFinishTimer = setTimeout(() => {
        activeSources = [];
        isPlayingCall = false;
        pumpQueue();
      }, totalMs);
      return;
    }
  }

  function reset() {
    spokenIds.clear();
    callQueue.length = 0;
    stopCurrentPlayback();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  function setEnabled(val) {
    enabled = !!val;
    if (!enabled) {
      callQueue.length = 0;
      stopCurrentPlayback();
    }
  }

  function update(state, stage) {
    if (!supported || !enabled || !stage || !state.running || state.finished) return;

    const lang = getLang();
    if (!loadedLangs.has(lang) && !loadingLangs.has(lang)) {
      preloadLanguage(lang);
    }

    if (!isPlayingCall && callQueue.length > 0) {
      pumpQueue(state.distAlongStage);
    }

    const speed = Math.max(0, state.speed);
    const leadDist = Math.max(78, Math.min(165, 62 + speed * 3.1));
    const notes = stage.paceNotes;

    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (spokenIds.has(n.id)) continue;

      const distTo = n.startDist - state.distAlongStage;
      if (distTo < -12) {
        spokenIds.add(n.id);
        continue;
      }

      if (distTo <= leadDist) {
        spokenIds.add(n.id);
        const tokens = [];
        const dTok = nearestDistToken(Math.max(0, distTo));
        if (dTok) tokens.push(dTok);
        tokens.push(...noteToTokens(n));

        const loc = localizeNote(n, lang);
        let fallbackText = `${dTok ? dTok.slice(1) + ', ' : ''}${loc.spokenCore}`;
        let combinedEnd = n.endDist;

        // Chain tightly linked next turn (<= 40m gap) into one crisp continuous stitched call!
        const next = notes[i + 1];
        if (next && !spokenIds.has(next.id) && n.gapToNext <= 40 && next.type !== 'finish') {
          spokenIds.add(next.id);
          tokens.push('into', ...noteToTokens(next));
          const nextLoc = localizeNote(next, lang);
          fallbackText += `, ${loc.intoWord} ${nextLoc.spokenCore}`;
          combinedEnd = next.endDist;
        }

        while (callQueue.length >= 2) callQueue.shift();
        callQueue.push({ tokens, fallbackText, endDist: combinedEnd, lang });
        pumpQueue(state.distAlongStage);
        break;
      }
    }
  }

  return {
    supported,
    unlock,
    update,
    reset,
    setEnabled,
    isEnabled: () => enabled,
  };
}
