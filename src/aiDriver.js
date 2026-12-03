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

    // ---------------------------------------------------------
    // 1. RAZOR-SHARP PURE PURSUIT STEERING CONTROLLER
    // ---------------------------------------------------------
    const lookahead = Math.max(5.8, Math.min(18.0, 5.4 + speed * 0.28));
    const targetPt = stage.sampleAtDist(state.distAlongStage + lookahead);

    const dx = targetPt.x - state.x;
    const dz = targetPt.z - state.z;
    const distToTarget = Math.max(2.8, Math.hypot(dx, dz));
    const targetBearing = Math.atan2(dx, -dz);

    const travelHeading = wrapAngle(state.heading + state.slipAngle * 0.75);
    const alpha = wrapAngle(targetBearing - travelHeading);
    const deltaPP = Math.atan2(2 * (WHEELBASE * 2.25) * Math.sin(alpha), distToTarget);

    const roadCurv = stage.points[proj.index]?.curvature || 0;
    const desiredWheelAngle = deltaPP - (state.yawRate - roadCurv * speed) * 0.14;

    const maxSteer = 0.72 / (1 + speed * 0.042);
    const steerValue = Math.max(-1, Math.min(1, desiredWheelAngle / Math.max(0.16, maxSteer)));

    // ---------------------------------------------------------
    // 2. PHYSICS BRAKING-DISTANCE SPEED PLANNER (0m .. 145m ahead)
    // ---------------------------------------------------------
    const curSurfGrip = proj.surface?.grip ?? stage.theme.grip;
    const weatherGrip = stage.weather?.gripMul ?? 1.0;
    const baseMu = (0.44 + 0.74 * curSurfGrip) * weatherGrip;
    const maxLatAccel = 5.6 * baseMu;
    const comfortableBrakeDecel = 9.8 * Math.min(1.2, baseMu * 0.92);

    let targetSpeed = 37.5 * (0.90 + 0.10 * curSurfGrip) * (0.88 + 0.12 * weatherGrip);

    const pts = stage.points;
    const scanEnd = Math.min(pts.length - 1, state.roadIndex + 92); // ~147m ahead
    for (let i = state.roadIndex + 1; i <= scanEnd; i++) {
      const p = pts[i];
      const dAhead = Math.max(0, p.dist - state.distAlongStage);
      const absC = Math.abs(p.curvature);
      const ptMu = (0.44 + 0.74 * (p.surface?.grip ?? curSurfGrip)) * weatherGrip;
      const ptLatAccel = 5.6 * ptMu;

      let localLimit = targetSpeed;
      if (absC > 0.005) {
        localLimit = Math.sqrt(ptLatAccel / absC);
      }
      if (p.feature === 'bridge') {
        localLimit = Math.min(localLimit, 21.0);
      }
      localLimit = Math.max(6.8, localLimit); // ~24 km/h around razor-tight 8m hairpins!

      const vSafeNow = Math.sqrt(localLimit * localLimit + 2 * comfortableBrakeDecel * dAhead);
      if (vSafeNow < targetSpeed) {
        targetSpeed = vSafeNow;
      }
    }

    // Gentle recovery slow if pushed off-road
    if (proj.absLateral > (proj.halfWidth || 4.8) * 0.85) {
      targetSpeed = Math.min(targetSpeed, 17.0);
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
