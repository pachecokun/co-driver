import { wrapAngle } from './stage.js';

/**
 * Precomputes a smooth, physics-feasible WRC Out-In-Out racing line:
 *  - Gradual wide outside entry starting 45m before corners (zero high-speed swerving!)
 *  - Clean inside apex clip at peak curvature
 *  - Smooth outside track-out on exit so the car straightens early and pins 100% throttle
 *  - Centers cleanly through narrow bridges, narrows, and jumps
 */
function buildRacingLine(stage) {
  const pts = stage.points;
  const n = pts.length;
  const baseHalf = (stage.roadWidth || 9.5) * 0.5;

  // 1. Smoothed centerline curvature & safe usable lateral margin
  const cSmooth = new Float32Array(n);
  const maxLat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    for (let k = -2; k <= 2; k++) {
      const idx = Math.max(0, Math.min(n - 1, i + k));
      sum += pts[idx].curvature || 0;
      cnt++;
    }
    cSmooth[i] = sum / cnt;

    const halfW = pts[i].halfWidth || baseHalf;
    const feat = pts[i].feature;
    if (feat === 'bridge' || feat === 'narrows') {
      maxLat[i] = 0.2;
    } else if (feat === 'jump') {
      maxLat[i] = 0.3;
    } else {
      // ~2.55m on a 9.5m road: puts outside/inside tires cleanly along the road edge without dropping off!
      maxLat[i] = Math.max(0.5, halfW - 2.2);
    }
  }

  // Smooth maxLat transitions before/after bridges, narrows & jumps
  const maxLatSmooth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let minNear = maxLat[i];
    for (let k = -10; k <= 10; k++) {
      const idx = Math.max(0, Math.min(n - 1, i + k));
      if (maxLat[idx] < minNear) {
        const w = 1 - Math.abs(k) / 11;
        minNear = Math.min(minNear, maxLat[i] * (1 - w) + maxLat[idx] * w);
      }
    }
    maxLatSmooth[i] = minNear;
  }

  // 2. Out-In-Out normalized lateral target (-1 = road left, +1 = road right)
  // Convention: curvature > 0 is a RIGHT turn (+rx is INSIDE, -rx is OUTSIDE).
  // Stay WIDE OUTSIDE right up to turn-in, clip the INSIDE APEX cleanly (compensating for
  // Pure Pursuit's chord cut on tight hairpins), then unwind WIDE OUTSIDE on exit!
  const rawNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const cHere = cSmooth[Math.min(n - 1, i + 1)];
    const absHere = Math.abs(cHere);
    // Sharply focused on actual corner apex so apex pull never smears backward onto the entry!
    const inLin = Math.min(1, absHere / 0.028);
    const inWeight = inLin * inLin;

    // Medium curves get strong inside pull; tight hairpins already get ~2m of Pure Pursuit chord-cut!
    const chordComp = Math.max(0.25, 1.0 - Math.max(0, absHere - 0.038) * 8.5);
    const insideTarget = Math.max(-1, Math.min(1, cHere / 0.025)) * 0.92 * chordComp;

    // Wide outside entry: look 8m..38m ahead so the car opens clearly to the outside before turn-in!
    let entryPush = 0;
    let entryW = 0;
    for (let k = 5; k <= 24; k++) {
      const idx = i + k;
      if (idx >= n) break;
      const w = Math.sin(((k - 4) / 21) * Math.PI);
      entryPush += -cSmooth[idx] * w;
      entryW += w;
    }
    const entryTarget = entryW > 0 ? Math.max(-1, Math.min(1, (entryPush / entryW) / 0.015)) * 0.95 : 0;

    // Wide outside track-out: look 6m..32m behind so the car unwinds smoothly to the outside on full gas!
    let exitPush = 0;
    let exitW = 0;
    for (let k = 4; k <= 20; k++) {
      const idx = i - k;
      if (idx < 0) break;
      const w = Math.sin(((k - 3) / 18) * Math.PI);
      exitPush += -cSmooth[idx] * w;
      exitW += w;
    }
    const exitTarget = exitW > 0 ? Math.max(-1, Math.min(1, (exitPush / exitW) / 0.015)) * 0.90 : 0;

    // Prioritize setting up wide for an upcoming corner over lingering exit drift from a gentler prior bend
    const outsideTarget =
      Math.abs(entryTarget) > Math.abs(exitTarget) * 1.15
        ? Math.max(-0.95, Math.min(0.95, entryTarget + exitTarget * 0.25))
        : Math.max(-0.95, Math.min(0.95, entryTarget + exitTarget));
    rawNorm[i] = insideTarget * inWeight + outsideTarget * (1 - inWeight);
  }

  // 3. Smooth racing-line transitions (clean arcs without erasing entry/exit swing!)
  let lat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    lat[i] = rawNorm[i] * maxLatSmooth[i];
  }
  const tmp = new Float32Array(n);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      let s = 0;
      let wSum = 0;
      for (let k = -5; k <= 5; k++) {
        const idx = Math.max(0, Math.min(n - 1, i + k));
        const w = Math.exp(-(k * k) / 10.0);
        s += lat[idx] * w;
        wSum += w;
      }
      tmp[i] = Math.max(-maxLatSmooth[i], Math.min(maxLatSmooth[i], s / wSum));
    }
    lat.set(tmp);
  }

  // Keep start & finish straight and centered
  for (let i = 0; i < Math.min(10, n); i++) lat[i] *= i / 10;
  for (let i = Math.max(0, n - 10); i < n; i++) lat[i] *= (n - 1 - i) / 10;

  // 4. World racing-line coordinates, heading, and true effective path curvature
  const line = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    line[i] = {
      x: p.x + p.rx * lat[i],
      z: p.z + p.rz * lat[i],
      dist: p.dist,
      lat: lat[i],
      heading: p.heading,
      curv: p.curvature || 0,
    };
  }
  for (let i = 0; i < n; i++) {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(n - 1, i + 1)];
    line[i].heading = Math.atan2(b.x - a.x, -(b.z - a.z));
  }
  for (let i = 0; i < n; i++) {
    const a = line[Math.max(0, i - 2)];
    const b = line[Math.min(n - 1, i + 2)];
    const dh = wrapAngle(b.heading - a.heading);
    const ds = Math.max(0.5, Math.hypot(b.x - a.x, b.z - a.z));
    line[i].curv = dh / ds;
  }

  function sampleAtDist(dist) {
    const clamped = Math.max(0, Math.min(stage.totalDistance, dist));
    const idxFloat = (clamped / Math.max(1, stage.totalDistance)) * (n - 1);
    const i0 = Math.max(0, Math.min(n - 2, Math.floor(idxFloat)));
    const a = line[i0];
    const b = line[i0 + 1];
    const span = Math.max(0.001, b.dist - a.dist);
    const t = Math.max(0, Math.min(1, (clamped - a.dist) / span));
    return {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      lat: a.lat + (b.lat - a.lat) * t,
      curv: a.curv + (b.curv - a.curv) * t,
    };
  }

  return { points: line, sampleAtDist };
}

