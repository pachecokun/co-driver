/**
 * Lightweight Web Audio synthesizer for rally engine, gravel skid, countdown beeps,
 * and Co-Driver alert chimes — zero audio file downloads, mixed softly under voice chat.
 */
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineFilter = null;
  let engineGain = null;
  let skidGain = null;
  let crowdGain = null;
  let crowdFilter = null;
  let crowdLoaded = false;
  let lastHornTime = -10;
  let muted = false;
  let started = false;

  function ensureStarted() {
    if (started) {
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.22; // gentle so partner voice chat is crystal clear
    masterGain.connect(ctx.destination);

    // Rally engine synth (dual detuned sawtooth/triangle through warm lowpass filter)
    engineOsc1 = ctx.createOscillator();
    engineOsc2 = ctx.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc2.type = 'triangle';
    engineOsc1.frequency.value = 55;
    engineOsc2.frequency.value = 110;

    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 260;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0;

    engineOsc1.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);

    engineOsc1.start();
    engineOsc2.start();

    // Gravel / Drift noise buffer
    const bufLen = ctx.sampleRate * 1.5;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 850;
    band.Q.value = 0.8;

    skidGain = ctx.createGain();
    skidGain.gain.value = 0;

    noiseSrc.connect(band);
    band.connect(skidGain);
    skidGain.connect(masterGain);
    noiseSrc.start();

    // Real Recorded Public-Domain Cheering Crowd Loop (zero static/white-noise hiss!)
    crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = 'lowpass';
    crowdFilter.frequency.value = 2600;

    crowdGain = ctx.createGain();
    crowdGain.gain.value = 0;

    crowdFilter.connect(crowdGain);
    crowdGain.connect(masterGain);

    fetch('./assets/audio/crowd_cheer.m4a?v=2')
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && ctx ? ctx.decodeAudioData(arr) : null))
      .then((buf) => {
        if (!buf || !ctx || !crowdFilter) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(crowdFilter);
        src.start();
        crowdLoaded = true;
      })
      .catch(() => {});

    started = true;
  }

  function updateEngine(state, isActive) {
    if (!started || !ctx) return;
    const now = ctx.currentTime;
    if (!isActive || muted) {
      engineGain.gain.setTargetAtTime(0, now, 0.08);
      skidGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const baseFreq = 48 + state.rpm * 115 + Math.abs(state.speed) * 0.9;
    engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.04);
    engineFilter.frequency.setTargetAtTime(220 + state.rpm * 620, now, 0.05);
    engineGain.gain.setTargetAtTime(0.18 + state.rpm * 0.18, now, 0.05);

    const skidTarget = state.drifting || (state.offRoad && Math.abs(state.speed) > 8) ? 0.22 : 0;
    skidGain.gain.setTargetAtTime(skidTarget, now, 0.06);
  }

  function playRallyAirhorn(intensity = 0.8) {
    if (!started || !ctx || muted) return;
    const now = ctx.currentTime;
    const dur = 0.42 + Math.random() * 0.22;
    const fBase = 370 + Math.random() * 45;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11 * intensity, now + 0.03);
    g.gain.setValueAtTime(0.10 * intensity, now + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1650;
    lp.connect(g);
    g.connect(masterGain);

    for (const ratio of [1.0, 1.26]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(fBase * ratio, now);
      // Slight natural Doppler drop as the rally car screams past the fan!
      osc.frequency.exponentialRampToValueAtTime(fBase * ratio * 0.91, now + dur);
      osc.connect(lp);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }
  }

  function updateCrowd(intensity, isActive) {
    if (!started || !ctx || !crowdGain) return;
    const now = ctx.currentTime;
    if (!isActive || muted || !crowdLoaded || intensity <= 0.02) {
      crowdGain.gain.setTargetAtTime(0, now, 0.24);
      return;
    }

    const clamped = Math.max(0, Math.min(1, intensity));
    // Smooth distance-filtered cheering swell as you blast into a packed spectator zone!
    crowdGain.gain.setTargetAtTime(clamped * 0.92, now, 0.18);
    crowdFilter.frequency.setTargetAtTime(1400 + clamped * 5200, now, 0.2);

    // Occasional rally fan airhorn blast inside packed fan zones!
    if (clamped > 0.62 && now - lastHornTime > 4.8 && Math.random() < 0.024) {
      lastHornTime = now;
      playRallyAirhorn(clamped);
    }
  }

  function playTone(freq, duration = 0.14, type = 'sine', vol = 0.4, delay = 0) {
    ensureStarted();
    if (!ctx || muted) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playCountdown(go = false) {
    playTone(go ? 880 : 440, go ? 0.35 : 0.16, 'triangle', 0.55);
  }

  function playAlert(kind) {
    if (kind === 'brake') {
      playTone(760, 0.09, 'square', 0.4, 0);
      playTone(760, 0.09, 'square', 0.4, 0.12);
      playTone(920, 0.14, 'square', 0.45, 0.24);
    } else if (kind === 'caution') {
      playTone(580, 0.12, 'triangle', 0.5, 0);
      playTone(740, 0.16, 'triangle', 0.5, 0.14);
    } else if (kind === 'flatout') {
      playTone(523, 0.1, 'sine', 0.45, 0);
      playTone(659, 0.1, 'sine', 0.45, 0.09);
      playTone(784, 0.18, 'sine', 0.5, 0.18);
    } else {
      playTone(420, 0.07, 'sine', 0.28, 0);
    }
  }

  function playFinish() {
    playTone(523.25, 0.15, 'triangle', 0.5, 0);
    playTone(659.25, 0.15, 'triangle', 0.5, 0.14);
    playTone(783.99, 0.15, 'triangle', 0.5, 0.28);
    playTone(1046.5, 0.45, 'triangle', 0.55, 0.42);
  }

  function playPageFlip() {
    ensureStarted();
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    const dur = 0.11;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      const env = Math.sin((i / ch.length) * Math.PI);
      ch[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1800, now);
    hp.frequency.exponentialRampToValueAtTime(3400, now + dur);
    hp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(masterGain);
    src.start(now);
  }

  function setMuted(val) {
    muted = !!val;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.22, ctx.currentTime, 0.05);
    }
  }

  return {
    ensureStarted,
    updateEngine,
    updateCrowd,
    playCountdown,
    playAlert,
    playFinish,
    playPageFlip,
    setMuted,
    isMuted: () => muted,
  };
}
