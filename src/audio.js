/**
 * Sample-Driven WRC Rally Audio Engine (100% Real Recorded Samples + Punchy Shift/Turbo FX):
 *  - Dual crossfaded real engine loops (engine_idle.mp3 + engine_accel.mp3) pitch-shifted smoothly by RPM & load
 *  - Real sampled turbocharger spool (turbo_spool.m4a) + WRC blow-off flutter & exhaust shift pops
 *  - Real recorded asphalt tire screech (tire_screech.mp3) when drifting/braking on pavement
 *  - Real recorded gravel/dirt crunch (gravel_loop.m4a) on loose surfaces
 *  - Real recorded water splash (water_splash.m4a) through water crossings & rain puddles
 *  - Real recorded rain-on-car-glass (rain_loop.m4a) & outdoor stadium crowd cheering (crowd_cheer.m4a)
 */
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;

  // Real sampled loop handles
  let idleSrc = null;
  let idleGain = null;
  let accelSrc = null;
  let accelGain = null;
  let engineFilter = null;

  let turboSrc = null;
  let turboGain = null;

  let screechSrc = null;
  let screechGain = null;

  let gravelSrc = null;
  let gravelGain = null;
  let gravelFilter = null;

  let rainGain = null;
  let rainLoaded = false;

  let crowdGain = null;
  let crowdFilter = null;
  let crowdLoaded = false;

  // Buffers for one-shots (water splash & exhaust/turbo transients)
  let waterSplashBuf = null;
  let noiseBuf = null;

  // Dynamic trackers
  let turboBoost = 0;
  let prevGear = 1;
  let prevThrottle = 0;
  let lastPopTime = -10;
  let lastFlutterTime = -10;
  let lastSplashTime = -10;
  let lastHornTime = -10;

  let muted = false;
  let started = false;

  function loadBuffer(url) {
    return fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && ctx ? ctx.decodeAudioData(arr) : null))
      .catch(() => null);
  }

  function startLoopNode(buf, dest, initialRate = 1.0) {
    if (!buf || !ctx || !dest) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = initialRate;
    src.connect(dest);
    src.start(0, Math.random() * Math.min(0.4, buf.duration * 0.3));
    return src;
  }

  function ensureStarted() {
    if (started) {
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.34; // Rich & clear while keeping co-driver voice notes prominent
    masterGain.connect(ctx.destination);

    // Compact noise buffer only for crisp exhaust pop / turbo blow-off bursts
    const bufLen = ctx.sampleRate * 1.2;
    noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) nd[i] = Math.random() * 2 - 1;

    // 1. Engine Bus (real idle + real acceleration sample crossfade through warm load filter)
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 1800;
    engineFilter.connect(masterGain);

    idleGain = ctx.createGain();
    idleGain.gain.value = 0;
    idleGain.connect(engineFilter);

    accelGain = ctx.createGain();
    accelGain.gain.value = 0;
    accelGain.connect(engineFilter);

    loadBuffer('./assets/audio/engine_idle.mp3?v=2').then((buf) => {
      idleSrc = startLoopNode(buf, idleGain, 0.85);
    });
    loadBuffer('./assets/audio/engine_accel.mp3?v=2').then((buf) => {
      accelSrc = startLoopNode(buf, accelGain, 0.85);
    });

    // 2. Real Turbo Spool Loop
    const turboHP = ctx.createBiquadFilter();
    turboHP.type = 'highpass';
    turboHP.frequency.value = 1100;
    turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboHP.connect(turboGain);
    turboGain.connect(masterGain);

    loadBuffer('./assets/audio/turbo_spool.m4a?v=2').then((buf) => {
      turboSrc = startLoopNode(buf, turboHP, 1.0);
    });

    // 3. Real Pavement Drift Tire Screech Loop
    screechGain = ctx.createGain();
    screechGain.gain.value = 0;
    screechGain.connect(masterGain);

    loadBuffer('./assets/audio/tire_screech.mp3?v=2').then((buf) => {
      screechSrc = startLoopNode(buf, screechGain, 1.0);
    });

    // 4. Real Gravel / Dirt Crunch Loop
    gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'bandpass';
    gravelFilter.frequency.value = 1800;
    gravelFilter.Q.value = 0.55;
    gravelGain = ctx.createGain();
    gravelGain.gain.value = 0;
    gravelFilter.connect(gravelGain);
    gravelGain.connect(masterGain);

    loadBuffer('./assets/audio/gravel_loop.m4a?v=2').then((buf) => {
      gravelSrc = startLoopNode(buf, gravelFilter, 1.0);
    });

    // 5. Real Water Splash One-Shot Buffer
    loadBuffer('./assets/audio/water_splash.m4a?v=2').then((buf) => {
      waterSplashBuf = buf;
    });

    // 6. Real Rain-on-Car-Glass Loop
    rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainGain.connect(masterGain);

    loadBuffer('./assets/audio/rain_loop.m4a?v=2').then((buf) => {
      if (startLoopNode(buf, rainGain, 1.0)) rainLoaded = true;
    });

    // 7. Real Outdoor Stadium Crowd Roar Loop
    crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = 'lowpass';
    crowdFilter.frequency.value = 2600;
    crowdGain = ctx.createGain();
    crowdGain.gain.value = 0;
    crowdFilter.connect(crowdGain);
    crowdGain.connect(masterGain);

    loadBuffer('./assets/audio/crowd_cheer.m4a?v=2').then((buf) => {
      if (startLoopNode(buf, crowdFilter, 1.0)) crowdLoaded = true;
    });

    started = true;
  }

  function playWaterSplash(speed = 15) {
    if (!started || !ctx || muted || !waterSplashBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = waterSplashBuf;
    src.playbackRate.value = 0.88 + Math.min(0.32, speed * 0.008) + (Math.random() - 0.5) * 0.12;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.65, 0.24 + speed * 0.015), now);
    g.gain.exponentialRampToValueAtTime(0.01, now + Math.min(1.1, waterSplashBuf.duration));
    src.connect(g);
    g.connect(masterGain);
    src.start(now);
  }

  function playExhaustPop(intensity = 0.85, delay = 0) {
    if (!started || !ctx || muted || !noiseBuf) return;
    const now = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118 + Math.random() * 24, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.07);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.42 * intensity, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.085);

    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680 + Math.random() * 380, now);
    bp.Q.value = 0.85;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.38 * intensity, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    nSrc.connect(bp);
    bp.connect(ng);
    ng.connect(masterGain);
    nSrc.start(now, Math.random() * 0.8, 0.085);
  }

  function playTurboFlutter(boost = 0.75) {
    if (!started || !ctx || muted || !noiseBuf) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const t0 = now + i * 0.068;
      const decay = 1 - i * 0.22;
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = noiseBuf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3100 - i * 360, t0);
      bp.frequency.exponentialRampToValueAtTime(1450 - i * 160, t0 + 0.056);
      bp.Q.value = 7.0;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.22 * boost * decay, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.06);

      nSrc.connect(bp);
      bp.connect(g);
      g.connect(masterGain);
      nSrc.start(t0, Math.random() * 0.8, 0.065);
    }
  }

  function updateEngine(state, isActive, stage = null) {
    if (!started || !ctx) return;
    const now = ctx.currentTime;

    // Rain-on-car-glass ambience whenever Rain & Mud is active (non-snow)
    const isRaining = !!stage && (stage.weather?.rain || 0) >= 0.5 && stage.theme?.id !== 'snow';
    if (rainGain) {
      const spdBoost = Math.min(0.24, Math.abs(state?.speed || 0) * 0.007);
      const rainTarget = !muted && rainLoaded && isRaining ? 0.34 + spdBoost : 0;
      rainGain.gain.setTargetAtTime(rainTarget, now, 0.22);
    }

    if (!isActive || muted || !state) {
      idleGain?.gain.setTargetAtTime(0, now, 0.08);
      accelGain?.gain.setTargetAtTime(0, now, 0.08);
      turboGain?.gain.setTargetAtTime(0, now, 0.08);
      screechGain?.gain.setTargetAtTime(0, now, 0.08);
      gravelGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const rpm = Math.max(0.12, Math.min(1, state.rpm || 0.2));
    const speed = Math.abs(state.speed || 0);
    const latSpeed = Math.abs(state.lateralSpeed || 0);
    const slip = Math.abs(state.slipAngle || 0);
    const thr = typeof state.throttle === 'number' ? state.throttle : (rpm > 0.35 && !state.braking ? 0.75 : 0);
    const curGear = typeof state.gear === 'number' ? state.gear : 1;
    const surfId = state.surfaceId || stage?.theme?.surface || 'gravel';

    // 1. Crossfade Real Idle & High-RPM Race Engine Samples!
    const loadMix = Math.max(0, Math.min(1, rpm * 0.8 + thr * 0.35 - 0.12));
    if (idleSrc && idleGain) {
      idleSrc.playbackRate.setTargetAtTime(0.75 + rpm * 0.92, now, 0.045);
      idleGain.gain.setTargetAtTime((1 - loadMix * 0.65) * 0.42, now, 0.06);
    }
    if (accelSrc && accelGain) {
      accelSrc.playbackRate.setTargetAtTime(0.62 + rpm * 1.08 + (thr * 0.08), now, 0.045);
      accelGain.gain.setTargetAtTime(loadMix * (0.28 + thr * 0.24), now, 0.05);
    }
    engineFilter.frequency.setTargetAtTime(1100 + rpm * 2800 + thr * 1800, now, 0.06);

    // 2. Real Turbo Spool + Shift Pops & WRC Blow-Off Flutter!
    const targetBoost = thr > 0.25 && rpm > 0.34 ? Math.min(1, (rpm - 0.25) * 1.3 * thr) : 0;
    turboBoost += (targetBoost - turboBoost) * (targetBoost > turboBoost ? 0.10 : 0.22);
    if (turboSrc && turboGain) {
      turboSrc.playbackRate.setTargetAtTime(0.82 + turboBoost * 0.75 + rpm * 0.2, now, 0.06);
      turboGain.gain.setTargetAtTime(turboBoost * 0.14, now, 0.07);
    }

    const gearShifted = curGear !== prevGear && speed > 7;
    const upshift = gearShifted && curGear > prevGear;
    const hardDownshift = gearShifted && curGear < prevGear && rpm > 0.45;
    const throttleLift = prevThrottle > 0.55 && thr < 0.15 && rpm > 0.55 && speed > 10;

    if (upshift && now - lastPopTime > 0.22) {
      lastPopTime = now;
      playExhaustPop(0.88, 0);
      if (turboBoost > 0.30 && now - lastFlutterTime > 0.35) {
        lastFlutterTime = now;
        playTurboFlutter(turboBoost);
      }
      turboBoost *= 0.35;
    } else if (hardDownshift && now - lastPopTime > 0.25) {
      lastPopTime = now;
      playExhaustPop(0.75, 0);
      playExhaustPop(0.55, 0.09);
    } else if (throttleLift && now - lastPopTime > 0.45) {
      lastPopTime = now;
      playExhaustPop(0.70, 0);
      if (Math.random() < 0.72) playExhaustPop(0.50, 0.085);
      if (turboBoost > 0.28 && now - lastFlutterTime > 0.45) {
        lastFlutterTime = now;
        playTurboFlutter(turboBoost);
      }
      turboBoost *= 0.25;
    }
    prevGear = curGear;
    prevThrottle = thr;

    // 3. Real Surface Audio: Gravel/Dirt Crunch vs Asphalt Tire Screech!
    const isAsphalt = surfId === 'asphalt' && !state.offRoad;
    const slideEnergy = Math.min(1, slip * 2.6 + latSpeed * 0.08 + (state.braking && speed > 10 ? 0.35 : 0));

    if (!isAsphalt && !state.airborne && speed > 3) {
      const baseRoll = Math.min(0.16, speed * 0.005);
      const slideAdd = slideEnergy * (state.offRoad ? 0.36 : 0.28);
      const surfFreq = surfId === 'mud' ? 950 : surfId === 'snow' || surfId === 'ice' ? 2400 : surfId === 'sand' ? 1250 : 1850;
      gravelFilter.frequency.setTargetAtTime(surfFreq + speed * 25, now, 0.06);
      if (gravelSrc) gravelSrc.playbackRate.setTargetAtTime(0.82 + Math.min(0.65, speed * 0.018), now, 0.06);
      gravelGain.gain.setTargetAtTime(baseRoll + slideAdd, now, 0.06);
    } else {
      gravelGain.gain.setTargetAtTime(0, now, 0.07);
    }

    if (isAsphalt && !state.airborne && speed > 6 && (slip > 0.12 || state.drifting || (state.braking && speed > 14))) {
      const screechAmt = Math.min(0.45, Math.max(0, (slip - 0.08) * 0.9) + (state.drifting ? 0.18 : 0) + (state.braking ? 0.12 : 0));
      if (screechSrc) screechSrc.playbackRate.setTargetAtTime(0.88 + Math.min(0.45, slip * 0.4 + speed * 0.006), now, 0.05);
      screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);
    } else {
      screechGain.gain.setTargetAtTime(0, now, 0.06);
    }

    // 4. Real Water Splash One-Shots when blasting through splashes or puddles!
    if (state.inSplash && !state.airborne && speed > 4.5 && now - lastSplashTime > 0.42) {
      lastSplashTime = now;
      playWaterSplash(speed);
    }
  }

  function playRallyAirhorn(intensity = 0.8) {
    if (!started || !ctx || muted) return;
    const now = ctx.currentTime;
    const dur = 0.42 + Math.random() * 0.22;
    const fBase = 370 + Math.random() * 45;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09 * intensity, now + 0.03);
    g.gain.setValueAtTime(0.08 * intensity, now + dur * 0.72);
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
    crowdGain.gain.setTargetAtTime(clamped * 0.78, now, 0.18);
    crowdFilter.frequency.setTargetAtTime(1400 + clamped * 5200, now, 0.2);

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
    playTone(go ? 880 : 440, go ? 0.35 : 0.16, 'triangle', 0.50);
  }

  function playAlert(kind) {
    if (kind === 'brake') {
      playTone(760, 0.09, 'square', 0.36, 0);
      playTone(760, 0.09, 'square', 0.36, 0.12);
      playTone(920, 0.14, 'square', 0.40, 0.24);
    } else if (kind === 'caution') {
      playTone(580, 0.12, 'triangle', 0.45, 0);
      playTone(740, 0.16, 'triangle', 0.45, 0.14);
    } else if (kind === 'flatout') {
      playTone(523, 0.1, 'sine', 0.40, 0);
      playTone(659, 0.1, 'sine', 0.40, 0.09);
      playTone(784, 0.18, 'sine', 0.45, 0.18);
    } else {
      playTone(420, 0.07, 'sine', 0.25, 0);
    }
  }

  function playFinish() {
    playTone(523.25, 0.15, 'triangle', 0.45, 0);
    playTone(659.25, 0.15, 'triangle', 0.45, 0.14);
    playTone(783.99, 0.15, 'triangle', 0.45, 0.28);
    playTone(1046.5, 0.45, 'triangle', 0.50, 0.42);
  }

  function playPageFlip() {
    ensureStarted();
    if (!ctx || muted || !noiseBuf) return;
    const now = ctx.currentTime;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1800, now);
    hp.frequency.exponentialRampToValueAtTime(3400, now + 0.10);
    hp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.10);
    nSrc.connect(hp);
    hp.connect(g);
    g.connect(masterGain);
    nSrc.start(now, 0, 0.11);
  }

  function setMuted(val) {
    muted = !!val;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.34, ctx.currentTime, 0.05);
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
