import * as THREE from 'three';
import { wrapAngle } from './stage.js';

/**
 * WRC TV Broadcast Replay Recorder & Dynamic Multi-Angle Camera Director!
 *  - Records lightweight 20 Hz telemetry frames during the stage (~200 KB for a full 2.7km run)
 *  - Interpolates position & 3D quaternion via slerp for silky 60fps playback (even in 0.5x slow-mo!)
 *  - Auto TV Director dynamically cuts between:
 *      1. Trackside Static Panning Tripod Cameras (telephoto zoom as the car slides past corners!)
 *      2. TV Helicopter Aerial Cam (sweeping high overhead shot!)
 *      3. Dynamic Chase Cam
 *      4. Low Rally Fender / Wheel Cam
 *      5. Onboard Hood Cam
 */
export function createReplaySystem() {
  const frames = [];
  let lastRecordT = -1;

  // Playback state
  let active = false;
  let playing = true;
  let playTime = 0;
  let speedMul = 1.0; // 0.5 | 1 | 2
  let camMode = 'auto'; // 'auto' | 'trackside' | 'heli' | 'chase' | 'bumper' | 'onboard'

  // Auto TV Director state
  const DIRECTOR_CYCLE = ['trackside', 'heli', 'trackside', 'bumper', 'chase', 'trackside', 'onboard'];
  let directorIdx = 0;
  let cutTimer = 0;
  let currentSubCam = 'trackside';

  // Static Trackside Tripod position + smooth heli camera state
  const tripodPos = new THREE.Vector3();
  let tripodDist = -999;
  let tripodReady = false;
  const smoothPos = new THREE.Vector3();
  let smoothInit = false;

  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();

  function reset() {
    frames.length = 0;
    lastRecordT = -1;
    active = false;
    playing = true;
    playTime = 0;
    tripodReady = false;
    smoothInit = false;
  }

  function record(state) {
    if (!state || !state.running) return;
    const t = state.elapsed || 0;
    if (lastRecordT >= 0 && t - lastRecordT < 0.048 && !state.finished) return;
    lastRecordT = t;

    frames.push({
      t,
      x: state.x,
      y: state.y,
      z: state.z,
      qx: state.qx ?? 0,
      qy: state.qy ?? 0,
      qz: state.qz ?? 0,
      qw: state.qw ?? 1,
      heading: state.heading || 0,
      speed: state.speed || 0,
      lateralSpeed: state.lateralSpeed || 0,
      steer: state.steer || 0,
      slipAngle: state.slipAngle || 0,
      slope: state.slope || 0,
      braking: !!state.braking,
      throttle: state.throttle || 0,
      drifting: !!state.drifting,
      offRoad: !!state.offRoad,
      inSplash: !!state.inSplash,
      airborne: !!state.airborne,
      surfaceId: state.surfaceId || 'gravel',
      surfaceDustColor: state.surfaceDustColor || 0xb99d7c,
      wipersOn: !!state.wipersOn,
      lightsMode: state.lightsMode || 0,
      distAlongStage: state.distAlongStage || 0,
      progress: state.progress || 0,
      gear: state.gear || 1,
      rpm: state.rpm || 0.2,
      elapsed: t,
      running: true,
      finished: !!state.finished,
    });
  }

  function getDuration() {
    return frames.length > 0 ? frames[frames.length - 1].t : 0;
  }

  function start(camera) {
    if (frames.length < 4) return false;
    active = true;
    playing = true;
    playTime = 0;
    speedMul = 1.0;
    camMode = 'auto';
    directorIdx = 0;
    currentSubCam = DIRECTOR_CYCLE[0];
    cutTimer = 4.4;
    tripodReady = false;
    smoothInit = false;
    if (camera) {
      camera.fov = 52;
      camera.updateProjectionMatrix();
    }
    return true;
  }

  function stop(camera) {
    active = false;
    playing = false;
    tripodReady = false;
    smoothInit = false;
    if (camera) {
      camera.fov = 68;
      camera.updateProjectionMatrix();
    }
  }

  function sampleAt(t) {
    if (frames.length === 0) return null;
    if (frames.length === 1 || t <= frames[0].t) return frames[0];
    const last = frames[frames.length - 1];
    if (t >= last.t) return last;

    // Binary search for frame bracket [lo, lo+1]
    let lo = 0;
    let hi = frames.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= t) lo = mid;
      else hi = mid;
    }

    const a = frames[lo];
    const b = frames[hi];
    const span = Math.max(0.0001, b.t - a.t);
    const k = Math.max(0, Math.min(1, (t - a.t) / span));

    qa.set(a.qx, a.qy, a.qz, a.qw);
    qb.set(b.qx, b.qy, b.qz, b.qw);
    qa.slerp(qb, k);

    return {
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      z: a.z + (b.z - a.z) * k,
      qx: qa.x,
      qy: qa.y,
      qz: qa.z,
      qw: qa.w,
      heading: wrapAngle(a.heading + wrapAngle(b.heading - a.heading) * k),
      speed: a.speed + (b.speed - a.speed) * k,
      lateralSpeed: a.lateralSpeed + (b.lateralSpeed - a.lateralSpeed) * k,
      steer: a.steer + (b.steer - a.steer) * k,
      slipAngle: a.slipAngle + (b.slipAngle - a.slipAngle) * k,
      slope: a.slope + (b.slope - a.slope) * k,
      braking: k < 0.5 ? a.braking : b.braking,
      throttle: (a.throttle || 0) + ((b.throttle || 0) - (a.throttle || 0)) * k,
      drifting: k < 0.5 ? !!a.drifting : !!b.drifting,
      offRoad: k < 0.5 ? a.offRoad : b.offRoad,
      inSplash: k < 0.5 ? a.inSplash : b.inSplash,
      airborne: k < 0.5 ? a.airborne : b.airborne,
      surfaceId: k < 0.5 ? a.surfaceId : b.surfaceId,
      surfaceDustColor: k < 0.5 ? a.surfaceDustColor : b.surfaceDustColor,
      wipersOn: k < 0.5 ? a.wipersOn : b.wipersOn,
      lightsMode: k < 0.5 ? a.lightsMode : b.lightsMode,
      distAlongStage: a.distAlongStage + (b.distAlongStage - a.distAlongStage) * k,
      progress: a.progress + (b.progress - a.progress) * k,
      gear: k < 0.5 ? a.gear : b.gear,
      rpm: a.rpm + (b.rpm - a.rpm) * k,
      elapsed: t,
      running: true,
      finished: false,
    };
  }

  function placeTracksideTripod(stage, state) {
    const lead = Math.max(24, Math.min(48, 22 + Math.abs(state.speed) * 1.15));
    const targetDist = Math.min(stage.totalDistance - 8, state.distAlongStage + lead);
    const pt = stage.sampleAtDist(targetDist);
    // Prefer the outside bank of upcoming turns (dramatic rally drift shot!), alternating sides on straights
    const curv = stage.points[pt.index]?.curvature || 0;
    const side = Math.abs(curv) > 0.012 ? (curv > 0 ? -1 : 1) : (directorIdx % 2 === 0 ? 1 : -1);
    const outDist = (pt.halfWidth || 5.0) + 4.8;
    const tx = pt.x + Math.cos(pt.heading) * side * outDist;
    const tz = pt.z + Math.sin(pt.heading) * side * outDist;
    const ty = Math.max(pt.y + 1.8, stage.sampleVisualTerrainHeight(tx, tz) + 2.1);
    tripodPos.set(tx, ty, tz);
    tripodDist = targetDist;
    tripodReady = true;
  }

  function advanceDirector(stage, state) {
    directorIdx = (directorIdx + 1) % DIRECTOR_CYCLE.length;
    currentSubCam = DIRECTOR_CYCLE[directorIdx];
    cutTimer = currentSubCam === 'trackside' ? 4.8 : currentSubCam === 'heli' ? 5.2 : 4.2;
    tripodReady = false;
    smoothInit = false;
    if (currentSubCam === 'trackside') {
      placeTracksideTripod(stage, state);
    }
  }

  function stepAndRenderCamera(dt, camera, stage, world, car) {
    if (!active || frames.length === 0) return null;

    const dur = getDuration();
    if (playing) {
      playTime += dt * speedMul;
      if (playTime >= dur) {
        playTime = 0; // Loop smoothly at the end of the broadcast replay!
        tripodReady = false;
        smoothInit = false;
      }
    }

    const st = sampleAt(playTime);
    if (!st) return null;

    // Update 3D car pose, wheels, lights & dust!
    car.updateVisuals(playing ? dt * speedMul : 0.001, st);

    const activeAngle = camMode === 'auto' ? currentSubCam : camMode;

    // Auto TV Director cut logic
    if (camMode === 'auto' && playing) {
      cutTimer -= dt;
      // Cut trackside camera right after the car blasts ~16m past the tripod!
      const passedTripod = activeAngle === 'trackside' && tripodReady && st.distAlongStage > tripodDist + 16;
      if (cutTimer <= 0 || passedTripod) {
        advanceDirector(stage, st);
      }
    }

    const angle = camMode === 'auto' ? currentSubCam : camMode;
    tmpQuat.set(st.qx, st.qy, st.qz, st.qw);
    tmpPos.set(st.x, st.y, st.z);
    tmpFwd.set(0, 0, -1).applyQuaternion(tmpQuat);
    tmpRight.set(1, 0, 0).applyQuaternion(tmpQuat);
    tmpUp.set(0, 1, 0).applyQuaternion(tmpQuat);

    let desiredFov = 60;

    if (angle === 'trackside') {
      if (!tripodReady || Math.abs(st.distAlongStage - tripodDist) > 65 || st.distAlongStage > tripodDist + 22) {
        placeTracksideTripod(stage, st);
      }
      camera.position.copy(tripodPos);
      camera.lookAt(st.x, st.y + 0.95, st.z);
      // Telephoto broadcast lens zoom: tighter zoom when car is far, wider as it blasts right past lens!
      const distToLens = tripodPos.distanceTo(tmpPos);
      desiredFov = Math.max(30, Math.min(58, 62 - distToLens * 0.65));
    } else if (angle === 'heli') {
      // Sweeping TV Helicopter aerial shot!
      const orbit = playTime * 0.28;
      const fx = Math.sin(st.heading);
      const fz = -Math.cos(st.heading);
      const rx = Math.cos(st.heading);
      const rz = Math.sin(st.heading);
      const targetX = st.x + fx * 10 + rx * (Math.sin(orbit) * 18 + 10);
      const targetY = st.y + 18.5 + Math.cos(orbit * 0.8) * 3.0;
      const targetZ = st.z + fz * 10 + rz * (Math.sin(orbit) * 18 + 10);
      if (!smoothInit) {
        smoothPos.set(targetX, targetY, targetZ);
        smoothInit = true;
      } else {
        const k = Math.min(1, dt * 3.2);
        smoothPos.x += (targetX - smoothPos.x) * k;
        smoothPos.y += (targetY - smoothPos.y) * k;
        smoothPos.z += (targetZ - smoothPos.z) * k;
      }
      camera.position.copy(smoothPos);
      camera.lookAt(st.x + fx * 5, st.y + 1.0, st.z + fz * 5);
      desiredFov = 46;
    } else if (angle === 'bumper') {
      // Dramatic low rally fender/wheel cam watching front wheel steer & gravel fly!
      camera.position
        .copy(tmpPos)
        .addScaledVector(tmpRight, -1.32)
        .addScaledVector(tmpUp, 0.56)
        .addScaledVector(tmpFwd, -0.55);
      const look = tmpPos
        .clone()
        .addScaledVector(tmpFwd, 12)
        .addScaledVector(tmpUp, 0.55);
      camera.lookAt(look);
      desiredFov = 70;
    } else if (angle === 'onboard') {
      // WRC Roof / Hood Broadcast Onboard Cam!
      camera.position
        .copy(tmpPos)
        .addScaledVector(tmpUp, 1.66)
        .addScaledVector(tmpFwd, 0.35);
      const look = camera.position
        .clone()
        .addScaledVector(tmpFwd, 26)
        .add(new THREE.Vector3(0, -1.1, 0));
      camera.lookAt(look);
      desiredFov = 68;
    } else {
      // Dynamic low broadcast Chase Cam
      const travelH = st.heading + st.slipAngle * 0.5;
      const fx = Math.sin(travelH);
      const fz = -Math.cos(travelH);
      const targetX = st.x - fx * 5.2;
      const targetY = st.y + 2.15;
      const targetZ = st.z - fz * 5.2;
      if (!smoothInit) {
        smoothPos.set(targetX, targetY, targetZ);
        smoothInit = true;
      } else {
        const k = Math.min(1, dt * 7.5);
        smoothPos.x += (targetX - smoothPos.x) * k;
        smoothPos.y += (targetY - smoothPos.y) * k;
        smoothPos.z += (targetZ - smoothPos.z) * k;
      }
      camera.position.copy(smoothPos);
      camera.lookAt(st.x + fx * 10, st.y + 0.95, st.z + fz * 10);
      desiredFov = 62;
    }

    if (Math.abs(camera.fov - desiredFov) > 0.25) {
      camera.fov += (desiredFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    }

    // Update sky, crowd parting, flares, and keep TV heli nearby during aerial replay!
    const amb = world.update(playing ? dt * speedMul : dt * 0.25, camera.position, st, angle === 'heli');

    return {
      state: st,
      playTime,
      duration: dur,
      playing,
      speedMul,
      camMode,
      activeAngle: angle,
      crowdIntensity: amb?.crowdIntensity || 0,
    };
  }

  return {
    reset,
    record,
    start,
    stop,
    stepAndRenderCamera,
    isActive: () => active,
    hasReplay: () => frames.length >= 6,
    getDuration,
    togglePlay() {
      playing = !playing;
      return playing;
    },
    seek(frac) {
      const dur = getDuration();
      playTime = Math.max(0, Math.min(dur, frac * dur));
      tripodReady = false;
      smoothInit = false;
    },
    cycleSpeed() {
      const order = [0.5, 1.0, 2.0];
      speedMul = order[(order.indexOf(speedMul) + 1) % order.length];
      return speedMul;
    },
    setCamMode(nextMode) {
      camMode = nextMode;
      tripodReady = false;
      smoothInit = false;
      if (nextMode !== 'auto') currentSubCam = nextMode;
    },
    cycleCamMode() {
      const order = ['auto', 'trackside', 'heli', 'chase', 'bumper', 'onboard'];
      const next = order[(order.indexOf(camMode) + 1) % order.length];
      this.setCamMode(next);
      return next;
    },
    getCamMode: () => camMode,
  };
}
