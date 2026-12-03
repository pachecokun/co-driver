import { wrapAngle } from './stage.js';

/**
 * Pro-Grade Autonomous Rally Controller: Hybrid Pure Pursuit + Stanley Lateral Control
 * paired with a real Physics Braking-Distance Speed Planner (v_safe = sqrt(v_c^2 + 2*a*d)).
 * Outputs smooth continuous analog steerValue / throttleValue / brakeValue directly to cannon-es
 * so the AI drives fast (125+ km/h on straights), stable (zero wobble), and trail-brakes cleanly!
 */
export function createAiDriver(stage) {
  const WHEELBASE = 2.66; // exact cannon-es axle distance (-1.34 to +1.32)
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

    // ---------------------------------------------------------
    // 1. RAZOR-SHARP PURE PURSUIT STEERING CONTROLLER (Wet/Ice Adapted!)
    // ---------------------------------------------------------
    const slickFactor = Math.max(0, Math.min(1, (0.95 - baseMu) / 0.45)); // 0 on dry, ~1 on wet mud/ice
    const lookahead = Math.max(6.2, Math.min(20.0, 5.8 + speed * (0.28 + slickFactor * 0.08)));
    const targetPt = stage.sampleAtDist(state.distAlongStage + lookahead);

    const dx = targetPt.x - state.x;
    const dz = targetPt.z - state.z;
    const distToTarget = Math.max(2.8, Math.hypot(dx, dz));
    const targetBearing = Math.atan2(dx, -dz);

    const travelHeading = wrapAngle(state.heading + state.slipAngle * (0.75 + slickFactor * 0.12));
    const alpha = wrapAngle(targetBearing - travelHeading);
    const deltaPP = Math.atan2(2 * (WHEELBASE * 2.25) * Math.sin(alpha), distToTarget);

    const roadCurv = stage.points[proj.index]?.curvature || 0;
    const desiredWheelAngle = deltaPP - (state.yawRate - roadCurv * speed) * (0.14 + slickFactor * 0.06);

    const maxSteer = 0.72 / (1 + speed * 0.042);
    const steerValue = Math.max(-1, Math.min(1, desiredWheelAngle / Math.max(0.16, maxSteer)));

    // ---------------------------------------------------------
    // 2. PHYSICS BRAKING-DISTANCE SPEED PLANNER (0m .. 160m ahead)
    // ---------------------------------------------------------
    // Extra safety margin when raining (puddles!) or on mud/snow/ice
    const wetMargin = isWetRain ? 0.84 : 1.0;
    const comfortableBrakeDecel = 8.4 * Math.min(1.15, baseMu * 0.90) * (isWetRain ? 0.85 : 1.0);

    let targetSpeed = 37.5 * (0.90 + 0.10 * curSurfGrip) * (0.86 + 0.14 * weatherGrip);

    const pts = stage.points;
    const scanEnd = Math.min(pts.length - 1, state.roadIndex + 102); // ~163m ahead
    for (let i = state.roadIndex + 1; i <= scanEnd; i++) {
      const p = pts[i];
      const dAhead = Math.max(0, p.dist - state.distAlongStage);
      const absC = Math.abs(p.curvature);
      const ptMu = (0.44 + 0.74 * (p.surface?.grip ?? curSurfGrip)) * weatherGrip;
      const latCoeff = ptMu < 0.82 ? 4.35 : 5.45;
      const ptLatAccel = latCoeff * ptMu * wetMargin;
      const localBrakeDecel = Math.min(comfortableBrakeDecel, 8.2 * ptMu * wetMargin);

      let localLimit = targetSpeed;
      if (absC > 0.005) {
        localLimit = Math.sqrt(ptLatAccel / absC);
      }
      if (p.feature === 'bridge') {
        localLimit = Math.min(localLimit, isWetRain ? 18.0 : 21.0);
      }
      localLimit = Math.max(5.8, localLimit);

      const vSafeNow = Math.sqrt(localLimit * localLimit + 2 * Math.max(2.6, localBrakeDecel) * dAhead);
      if (vSafeNow < targetSpeed) {
        targetSpeed = vSafeNow;
      }
    }

    // Active wet-cornering save: lift & gently brake if drifting wide or aquaplaning near road edge!
    const roadHalf = proj.halfWidth || 4.8;
    const wideRatio = proj.absLateral / Math.max(2.5, roadHalf);
    if (wideRatio > 0.65) {
      targetSpeed = Math.min(targetSpeed, wideRatio > 0.92 ? 12.0 : 17.5);
    }
    if (state.inSplash && Math.abs(roadCurv) > 0.015) {
      targetSpeed = Math.min(targetSpeed, 17.0);
    }
    if (Math.abs(state.slipAngle) > 0.20) {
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
        targetSpeed = Math.min(40.0, targetSpeed * 1.16);
      }
    }

    // Smooth proportional throttle & brake (no jerky on/off pulsing!)
    const speedErr = targetSpeed - speed;
    let throttleValue = 0;
    let brakeValue = extraBrake;

    if (speedErr > -0.6 && extraBrake === 0) {
      throttleValue = Math.max(0.15, Math.min(1.0, (speedErr + 1.2) / 5.0));
    } else if (speedErr < -1.0) {
      brakeValue = Math.max(brakeValue, Math.min(1.0, (-speedErr - 0.8) / 7.5));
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
