/**
 * Full WRC Rally Web Audio Soundscape:
 *  - Multi-harmonic boxer/inline-4 rally engine + warm exhaust overdrive + straight-cut gearbox whine
 *  - Turbocharger spool whistle + iconic WRC blow-off flutter ("stu-tu-tu!") on lift-off & shifts
 *  - Exhaust shift pops & anti-lag backfire bangs on upshifts, downshifts & high-RPM throttle lifts
 *  - Surface-aware tire audio: gravel/dirt crunch + wheel-well pebble pings vs asphalt drift tire screech
 *  - Pressurized water splash & rain-puddle whoosh
 *  - Real recorded rain-on-car-glass loop (rain_loop.m4a) + outdoor stadium crowd roar (crowd_cheer.m4a)
 */
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;

  // Engine & Drivetrain nodes
  let subOsc = null;
  let mainOsc1 = null;
  let mainOsc2 = null;
  let raspOsc = null;
  let raspGain = null;
  let exhaustLP = null;
  let engineGain = null;
  let gearWhineOsc = null;
  let gearWhineGain = null;

  // Turbo spool nodes
  let turboOsc = null;
  let turboGain = null;

  // Surface / Drift / Water nodes
  let noiseBuf = null;
  let gravelGain = null;
  let gravelFilter = null;
  let screechGain = null;
  let screechFilterA = null;
  let screechFilterB = null;
  let splashGain = null;
  let splashFilter = null;

  // Real Recorded Crowd & Rain loops
  let crowdGain = null;
  let crowdFilter = null;
  let crowdLoaded = false;
  let rainGain = null;
  let rainLoaded = false;

  // Dynamic state trackers for shifts, pops, flutter & pebble pings
  let turboBoost = 0;
  let prevGear = 1;
  let prevThrottle = 0;
  let lastPopTime = -10;
  let lastFlutterTime = -10;
  let lastPebbleTime = -10;
  let lastHornTime = -10;

  let muted = false;
  let started = false;

  function makeExhaustCurve() {
    const n = 512;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      // Warm asymmetric exhaust overdrive
      curve[i] = Math.tanh(x * 2.3 + 0.12 * x * x);
    }
    return curve;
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
    masterGain.gain.value = muted ? 0 : 0.28; // Balanced so co-driver voice notes & WebRTC chat cut through cleanly
    masterGain.connect(ctx.destination);

    // =========================================================
    // 1. MULTI-HARMONIC RALLY ENGINE + STRAIGHT-CUT GEARBOX WHINE
    // =========================================================
    subOsc = ctx.createOscillator();
    mainOsc1 = ctx.createOscillator();
    mainOsc2 = ctx.createOscillator();
    raspOsc = ctx.createOscillator();

    subOsc.type = 'triangle';
    mainOsc1.type = 'sawtooth';
    mainOsc2.type = 'sawtooth';
    raspOsc.type = 'sawtooth';

    const subMix = ctx.createGain();
    subMix.gain.value = 0.55;
    const mainMix = ctx.createGain();
    mainMix.gain.value = 0.34;
    raspGain = ctx.createGain();
    raspGain.gain.value = 0.14;

    const exhaustShaper = ctx.createWaveShaper();
    exhaustShaper.curve = makeExhaustCurve();
    exhaustShaper.oversample = '2x';

    const bodyPeak = ctx.createBiquadFilter();
    bodyPeak.type = 'peaking';
    bodyPeak.frequency.value = 185;
    bodyPeak.Q.value = 1.2;
    bodyPeak.gain.value = 5.5;

    exhaustLP = ctx.createBiquadFilter();
    exhaustLP.type = 'lowpass';
    exhaustLP.frequency.value = 320;
    exhaustLP.Q.value = 1.4;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0;

    subOsc.connect(subMix);
    mainOsc1.connect(mainMix);
    mainOsc2.connect(mainMix);
    raspOsc.connect(raspGain);

    subMix.connect(exhaustShaper);
    mainMix.connect(exhaustShaper);
    raspGain.connect(exhaustShaper);

    exhaustShaper.connect(bodyPeak);
    bodyPeak.connect(exhaustLP);
    exhaustLP.connect(engineGain);
    engineGain.connect(masterGain);

    subOsc.start();
    mainOsc1.start();
    mainOsc2.start();
    raspOsc.start();

    // Subtle straight-cut WRC sequential transmission whine
    gearWhineOsc = ctx.createOscillator();
    gearWhineOsc.type = 'triangle';
    gearWhineOsc.frequency.value = 520;
    const gearBP = ctx.createBiquadFilter();
    gearBP.type = 'bandpass';
    gearBP.frequency.value = 1200;
    gearBP.Q.value = 2.0;
    gearWhineGain = ctx.createGain();
    gearWhineGain.gain.value = 0;
    gearWhineOsc.connect(gearBP);
    gearBP.connect(gearWhineGain);
    gearWhineGain.connect(masterGain);
    gearWhineOsc.start();

    // =========================================================
    // 2. TURBOCHARGER SPOOL WHISTLE
    // =========================================================
    turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 1900;
    turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboOsc.connect(turboGain);
    turboGain.connect(masterGain);
    turboOsc.start();

    // =========================================================
    // 3. SHARED BROADBAND NOISE BUFFER (Gravel, Asphalt Screech, Water Splash)
    // =========================================================
    const bufLen = ctx.sampleRate * 2.0;
    noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    // 3a. Gravel / Dirt / Mud / Snow surface crunch
    const gravelSrc = ctx.createBufferSource();
    gravelSrc.buffer = noiseBuf;
    gravelSrc.loop = true;
    gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'bandpass';
    gravelFilter.frequency.value = 1450;
    gravelFilter.Q.value = 0.75;
    gravelGain = ctx.createGain();
    gravelGain.gain.value = 0;
    gravelSrc.connect(gravelFilter);
    gravelFilter.connect(gravelGain);
    gravelGain.connect(masterGain);
    gravelSrc.start();

    // 3b. Asphalt / Pavement Drift Tire Screech (dual narrow resonant rubber bands!)
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = noiseBuf;
    screechSrc.loop = true;
    screechFilterA = ctx.createBiquadFilter();
    screechFilterA.type = 'bandpass';
    screechFilterA.frequency.value = 940;
    screechFilterA.Q.value = 11.0;
    screechFilterB = ctx.createBiquadFilter();
    screechFilterB.type = 'bandpass';
    screechFilterB.frequency.value = 1480;
    screechFilterB.Q.value = 13.0;
    screechGain = ctx.createGain();
    screechGain.gain.value = 0;
    screechSrc.connect(screechFilterA);
    screechSrc.connect(screechFilterB);
    screechFilterA.connect(screechGain);
    screechFilterB.connect(screechGain);
    screechGain.connect(masterGain);
    screechSrc.start();

    // 3c. Water Splash / Puddle Pressurized Whoosh
    const splashSrc = ctx.createBufferSource();
    splashSrc.buffer = noiseBuf;
    splashSrc.loop = true;
    splashFilter = ctx.createBiquadFilter();
    splashFilter.type = 'bandpass';
    splashFilter.frequency.value = 780;
    splashFilter.Q.value = 0.65;
    splashGain = ctx.createGain();
    splashGain.gain.value = 0;
    splashSrc.connect(splashFilter);
    splashFilter.connect(splashGain);
    splashGain.connect(masterGain);
    splashSrc.start();

    // =========================================================
    // 4. REAL RECORDED OUTDOOR CROWD ROAR & RAIN-ON-CAR-GLASS LOOPS
    // =========================================================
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

    rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainGain.connect(masterGain);

    fetch('./assets/audio/rain_loop.m4a?v=1')
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && ctx ? ctx.decodeAudioData(arr) : null))
      .then((buf) => {
        if (!buf || !ctx || !rainGain) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(rainGain);
        src.start();
        rainLoaded = true;
      })
      .catch(() => {});

    started = true;
  }

  /**
   * Exhaust Shift Pop / Anti-Lag Backfire Bang!
   */
  function playExhaustPop(intensity = 0.85, delay = 0) {
    if (!started || !ctx || muted || !noiseBuf) return;
    const now = ctx.currentTime + delay;

    // Punchy low-end exhaust thump
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.065);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.42 * intensity, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.08);

    // Crisp exhaust crackle-bang noise burst
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(750 + Math.random() * 450, now);
    bp.Q.value = 0.9;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.45 * intensity, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    nSrc.connect(bp);
    bp.connect(ng);
    ng.connect(masterGain);
    nSrc.start(now, Math.random() * 1.2, 0.09);
  }

  /**
   * Iconic WRC Turbo Blow-Off Flutter ("stu-tu-tu-tu!") on high-boost lift-off & shifts!
   */
  function playTurboFlutter(boost = 0.7) {
    if (!started || !ctx || muted || !noiseBuf) return;
    const now = ctx.currentTime;
    const pulses = 4;
    for (let i = 0; i < pulses; i++) {
      const t0 = now + i * 0.068;
      const decay = 1 - i * 0.22;
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = noiseBuf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3200 - i * 380, t0);
      bp.frequency.exponentialRampToValueAtTime(1500 - i * 180, t0 + 0.058);
      bp.Q.value = 7.5;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.24 * boost * decay, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.062);

      nSrc.connect(bp);
      bp.connect(g);
      g.connect(masterGain);
      nSrc.start(t0, Math.random() * 1.0, 0.068);
    }
  }

  /**
   * Subtle crisp gravel pebble ticking off the rally skidplate & wheel wells!
   */
  function playGravelPing(vol = 0.14) {
    if (!started || !ctx || muted || !noiseBuf) return;
    const now = ctx.currentTime;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2800 + Math.random() * 2600;
    hp.Q.value = 3.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    nSrc.connect(hp);
    hp.connect(g);
    g.connect(masterGain);
    nSrc.start(now, Math.random() * 1.5, 0.025);
  }

  function updateEngine(state, isActive, stage = null) {
    if (!started || !ctx) return;
    const now = ctx.currentTime;

    // Rain ambience plays softly whenever it's raining (even during countdown or pause/replay!)
    const isRaining = !!stage && (stage.weather?.rain || 0) >= 0.5 && stage.theme?.id !== 'snow';
    if (rainGain) {
      const spdBoost = Math.min(0.22, Math.abs(state?.speed || 0) * 0.006);
      const rainTarget = !muted && rainLoaded && isRaining ? 0.30 + spdBoost : 0;
      rainGain.gain.setTargetAtTime(rainTarget, now, 0.25);
    }

    if (!isActive || muted || !state) {
      engineGain.gain.setTargetAtTime(0, now, 0.08);
      gearWhineGain.gain.setTargetAtTime(0, now, 0.08);
      turboGain.gain.setTargetAtTime(0, now, 0.08);
      gravelGain.gain.setTargetAtTime(0, now, 0.08);
      screechGain.gain.setTargetAtTime(0, now, 0.08);
      splashGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const rpm = Math.max(0.12, Math.min(1, state.rpm || 0.2));
    const speed = Math.abs(state.speed || 0);
    const latSpeed = Math.abs(state.lateralSpeed || 0);
    const slip = Math.abs(state.slipAngle || 0);
    const thr = typeof state.throttle === 'number' ? state.throttle : (rpm > 0.35 && !state.braking ? 0.75 : 0);
    const curGear = typeof state.gear === 'number' ? state.gear : 1;
    const surfId = state.surfaceId || stage?.theme?.surface || 'gravel';

    // 1. Rich Multi-Harmonic WRC Engine Pitch & Load Timbre
    const baseFreq = 44 + rpm * 126 + (thr > 0.1 ? 6 : 0);
    subOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.035);
    mainOsc1.frequency.setTargetAtTime(baseFreq, now, 0.035);
    mainOsc2.frequency.setTargetAtTime(baseFreq * 1.008, now, 0.035);
    raspOsc.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.035);

    raspGain.gain.setTargetAtTime(0.08 + thr * 0.16 * rpm, now, 0.04);
    exhaustLP.frequency.setTargetAtTime(240 + rpm * 780 + thr * 480, now, 0.045);
    engineGain.gain.setTargetAtTime(0.16 + rpm * 0.15 + thr * 0.09, now, 0.045);

    // Straight-cut sequential WRC gearbox whine
    gearWhineOsc.frequency.setTargetAtTime(380 + speed * 26 + rpm * 180, now, 0.04);
    gearWhineGain.gain.setTargetAtTime(speed > 3 ? Math.min(0.042, speed * 0.0014) : 0, now, 0.06);

    // 2. Turbo Boost Spool + Blow-Off Flutter + Shift Pops / Anti-Lag Backfire!
    const targetBoost = thr > 0.25 && rpm > 0.34 ? Math.min(1, (rpm - 0.25) * 1.3 * thr) : 0;
    turboBoost += (targetBoost - turboBoost) * (targetBoost > turboBoost ? 0.10 : 0.24);
    turboOsc.frequency.setTargetAtTime(1850 + turboBoost * 3600 + rpm * 450, now, 0.06);
    turboGain.gain.setTargetAtTime(turboBoost * 0.038, now, 0.06);

    const gearShifted = curGear !== prevGear && speed > 7;
    const upshift = gearShifted && curGear > prevGear;
    const hardDownshift = gearShifted && curGear < prevGear && rpm > 0.45;
    const throttleLift = prevThrottle > 0.55 && thr < 0.15 && rpm > 0.55 && speed > 10;

    if (upshift && now - lastPopTime > 0.22) {
      lastPopTime = now;
      playExhaustPop(0.85, 0);
      if (turboBoost > 0.32 && now - lastFlutterTime > 0.35) {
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
      if (turboBoost > 0.30 && now - lastFlutterTime > 0.45) {
        lastFlutterTime = now;
        playTurboFlutter(turboBoost);
      }
      turboBoost *= 0.25;
    }
    prevGear = curGear;
    prevThrottle = thr;

    // 3. Surface-Specific Tire Audio (Gravel/Dirt/Mud/Snow crunch vs Asphalt Drift Screech!)
    const isAsphalt = surfId === 'asphalt' && !state.offRoad;
    const isLoose = !isAsphalt;
    const slideEnergy = Math.min(1, slip * 2.8 + latSpeed * 0.09 + (state.braking && speed > 10 ? 0.35 : 0));

    if (isLoose && !state.airborne && speed > 2.5) {
      const baseRoll = Math.min(0.10, speed * 0.0032);
      const slideAdd = slideEnergy * (state.offRoad ? 0.24 : 0.19);
      const surfFreq = surfId === 'mud' ? 880 : surfId === 'snow' || surfId === 'ice' ? 2100 : surfId === 'sand' ? 1150 : 1550;
      gravelFilter.frequency.setTargetAtTime(surfFreq + speed * 22, now, 0.06);
      gravelGain.gain.setTargetAtTime(baseRoll + slideAdd, now, 0.06);

      // Crisp pebble pings hitting fenders on gravel/dirt/off-road!
      if ((surfId === 'gravel' || surfId === 'dirt' || state.offRoad) && speed > 9 && now - lastPebbleTime > 0.055) {
        const pingChance = Math.min(0.45, speed * 0.008 + slideEnergy * 0.28);
        if (Math.random() < pingChance) {
          lastPebbleTime = now;
          playGravelPing(0.08 + Math.random() * 0.11);
        }
      }
    } else {
      gravelGain.gain.setTargetAtTime(0, now, 0.07);
    }

    // Asphalt / Pavement Drift Tire Screech!
    if (isAsphalt && !state.airborne && speed > 6 && (slip > 0.12 || state.drifting || (state.braking && speed > 14))) {
      const screechAmt = Math.min(0.26, Math.max(0, (slip - 0.08) * 0.55) + (state.drifting ? 0.12 : 0) + (state.braking ? 0.08 : 0));
      const pitchBend = Math.min(220, speed * 4.5 + slip * 180);
      screechFilterA.frequency.setTargetAtTime(900 + pitchBend, now, 0.05);
      screechFilterB.frequency.setTargetAtTime(1440 + pitchBend * 1.25, now, 0.05);
      screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);
    } else {
      screechGain.gain.setTargetAtTime(0, now, 0.06);
    }

    // 4. Water Splash & Rain Puddle Whoosh!
    if (state.inSplash && !state.airborne && speed > 3.5) {
      const waterAmt = Math.min(0.42, 0.12 + speed * 0.013);
      splashFilter.frequency.setTargetAtTime(520 + speed * 28, now, 0.05);
      splashGain.gain.setTargetAtTime(waterAmt, now, 0.04);
    } else {
      splashGain.gain.setTargetAtTime(0, now, 0.10);
    }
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
    crowdGain.gain.setTargetAtTime(clamped * 0.85, now, 0.18);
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
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, ctx.currentTime, 0.05);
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