/**
 * Pro-Grade Autonomous Rally Controller:
 *  - Precomputed Out-In-Out WRC Racing Line (open entry -> inside apex -> open exit)
 *  - Silky Pure Pursuit steering tracking the racing line with zero high-speed wobble
 *  - Grip-accurate Physics Braking-Distance Speed Planner (quick through slow corners, zero overshoot!)
 *  - Immediate Apex-Exit Full Throttle pickup once past peak curvature
 */
export function createAiDriver(stage) {
  const WHEELBASE = 2.66;
  const racingLine = buildRacingLine(stage);
  let modifier = null; // { kind: 'brake' | 'caution' | 'flatout', until: number }
  let simTime = 0;

  function onCoDriverCall(kind) {
    if (kind === 'brake') {
      modifier = { kind: 'brake', until: simTime + 1.5 };
    } else if (kind === 'caution') {
      modifier = { kind: 'caution', until: simTime + 2.6 };
    } else if (kind === 'flatout') {
      modifier = { kind: 'flatout', until: simTime + 3.0 };
    }
  }

  function computeInput(state, dt) {
    simTime += dt;
    if (modifier && simTime > modifier.until) {
      modifier = null;
    }

    if (!state.running || state.finished) {
      return { steerValue: 0, throttleValue: 0, brakeValue: 1, drift: false };
    }

    const speed = Math.max(0, state.speed);
    const proj = stage.projectToRoad(state.x, state.z, state.roadIndex);
    const curSurfGrip = proj.surface?.grip ?? stage.theme.grip;
    const weatherGrip = stage.weather?.gripMul ?? 1.0;
    const isWetRain = (stage.weather?.rain || 0) >= 0.5;
    const baseMu = (0.44 + 0.74 * curSurfGrip) * weatherGrip;

    const pts = stage.points;
    const rlPts = racingLine.points;
    const roadCurv = pts[proj.index]?.curvature || 0;
    const rlNow = rlPts[proj.index] || { lat: 0, curv: roadCurv, heading: proj.heading };

    // ---------------------------------------------------------
    // 1. PURE PURSUIT RACING-LINE STEERING CONTROLLER
    // ---------------------------------------------------------
    const slickFactor = Math.max(0, Math.min(1, (0.95 - baseMu) / 0.45));
    const curvTightness = Math.min(1, Math.abs(roadCurv) / 0.06);
    const lookahead = Math.max(
      5.0,
      Math.min(20.0, 5.2 + speed * (0.28 + slickFactor * 0.07) - curvTightness * 1.1)
    );
    const targetPt = racingLine.sampleAtDist(state.distAlongStage + lookahead);

    const dx = targetPt.x - state.x;
    const dz = targetPt.z - state.z;
    const distToTarget = Math.max(2.6, Math.hypot(dx, dz));
    const targetBearing = Math.atan2(dx, -dz);

    const travelHeading = wrapAngle(state.heading + state.slipAngle * 0.90);
    const alpha = wrapAngle(targetBearing - travelHeading);
    const deltaPP = Math.atan2(2 * (WHEELBASE * 2.25) * Math.sin(alpha), distToTarget);

    // True active counter-steer (+slipAngle * k) aligns front tires with the slide so trail-braking
    // and power-sliding NEVER spin the car out (holds crisp 8-14 deg rally drift instead of 45 deg spin!)
    const counterSteer = state.slipAngle * (0.62 + slickFactor * 0.16);
    const desiredWheelAngle = deltaPP + counterSteer - (state.yawRate - rlNow.curv * speed) * (0.15 + slickFactor * 0.06);
    const maxSteer = 0.72 / (1 + speed * 0.042);
    const steerValue = Math.max(-1, Math.min(1, desiredWheelAngle / Math.max(0.16, maxSteer)));

    // ---------------------------------------------------------
    // 2. PHYSICS BRAKING-DISTANCE SPEED PLANNER ("Slow-In, Fast-Out")
    // ---------------------------------------------------------
    const wetMargin = isWetRain ? 0.85 : 1.0;
    // Finish braking cleanly BEFORE turn-in so the car clips the inside apex without oversteering!
    const comfortableBrakeDecel = 7.4 * Math.min(1.12, baseMu * 0.88) * (isWetRain ? 0.84 : 1.0);

    let targetSpeed = 38.5 * (0.91 + 0.09 * curSurfGrip) * (0.87 + 0.13 * weatherGrip);

    // Detect corner exit: past peak curvature and nose already pointing cleanly toward the exit!
    const absCurvHere = Math.abs(roadCurv);
    const curvAhead3 = Math.abs(pts[Math.min(pts.length - 1, proj.index + 3)]?.curvature || 0);
    const curvAhead7 = Math.abs(pts[Math.min(pts.length - 1, proj.index + 7)]?.curvature || 0);
    const roadHalf = proj.halfWidth || 4.8;
    const wideRatio = proj.absLateral / Math.max(2.5, roadHalf);

    const isCornerExit =
      absCurvHere > 0.012 &&
      curvAhead3 < absCurvHere * 0.94 &&
      curvAhead7 < absCurvHere * 0.82 &&
      Math.abs(alpha) < 0.42 &&
      Math.abs(state.slipAngle) < 0.34 &&
      wideRatio < 0.88;

    // On corner exit, skip tail curvature right under the car so full throttle kicks in RIGHT at the apex!
    const scanStart = isCornerExit ? Math.min(pts.length - 1, state.roadIndex + 5) : state.roadIndex + 1;
    const scanEnd = Math.min(pts.length - 1, state.roadIndex + 105); // ~168m ahead

    for (let i = scanStart; i <= scanEnd; i++) {
      const p = pts[i];
      const dAhead = Math.max(0, p.dist - state.distAlongStage);

      // Use true racing-line curvature (never underestimating tight turns, rewarding wide out-in-out arcs!)
      const absCenterC = Math.abs(p.curvature || 0);
      const absRlC = Math.abs(rlPts[i]?.curv || absCenterC);
      const effC = Math.max(absCenterC * 0.88, Math.min(absCenterC * 1.12, absRlC * 0.7 + absCenterC * 0.3));

      const ptMu = (0.44 + 0.74 * (p.surface?.grip ?? curSurfGrip)) * weatherGrip;
      // Sweet-spot WRC lateral speed: brisk & lively through slow corners, zero spinouts!
      const slowBonus = Math.min(1, effC / 0.055) * 0.70;
      const latCoeff = (ptMu < 0.80 ? 5.05 : 6.25) + slowBonus;
      const ptLatAccel = latCoeff * ptMu * wetMargin;
      const localBrakeDecel = Math.min(comfortableBrakeDecel, 7.4 * ptMu * wetMargin);

      let localLimit = targetSpeed;
      if (effC > 0.005) {
        localLimit = Math.sqrt(ptLatAccel / effC);
      }
      // Blast straight narrow bridges flat out when lined up; only ease slightly if still off-center right at entry
      if (p.feature === 'bridge' && dAhead < 22 && proj.absLateral > 2.2) {
        localLimit = Math.min(localLimit, 26.0);
      }

      // Lively minimum hairpin speed (never crawls!)
      const minCornerSpd = isWetRain || ptMu < 0.80 ? 7.0 : 8.2;
      localLimit = Math.max(minCornerSpd, localLimit);

      const vSafeNow = Math.sqrt(localLimit * localLimit + 2 * Math.max(2.6, localBrakeDecel) * dAhead);
      if (vSafeNow < targetSpeed) {
        targetSpeed = vSafeNow;
      }
    }

    // Active edge-protection ONLY when genuinely drifting near/past the outer verge
    const vxRoad = state.vx * Math.cos(proj.heading) + state.vz * Math.sin(proj.heading);
    const movingOutward = Math.sign(proj.lateral || 0) * vxRoad > 0.35;
    if (wideRatio > 0.84 && movingOutward) {
      targetSpeed = Math.min(targetSpeed, wideRatio > 0.98 ? 11.0 : 16.5);
    }
    if (state.inSplash && Math.abs(roadCurv) > 0.016) {
      targetSpeed = Math.min(targetSpeed, 17.0);
    }
    if (Math.abs(state.slipAngle) > 0.25 && !isCornerExit) {
      targetSpeed = Math.min(targetSpeed, Math.max(10.0, speed * 0.86));
    }

    // React to Navigator Co-Driver Deck buttons!
    let extraBrake = 0;
    if (modifier) {
      if (modifier.kind === 'brake') {
        targetSpeed *= 0.55;
        if (speed > 9) extraBrake = 0.75;
      } else if (modifier.kind === 'caution') {
        targetSpeed *= 0.76;
      } else if (modifier.kind === 'flatout') {
        targetSpeed = Math.min(41.0, targetSpeed * 1.18);
      }
    }

    // Crisp rally pedal modulation: pin 100% full gas immediately on corner exit & straights!
    const speedErr = targetSpeed - speed;
    let throttleValue = 0;
    let brakeValue = extraBrake;

    if (extraBrake === 0 && (speedErr > -0.45 || (isCornerExit && speedErr > -1.0))) {
      const rampDiv = isCornerExit ? 0.70 : 1.65;
      throttleValue = Math.max(isCornerExit ? 0.90 : 0.35, Math.min(1.0, (speedErr + 1.05) / rampDiv));
    } else if (speedErr < -0.8) {
      brakeValue = Math.max(brakeValue, Math.min(1.0, (-speedErr - 0.6) / 6.2));
    }

    return {
      steerValue,
      throttleValue,
      brakeValue,
      drift: false,
    };
  }

  return { computeInput, onCoDriverCall };
}
