import { wrapAngle } from './stage.js';

/**
 * Marco Monster / Pacejka Magic Formula Rally Vehicle Physics
 * Industry-standard automotive dynamics model for games:
 *  - Real 1,250 kg mass, rotational inertia (I_z), and world-space momentum (vx, vz)
 *  - Separate Front & Rear axle slip angles with smooth Pacejka Magic Formula tire curves
 *  - Dynamic longitudinal weight transfer (braking -> front bite / tail loose; gas -> rear squat)
 *  - Zero grid seams (samples exact continuous stage surface) -> 100% dead-straight tracking!
 *  - Real Newtonian jump airtime, suspension pitch/roll springs, and zero car damage
 */
export function createCarPhysics(stage) {
  const startPt = stage.points[1];

  // Balanced 50/50 WRC rally chassis (crisp front turn-in + clean self-straightening!)
  const MASS = 1250; // kg
  const INERTIA_Z = 1850; // kg*m^2 yaw moment of inertia
  const L_FRONT = 1.32; // m (CoM to front axle)
  const L_REAR = 1.34; // m (CoM to rear axle)
  const CG_HEIGHT = 0.46; // m (weight transfer height)
  const GRAVITY = 9.81;

  // Suspension spring-damper state for realistic body pitch & roll
  let suspPitch = 0;
  let suspPitchVel = 0;
  let suspRoll = 0;
  let suspRollVel = 0;
  let smoothAirPitch = 0;

  const state = {
    x: startPt.x,
    y: startPt.y + 0.08,
    z: startPt.z,
    vx: 0,
    vy: 0,
    vz: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    heading: startPt.heading,
    yawRate: 0,
    speed: 0, // car-local forward speed (m/s)
    lateralSpeed: 0, // car-local sideways speed (m/s)
    steer: 0, // -1 (left) .. +1 (right)
    slipAngle: 0,
    pitch: 0,
    roll: 0,
    slope: startPt.slope,
    gear: 1,
    rpm: 0.15,
    braking: false,
    throttle: 0,
    drifting: false,
    understeering: false,
    airborne: false,
    inSplash: false,
    offRoad: false,
    surfaceId: startPt.surface?.id || stage.theme.surface,
    surfaceDustColor: startPt.surface?.dustColor || stage.theme.dustColor,
    surfaceMudRate: startPt.surface?.mudRate || 0.1,

    // Co-driver controlled car systems
    wipersOn: false,
    lightsMode: stage.weather.isNight ? 1 : 0,

    // Stage progression
    roadIndex: 1,
    distAlongStage: startPt.dist,
    progress: 0,
    elapsed: 0,
    running: false,
    finished: false,

    topSpeedKmh: 0,
    offRoadCount: 0,
    wasOffRoad: false,
  };

  function updateQuaternion() {
    // Compose YXZ quaternion from (pitch, -heading, roll) so 3D model & cameras stay silky smooth
    const c1 = Math.cos(-state.heading * 0.5);
    const s1 = Math.sin(-state.heading * 0.5);
    const c2 = Math.cos(state.pitch * 0.5);
    const s2 = Math.sin(state.pitch * 0.5);
    const c3 = Math.cos(state.roll * 0.5);
    const s3 = Math.sin(state.roll * 0.5);

    state.qx = c1 * s2 * c3 + s1 * c2 * s3;
    state.qy = s1 * c2 * c3 - c1 * s2 * s3;
    state.qz = c1 * c2 * s3 - s1 * s2 * c3;
    state.qw = c1 * c2 * c3 + s1 * s2 * s3;
  }
  updateQuaternion();

  function resetToRoad() {
    const proj = stage.projectToRoad(state.x, state.z, state.roadIndex);
    state.x = proj.x;
    state.y = proj.y + 0.08;
    state.z = proj.z;
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.heading = proj.heading;
    state.yawRate = 0;
    state.speed = 0;
    state.lateralSpeed = 0;
    state.slipAngle = 0;
    state.steer = 0;
    state.airborne = false;
    state.inSplash = false;
    state.roadIndex = proj.index;
    suspPitch = 0;
    suspPitchVel = 0;
    suspRoll = 0;
    suspRollVel = 0;
    updateQuaternion();
  }

  /**
   * Smooth saturating lateral tire curve (tanh Pacejka approximation):
   *  - Progressive grip buildup through ~12° slip, smooth plateau at the limit
   *  - Never drops off a cliff at high drift angles -> buttery controllable slides & clean recovery!
   *  - Strictly odd function: f(0) = 0 -> ZERO asymmetric pull!
   */
  function pacejkaLateral(slipRad, normalLoad, mu, stiffnessB = 4.6) {
    return -mu * normalLoad * Math.tanh(stiffnessB * slipRad);
  }

  function step(dt, input) {
    const totalDt = Math.min(dt, 0.05);
    if (state.running && !state.finished) {
      state.elapsed += totalDt;
    }

    // Run 4 physics substeps per frame (240 Hz internal solver) for rock-solid Pacejka stability!
    const SUBSTEPS = 4;
    const subDt = totalDt / SUBSTEPS;

    const canDrive = state.running && !state.finished;
    const throttle = canDrive
      ? (typeof input.throttleValue === 'number' ? Math.max(0, Math.min(1, input.throttleValue)) : input.gas ? 1 : 0)
      : 0;
    state.throttle = throttle;
    const brakeInput = canDrive
      ? (typeof input.brakeValue === 'number' ? Math.max(0, Math.min(1, input.brakeValue)) : input.brake ? 1 : 0)
      : 0;
    const handbrake = canDrive && !!input.drift;
    const hasAnalogSteer = typeof input.steerValue === 'number';
    const targetSteer = canDrive
      ? (hasAnalogSteer ? Math.max(-1, Math.min(1, input.steerValue)) : (input.right ? 1 : 0) - (input.left ? 1 : 0))
      : 0;

    // Steering rack response (clean snap to exact 0.0 when centered)
    const steerRate = hasAnalogSteer ? 18.0 : targetSteer !== 0 ? 7.2 : 11.5;
    state.steer += (targetSteer - state.steer) * Math.min(1, steerRate * totalDt);
    if (Math.abs(targetSteer) < 0.001 && Math.abs(state.steer) < 0.012) {
      state.steer = 0;
    }

    let lastAx = 0;
    let lastAy = 0;

    for (let sub = 0; sub < SUBSTEPS; sub++) {
      const fx = Math.sin(state.heading);
      const fz = -Math.cos(state.heading);
      const rx = Math.cos(state.heading);
      const rz = Math.sin(state.heading);

      // Car-local velocities
      const vFwd = state.vx * fx + state.vz * fz;
      const vLat = state.vx * rx + state.vz * rz;
      const absFwd = Math.abs(vFwd);

      const proj = stage.projectToRoad(state.x, state.z, state.roadIndex);
      state.roadIndex = proj.index;
      const roadHalf = proj.halfWidth || stage.roadWidth * 0.5;
      state.offRoad = proj.absLateral > roadHalf + 0.4;

      // Detect both scripted Water Splash crossings AND Rainwater Puddles on the road!
      let inRainPuddle = false;
      if (stage.rainPuddles && stage.rainPuddles.length > 0 && !state.airborne) {
        for (let k = 0; k < stage.rainPuddles.length; k++) {
          const pd = stage.rainPuddles[k];
          if (Math.abs(proj.dist - pd.dist) < pd.radiusZ && Math.abs(proj.lateral - pd.latOffset) < pd.radiusX + 0.8) {
            inRainPuddle = true;
            break;
          }
        }
      }
      state.inSplash =
        !state.airborne &&
        ((proj.feature === 'splash' && proj.absLateral < roadHalf + 1.5) || inRainPuddle);

      // Dynamic in-stage surface traction + live weather grip modifier (Rain = ~22% slicker + puddle aquaplaning!)
      const surf = proj.surface || { id: stage.theme.surface, grip: stage.theme.grip, drag: 1.0, dustColor: stage.theme.dustColor, mudRate: 0.1 };
      const weatherGrip = stage.weather?.gripMul ?? 1.0;
      const isWetRain = (stage.weather?.rain || 0) >= 0.5 && stage.theme.id !== 'snow';
      state.surfaceId = surf.id;
      // In rain, tires kick up misty water spray instead of dry dust!
      state.surfaceDustColor = state.inSplash || isWetRain ? 0xb8d4e8 : surf.dustColor;
      state.surfaceMudRate = surf.mudRate;

      const baseMu =
        (0.44 + 0.74 * surf.grip) *
        weatherGrip *
        (state.offRoad ? 0.76 : 1.0) *
        (state.inSplash ? 0.78 : 1.0);

      // Speed-sensitive steering lock: generous 40° lock at hairpin speeds, crisp 16° at 100 km/h
      const maxWheelAngle = 0.72 / (1 + absFwd * 0.042);
      const delta = state.steer * maxWheelAngle;

      let fLong = 0;
      let fLatFront = 0;
      let fLatRear = 0;
      let braking = false;

      if (!state.airborne) {
        // 1. Longitudinal Force (Engine + Brakes + Rolling & Aero Drag + Gravity on Slopes)
        const maxSpeed = 41.5; // ~150 km/h
        const powerFactor = Math.max(0.12, 1 - Math.pow(Math.max(0, vFwd) / maxSpeed, 2.0) * 0.80);

        if (throttle > 0) {
          if (vFwd < -0.6) {
            fLong += 18000 * throttle;
          } else {
            fLong += 11800 * throttle * powerFactor * (state.offRoad ? 0.72 : 1.0);
          }
        }

        if (brakeInput > 0) {
          if (vFwd > 0.6) {
            fLong -= 18500 * brakeInput * Math.min(1.25, baseMu * 1.02);
            braking = true;
          } else if (vFwd > -10.5) {
            fLong -= 6500 * brakeInput; // reverse
          }
        }

        if (handbrake && vFwd > 1.5) {
          fLong -= 5800 * baseMu;
          braking = true;
        }

        // Aero drag (c_d * v^2) + surface rolling resistance + splash/off-road drag + hill slope gravity
        const aeroDrag = 0.52 * vFwd * absFwd;
        const rollDrag = (state.inSplash ? 260 : state.offRoad ? 115 : 22 * (surf.drag || 1.0)) * vFwd;
        const slopeForce = MASS * GRAVITY * proj.slope * 0.85;
        fLong -= aeroDrag + rollDrag + slopeForce;

        // 2. Balanced Longitudinal Weight Transfer (±750N -> helpful trail-brake turn-in without snap-oversteer!)
        const approxAx = fLong / MASS;
        const weightTransfer = Math.max(-750, Math.min(750, (approxAx * MASS * CG_HEIGHT) / (L_FRONT + L_REAR) * 0.55));
        const staticLoad = (MASS * GRAVITY) * 0.5;
        const fzFront = staticLoad - weightTransfer;
        const fzRear = staticLoad + weightTransfer;

        // 3. Sweet-Spot WRC Rally Tire Balance:
        // Eager front bite + playful rear rotation on trail-braking;
        // snappy handbrake pivot on DRIFT (Space) for effortless 165° hairpin flicks!
        const muFront = baseMu * 1.09;
        const muRear = handbrake ? baseMu * 0.42 : baseMu * 1.11;

        if (absFwd > 0.5 || Math.abs(vLat) > 0.25) {
          const vRef = Math.max(2.0, absFwd);
          const signFwd = vFwd >= 0 ? 1 : -1;

          const alphaFront = Math.atan2(vLat + state.yawRate * L_FRONT, vRef) - delta * signFwd;
          const alphaRear = Math.atan2(vLat - state.yawRate * L_REAR, vRef);

          fLatFront = pacejkaLateral(alphaFront, fzFront, muFront, 5.4);
          fLatRear = pacejkaLateral(alphaRear, fzRear, muRear, handbrake ? 2.4 : 5.6);

          const lowSpeedFade = Math.min(1, Math.hypot(vFwd, vLat) / 1.6);
          fLatFront *= lowSpeedFade;
          fLatRear *= lowSpeedFade;
        }

        // Authentic rally handbrake pivot impulse when sliding into tight hairpins (capped so it never spins out!)
        const hbPivot =
          handbrake && Math.abs(state.steer) > 0.2 && absFwd > 3.0 && Math.abs(state.slipAngle) < 0.78
            ? state.steer * 5800 * Math.min(1, absFwd / 8.0) * (vFwd >= 0 ? 1 : -1)
            : 0;

        // Balanced yaw damping: eager rotation on entry, calm & self-recovering on exit!
        const yawTorque = L_FRONT * fLatFront - L_REAR * fLatRear + hbPivot - state.yawRate * (handbrake ? 440 : 1320);

        // Integrate car-local accelerations into world velocity (real mass & momentum!)
        const aLong = fLong / MASS;
        const aLat = (fLatFront + fLatRear) / MASS;
        lastAx = aLong;
        lastAy = aLat;

        const worldAx = fx * aLong + rx * aLat;
        const worldAz = fz * aLong + rz * aLat;

        state.vx += worldAx * subDt;
        state.vz += worldAz * subDt;
        state.yawRate += (yawTorque / INERTIA_Z) * subDt;
        state.yawRate = Math.max(-3.2, Math.min(3.2, state.yawRate));

        // Clean stop at crawling speed with no pedal pressed
        if (throttle === 0 && brakeInput === 0 && Math.hypot(state.vx, state.vz) < 0.12) {
          state.vx = 0;
          state.vz = 0;
          state.yawRate = 0;
        }
      } else {
        // Airborne: momentum & yaw carry cleanly through the jump!
        state.yawRate *= 0.995;
      }

      state.braking = braking;

      // Integrate position & heading
      state.heading = wrapAngle(state.heading + state.yawRate * subDt);
      state.x += state.vx * subDt;
      state.z += state.vz * subDt;

      // Vertical surface tracking + Real Suspension-Droop Ballistic Jump Liftoff!
      // Car body always obeys ballistic gravity when crest curvature exceeds 9.81 m/s² (zero gluing!),
      // and tires stay planted through 7cm of suspension droop so spline vertices NEVER cause micro-hops!
      const postProj = stage.projectToRoad(state.x, state.z, state.roadIndex);
      state.roadIndex = postProj.index;
      const groundY = stage.samplePhysicsHeight(state.x, state.z);
      const newFx = Math.sin(state.heading);
      const newFz = -Math.cos(state.heading);
      const newFwd = state.vx * newFx + state.vz * newFz;
      const slopeVy = postProj.slope * Math.max(0, newFwd);

      const gravAir = 10.2;
      const freeVy = state.vy - gravAir * subDt;
      const freeY = state.y + state.vy * subDt - 0.5 * gravAir * subDt * subDt;

      if (freeY > groundY && (state.airborne || newFwd > 11)) {
        state.y = freeY;
        state.vy = freeVy;
        // Wheels leave the ground cleanly once clearance exceeds 7cm of rally suspension droop!
        if (!state.airborne && state.y - groundY > 0.07) {
          state.airborne = true;
        }
      } else {
        if (state.airborne) {
          // Suspension landing compression thud proportional to vertical impact speed
          const impact = Math.max(0, slopeVy - state.vy);
          suspPitchVel -= Math.min(1.5, impact * 0.14);
          state.airborne = false;
        }
        state.y = groundY;
        state.vy = slopeVy;
      }

      // Concrete Bridge Guardrails / Soft Outer Valley Berm
      const isBridge = postProj.feature === 'bridge';
      const postHalf = postProj.halfWidth || stage.roadWidth * 0.5;
      const maxLat = isBridge ? Math.max(2.1, postHalf - 0.85) : postHalf + 5.6;

      if (postProj.absLateral > maxLat) {
        const sign = Math.sign(postProj.lateral);
        const roadRx = Math.cos(postProj.heading);
        const roadRz = Math.sin(postProj.heading);
        state.x = postProj.x + roadRx * sign * maxLat;
        state.z = postProj.z + roadRz * sign * maxLat;
        const outVel = state.vx * roadRx * sign + state.vz * roadRz * sign;
        if (outVel > 0) {
          const bounce = isBridge ? 1.3 : 1.1;
          state.vx -= roadRx * sign * outVel * bounce;
          state.vz -= roadRz * sign * outVel * bounce;
        }
        const scrub = Math.max(0.5, 1 - (isBridge ? 2.4 : 1.6) * subDt);
        state.vx *= scrub;
        state.vz *= scrub;
      }

      // Update derived telemetry
      const finalFx = Math.sin(state.heading);
      const finalFz = -Math.cos(state.heading);
      const finalRx = Math.cos(state.heading);
      const finalRz = Math.sin(state.heading);
      state.speed = state.vx * finalFx + state.vz * finalFz;
      state.lateralSpeed = state.vx * finalRx + state.vz * finalRz;
      state.slope = postProj.slope;
      state.distAlongStage = postProj.dist;
      state.progress = Math.min(1, Math.max(0, postProj.dist / stage.totalDistance));

      const horizSpeed = Math.hypot(state.speed, state.lateralSpeed);
      state.slipAngle = horizSpeed > 2.5 ? Math.atan2(state.lateralSpeed, Math.max(2.5, Math.abs(state.speed))) : 0;
      state.drifting = !state.airborne && Math.abs(state.slipAngle) > 0.22 && horizSpeed > 8;
      state.understeering =
        !state.airborne && !handbrake && throttle > 0 && Math.abs(state.steer) > 0.55 && horizSpeed > 18 && Math.abs(state.slipAngle) < 0.16;
    }

    // Track off-road incidents
    if (state.offRoad && !state.wasOffRoad && Math.hypot(state.vx, state.vz) > 5) {
      state.offRoadCount++;
    }
    state.wasOffRoad = state.offRoad;

    // Suspension Spring-Damper Body Pitch & Roll (real dive on brake, squat on throttle, lean in turns!)
    const targetSuspPitch = Math.max(-0.075, Math.min(0.065, lastAx * 0.0055));
    const targetSuspRoll = Math.max(-0.11, Math.min(0.11, -lastAy * 0.0075));
    suspPitchVel += ((targetSuspPitch - suspPitch) * 65 - suspPitchVel * 9.5) * totalDt;
    suspPitch += suspPitchVel * totalDt;
    suspRollVel += ((targetSuspRoll - suspRoll) * 58 - suspRollVel * 8.5) * totalDt;
    suspRoll += suspRollVel * totalDt;

    const targetAirPitch = state.airborne
      ? Math.max(-0.22, Math.min(0.24, Math.atan2(state.vy, Math.max(9, Math.abs(state.speed))) * 0.92))
      : state.slope * 0.92;
    smoothAirPitch += (targetAirPitch - smoothAirPitch) * Math.min(1, totalDt * (state.airborne ? 6.5 : 14.0));
    state.pitch = smoothAirPitch + suspPitch;
    state.roll = suspRoll;
    updateQuaternion();

    // 6-speed WRC rally gearbox + RPM (directly correlates Gear 1–6 with Pace-Note Turn Grades 1–6!)
    const kmh = Math.hypot(state.vx, state.vz) * 3.6;
    if (kmh > state.topSpeedKmh) state.topSpeedKmh = kmh;
    if (state.speed < -0.6) {
      state.gear = 'R';
      state.rpm = Math.min(1, 0.25 + kmh / 45);
    } else {
      const thresholds = [0, 32, 58, 84, 108, 130, 160];
      let g = 1;
      for (let i = 1; i <= 6; i++) {
        if (kmh >= thresholds[i - 1]) g = i;
      }
      state.gear = g;
      const low = thresholds[g - 1];
      const high = thresholds[g];
      const gearFrac = (kmh - low) / Math.max(1, high - low);
      state.rpm = Math.min(1, Math.max(0.14, 0.22 + gearFrac * 0.78 + (state.drifting && throttle > 0 ? 0.1 : 0)));
    }

    if (state.running && !state.finished && state.distAlongStage >= stage.totalDistance - 16) {
      state.finished = true;
    }
  }

  return {
    state,
    step,
    resetToRoad,
  };
}
