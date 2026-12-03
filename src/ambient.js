import * as THREE from 'three';
import { createRng, randRange } from './rng.js';

/**
 * Active-Segment Streaming Rally Ambience (Blazing-Fast 60fps Mobile + Desktop!):
 *  - Stores lightweight stage-sorted data for spectators, flags, flares & flashlights across the ENTIRE 2.7km stage
 *  - Allocates small fixed-size GPU InstancedMesh pools and streams ONLY the active segment around the car/camera
 *    ([dist - 75m .. dist + 185m]) via binary search + InstancedMesh.count!
 *  - Zero wasted CPU or GPU work on off-segment crowds — even in massive 🔥 Group B mode or instant TV Replay scrubs!
 */
export function createStageAmbience(worldGroup, stage) {
  const { points, timeOfDay, groupB, sampleVisualTerrainHeight } = stage;
  const rng = createRng(`${stage.seed}::ambience::${groupB ? 'grpb' : 'std'}`);

  const isNight = !!timeOfDay?.isNight;
  const isSunset = !!timeOfDay?.isSunset;
  const showLights = isNight || isSunset;

  // =========================================================
  // 1. REALISTIC SPECTATOR HOTSPOT ZONES (Empty wilderness between packed fan zones!)
  // =========================================================
  const spectators = []; // { baseX, y, baseZ, rx, rz, side, dist, phase, scale, jacketHex, isCloseGroupB, scatter, hasFlag, flagColor, flagPhase }
  const flares = [];     // { x, y, z, dist, colorHex, phase }
  const flashlights = []; // { x, y, z, dist }

  const jacketPalette = [
    0xef4444, 0x3b82f6, 0xfacc15, 0x22c55e, 0xf97316,
    0xffffff, 0x1e293b, 0xa855f7, 0x06b6d4, 0xe11d48,
  ];
  const flagPalette = [0xef4444, 0xfacc15, 0x22c55e, 0x3b82f6, 0xffffff, 0xf97316];

  // Build curated Spectator Zones along the stage: Start, Hairpins, Jumps, Splashes, sharp corners & Finish!
  const zones = []; // { startDist, endDist, weight }
  function addZone(centerDist, halfSpan, weight = 1.0) {
    const s = Math.max(8, centerDist - halfSpan);
    const e = Math.min(stage.totalDistance - 12, centerDist + halfSpan);
    // Merge overlapping zones so they form one epic amphitheater
    for (const z of zones) {
      if (s <= z.endDist + 22 && e >= z.startDist - 22) {
        z.startDist = Math.min(z.startDist, s);
        z.endDist = Math.max(z.endDist, e);
        z.weight = Math.max(z.weight, weight);
        return;
      }
    }
    zones.push({ startDist: s, endDist: e, weight });
  }

  addZone(26, 26, 1.0); // Start gantry fans
  addZone(stage.totalDistance - 35, 36, 1.15); // Finish gantry celebration!

  for (const sp of stage.featureSpans || []) {
    if (['hairpin', 'jump', 'splash', 'grade1', 'square'].includes(sp.kind)) {
      const mid = (sp.startDist + sp.endDist) * 0.5;
      const span = sp.kind === 'hairpin' ? 46 : sp.kind === 'jump' ? 38 : 34;
      addZone(mid, span, sp.kind === 'hairpin' ? 1.25 : 1.0);
    }
  }

  // Pick at most 2 extra dramatic mid-stage corners if there are big quiet gaps
  const sharpTurns = (stage.paceNotes || []).filter((n) => n.type === 'turn' && n.severity <= 3 && !n.isHairpin);
  let extraAdded = 0;
  for (const tn of sharpTurns) {
    if (extraAdded >= 2) break;
    const mid = (tn.startDist + tn.endDist) * 0.5;
    if (zones.every((z) => Math.abs(mid - (z.startDist + z.endDist) * 0.5) > 260)) {
      addZone(mid, 34, 0.95);
      extraAdded++;
    }
  }

  function tryAddSpectator(p, side, distOut, isCloseGroupB, flagChance) {
    const hw = p.halfWidth || stage.roadWidth * 0.5;
    if (p.feature === 'bridge' && distOut < hw + 1.5) return;
    if (p.feature === 'splash' && distOut < hw + 1.8) return;

    const wx = p.x + p.rx * side * distOut;
    const wz = p.z + p.rz * side * distOut;
    const wy = distOut <= hw + 1.6 ? p.y : Math.max(p.y - 0.35, sampleVisualTerrainHeight(wx, wz));

    const hasFlag = rng() < flagChance;
    spectators.push({
      baseX: wx,
      y: wy,
      baseZ: wz,
      rx: p.rx,
      rz: p.rz,
      side,
      dist: p.dist,
      phase: rng() * Math.PI * 2,
      scale: randRange(rng, 0.9, 1.14),
      jacketHex: jacketPalette[Math.floor(rng() * jacketPalette.length)],
      isCloseGroupB,
      scatter: 0,
      hasFlag,
      flagColor: flagPalette[Math.floor(rng() * flagPalette.length)],
      flagPhase: rng() * Math.PI * 2,
    });

    if (showLights && rng() < (isNight ? 0.44 : 0.16)) {
      flashlights.push({ x: wx, y: wy + 1.38, z: wz, dist: p.dist });
    }
  }

  // Populate PACKED fan zones with lots of flags & flares (even daytime smoke flares in packed hotspots!)
  for (const z of zones) {
    const startIdx = Math.max(4, Math.floor(z.startDist / stage.step));
    const endIdx = Math.min(points.length - 5, Math.ceil(z.endDist / stage.step));

    for (let i = startIdx; i <= endIdx; i += groupB ? 1 : 2) {
      const p = points[i];
      if (!p) continue;
      const hw = p.halfWidth || stage.roadWidth * 0.5;
      // Bell-curve density peaking in the middle of the spectator zone!
      const zoneFrac = (p.dist - z.startDist) / Math.max(1, z.endDist - z.startDist);
      const bell = Math.sin(Math.max(0, Math.min(1, zoneFrac)) * Math.PI);

      if (groupB) {
        // 🔥 GROUP B PACKED CORRIDOR: Dense multi-row walls right up to the road edge!
        for (const side of [-1, 1]) {
          if (rng() > 0.45 + bell * 0.55) continue;
          const rows = bell > 0.45 ? 3 : 2;
          for (let r = 0; r < rows; r++) {
            const frontRow = r === 0 && rng() < 0.80;
            const distOut = frontRow
              ? hw - randRange(rng, -0.25, 0.60) // perilously close to the course!
              : hw + randRange(rng, 0.9 + r * 0.9, 2.2 + r * 1.4);
            tryAddSpectator(p, side, distOut, frontRow, 0.22);
          }
        }
        // Rich clusters of crimson, fiery-orange & yellow rally flares inside packed zones!
        if (i % 5 === 0 && rng() < (showLights ? 0.65 : 0.32)) {
          const fSide = rng() < 0.5 ? -1 : 1;
          const fDist = hw + randRange(rng, 1.2, 3.4);
          const fx = p.x + p.rx * fSide * fDist;
          const fz = p.z + p.rz * fSide * fDist;
          const fy = Math.max(p.y, sampleVisualTerrainHeight(fx, fz)) + 1.38;
          const fCol = rng() < 0.58 ? 0xff241a : rng() < 0.85 ? 0xff7b1c : 0xfacc15;
          flares.push({ x: fx, y: fy, z: fz, dist: p.dist, colorHex: fCol, phase: rng() * Math.PI * 2 });
        }
      } else {
        // NORMAL MODE: Packed cheering fan banks (safe behind verge) with generous flags & flares!
        const mainSide = p.curvature > 0.015 ? 1 : p.curvature < -0.015 ? -1 : (i % 4 === 0 ? -1 : 1);
        const sides = bell > 0.55 ? [-1, 1] : [mainSide];
        for (const side of sides) {
          const count = bell > 0.5 ? 3 : 2;
          for (let r = 0; r < count; r++) {
            const distOut = hw + randRange(rng, 2.3 + r * 0.9, 3.8 + r * 1.4);
            tryAddSpectator(p, side, distOut, false, 0.28);
          }
        }
        if (i % 6 === 0 && rng() < (showLights ? 0.55 : 0.24)) {
          const fDist = hw + randRange(rng, 2.4, 4.4);
          const fx = p.x + p.rx * mainSide * fDist;
          const fz = p.z + p.rz * mainSide * fDist;
          const fy = Math.max(p.y, sampleVisualTerrainHeight(fx, fz)) + 1.38;
          const fCol = rng() < 0.62 ? 0xff241a : 0xff7b1c;
          flares.push({ x: fx, y: fy, z: fz, dist: p.dist, colorHex: fCol, phase: rng() * Math.PI * 2 });
        }
      }
    }
  }

  // Outside packed zones: mostly empty wilderness, with only rare lone marshals / 2-person photographer pairs!
  for (let d = 160; d < stage.totalDistance - 160; d += randRange(rng, 175, 290)) {
    if (zones.some((z) => d >= z.startDist - 40 && d <= z.endDist + 40)) continue;
    const idx = Math.min(points.length - 5, Math.max(5, Math.floor(d / stage.step)));
    const p = points[idx];
    const hw = p.halfWidth || stage.roadWidth * 0.5;
    const side = rng() < 0.5 ? -1 : 1;
    const pairCount = rng() < 0.5 ? 1 : 2;
    for (let k = 0; k < pairCount; k++) {
      tryAddSpectator(p, side, hw + randRange(rng, 2.8, 5.2), false, 0.12);
    }
  }

  // Ensure strictly sorted by stage distance for O(log N) binary-search streaming
  spectators.sort((a, b) => a.dist - b.dist);
  flares.sort((a, b) => a.dist - b.dist);
  flashlights.sort((a, b) => a.dist - b.dist);

  // =========================================================
  // 2. COMPACT FIXED-SIZE GPU POOLS (Only renders active segment!)
  // =========================================================
  const MAX_ACTIVE_SPECS = 300;
  const MAX_ACTIVE_FLAGS = 84;
  const MAX_ACTIVE_FLARES = 26;
  const SMOKE_PER_FLARE = 3;
  const MAX_ACTIVE_FLASHLIGHTS = 150;

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // Spectators GPU pool (count dynamically set to active visible count each frame!)
  const legGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.72, 5);
  legGeo.translate(0, 0.36, 0);
  const torsoGeo = new THREE.CylinderGeometry(0.20, 0.17, 0.68, 6);
  torsoGeo.translate(0, 1.04, 0);
  const headGeo = new THREE.SphereGeometry(0.16, 6, 5);
  headGeo.translate(0, 1.54, 0);

  const legInst = new THREE.InstancedMesh(legGeo, new THREE.MeshLambertMaterial({ color: 0x1e293b }), MAX_ACTIVE_SPECS);
  const torsoInst = new THREE.InstancedMesh(torsoGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_ACTIVE_SPECS);
  const headInst = new THREE.InstancedMesh(headGeo, new THREE.MeshLambertMaterial({ color: 0xf1c29b }), MAX_ACTIVE_SPECS);
  legInst.count = 0;
  torsoInst.count = 0;
  headInst.count = 0;
  legInst.frustumCulled = false;
  torsoInst.frustumCulled = false;
  headInst.frustumCulled = false;
  // Pre-allocate instanceColor buffer so dynamic per-frame re-indexing never stalls!
  for (let i = 0; i < MAX_ACTIVE_SPECS; i++) {
    torsoInst.setColorAt(i, colorTmp.setHex(0xffffff));
  }
  worldGroup.add(legInst, torsoInst, headInst);

  // Waving Rally Flags GPU pool
  const flagGeo = new THREE.PlaneGeometry(0.62, 0.40);
  flagGeo.translate(0.31, 0, 0);
  const flagInst = new THREE.InstancedMesh(
    flagGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
    MAX_ACTIVE_FLAGS
  );
  flagInst.count = 0;
  flagInst.frustumCulled = false;
  for (let i = 0; i < MAX_ACTIVE_FLAGS; i++) {
    flagInst.setColorAt(i, colorTmp.setHex(0xffffff));
  }
  worldGroup.add(flagInst);

  // =========================================================
  // 3. NIGHT & SUNSET FLARES, SMOKE PLUMES & FLASHLIGHTS POOLS
  // =========================================================
  const flareLights = [];
  let flareTipInst = null;
  let flareSmokeInst = null;
  let flGeo = null;
  let flPosArr = null;
  let flPoints = null;

  if (flares.length > 0) {
    const tipGeo = new THREE.SphereGeometry(0.18, 6, 5);
    flareTipInst = new THREE.InstancedMesh(tipGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_ACTIVE_FLARES);
    flareTipInst.count = 0;
    flareTipInst.frustumCulled = false;
    for (let i = 0; i < MAX_ACTIVE_FLARES; i++) {
      flareTipInst.setColorAt(i, colorTmp.setHex(0xff261b));
    }
    worldGroup.add(flareTipInst);

    const smokeGeo = new THREE.DodecahedronGeometry(0.55, 0);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: isNight ? 0.44 : isSunset ? 0.34 : 0.32,
      depthWrite: false,
    });
    flareSmokeInst = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_ACTIVE_FLARES * SMOKE_PER_FLARE);
    flareSmokeInst.count = 0;
    flareSmokeInst.frustumCulled = false;
    for (let i = 0; i < MAX_ACTIVE_FLARES * SMOKE_PER_FLARE; i++) {
      flareSmokeInst.setColorAt(i, colorTmp.setHex(0xff5544));
    }
    worldGroup.add(flareSmokeInst);

    const poolCount = Math.min(6, flares.length);
    for (let i = 0; i < poolCount; i++) {
      const pl = new THREE.PointLight(0xff3322, isNight ? 28 : 12, isNight ? 32 : 20, 1.4);
      pl.position.set(0, -100, 0);
      worldGroup.add(pl);
      flareLights.push(pl);
    }
  }

  if (flashlights.length > 0) {
    flPosArr = new Float32Array(MAX_ACTIVE_FLASHLIGHTS * 3);
    flGeo = new THREE.BufferGeometry();
    flGeo.setAttribute('position', new THREE.BufferAttribute(flPosArr, 3));
    flGeo.setDrawRange(0, 0);
    const flMat = new THREE.PointsMaterial({
      color: 0xfff5d6,
      size: isNight ? 0.55 : 0.35,
      map: createSoftGlowTexture(),
      transparent: true,
      opacity: isNight ? 0.92 : 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    flPoints = new THREE.Points(flGeo, flMat);
    flPoints.frustumCulled = false;
    worldGroup.add(flPoints);
  }

  // Photographer Camera Flash Light
  const camFlashLight = new THREE.PointLight(0xffffff, 0, 26, 1.5);
  camFlashLight.position.set(0, -100, 0);
  const camFlashSprite = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 })
  );
  worldGroup.add(camFlashLight, camFlashSprite);
  let camFlashTimer = 0;
  let nextCamFlashCooldown = 0.6;

  // =========================================================
  // 4. RALLY TV BROADCAST HELICOPTER (Periodic Overflights)
  // =========================================================
  const heli = buildBroadcastHelicopter(isNight || isSunset);
  worldGroup.add(heli.group);
  let heliClock = 0;
  let heliPassActive = true;
  let heliPassTimer = 0;
  let nextHeliPass = 16;
  const heliPos = new THREE.Vector3(0, 26, 0);

  // Fast O(log N) binary search for first item with item.dist >= targetDist
  function lowerBound(arr, targetDist) {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid].dist < targetDist) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // =========================================================
  // 5. PER-FRAME ACTIVE-SEGMENT STREAMING UPDATE
  // =========================================================
  let animTime = 0;

  function update(dt, camPos, carState = null, forceHeliNear = false) {
    animTime += dt;
    const carX = carState?.x ?? camPos.x;
    const carZ = carState?.z ?? camPos.z;
    const carDist = carState?.distAlongStage ?? 0;
    const carSpeed = Math.abs(carState?.speed ?? 0);

    // Active segment distance window around the car!
    const winMin = carDist - 75;
    const winMax = carDist + 185;

    // 1. Stream ONLY active-segment spectators & flags into compact GPU pools!
    let activeSpecs = 0;
    let activeFlags = 0;
    let closeCrowdScore = 0;
    let flashCandidate = null;

    if (spectators.length > 0) {
      const startIdx = lowerBound(spectators, winMin);
      for (let i = startIdx; i < spectators.length; i++) {
        const s = spectators[i];
        if (s.dist > winMax) break;
        if (activeSpecs >= MAX_ACTIVE_SPECS) break;

        const dx = s.baseX - carX;
        const dz = s.baseZ - carZ;
        const distToCar = Math.hypot(dx, dz);

        // Accumulate proximity crowd density for live crowd cheering audio swell!
        if (distToCar < 48) {
          closeCrowdScore += 1 - distToCar / 48;
        }

        // Group B parting wave: front-row spectators jump back as the car screams past!
        const targetScatter =
          s.isCloseGroupB && distToCar < 26
            ? Math.min(3.4, ((26 - distToCar) / 14) * 3.1)
            : distToCar < 10
              ? Math.min(2.2, ((10 - distToCar) / 6) * 2.0)
              : 0;
        const rate = targetScatter > s.scatter ? 14.0 : 2.8;
        s.scatter += (targetScatter - s.scatter) * Math.min(1, rate * dt);

        const curX = s.baseX + s.rx * s.side * s.scatter;
        const curZ = s.baseZ + s.rz * s.side * s.scatter;
        const cheerAmp = distToCar < 35 ? 0.16 : 0.06;
        const hop = Math.abs(Math.sin(animTime * (distToCar < 35 ? 8.5 : 4.2) + s.phase)) * cheerAmp;

        dummy.position.set(curX, s.y + hop, curZ);
        dummy.rotation.set(0, Math.atan2(carX - curX, carZ - curZ), 0);
        dummy.scale.setScalar(s.scale);
        dummy.updateMatrix();

        legInst.setMatrixAt(activeSpecs, dummy.matrix);
        torsoInst.setMatrixAt(activeSpecs, dummy.matrix);
        headInst.setMatrixAt(activeSpecs, dummy.matrix);
        colorTmp.setHex(s.jacketHex);
        torsoInst.setColorAt(activeSpecs, colorTmp);
        activeSpecs++;

        if (s.hasFlag && activeFlags < MAX_ACTIVE_FLAGS) {
          dummy.position.set(curX, s.y + 1.85, curZ);
          dummy.rotation.set(0, Math.sin(animTime * 5.2 + s.flagPhase) * 0.65, Math.sin(animTime * 6.5 + s.flagPhase) * 0.22);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          flagInst.setMatrixAt(activeFlags, dummy.matrix);
          colorTmp.setHex(s.flagColor);
          flagInst.setColorAt(activeFlags, colorTmp);
          activeFlags++;
        }

        if (!flashCandidate && distToCar > 8 && distToCar < 34 && Math.random() < 0.08) {
          flashCandidate = s;
        }
      }
    }

    legInst.count = activeSpecs;
    torsoInst.count = activeSpecs;
    headInst.count = activeSpecs;
    if (activeSpecs > 0) {
      legInst.instanceMatrix.needsUpdate = true;
      torsoInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
    }

    flagInst.count = activeFlags;
    if (activeFlags > 0) {
      flagInst.instanceMatrix.needsUpdate = true;
      if (flagInst.instanceColor) flagInst.instanceColor.needsUpdate = true;
    }

    // 2. Stream ONLY active-segment flares, smoke plumes & pooled PointLights!
    if (flares.length > 0 && flareTipInst && flareSmokeInst) {
      const startF = lowerBound(flares, winMin);
      let activeFlares = 0;
      const activeList = [];

      for (let i = startF; i < flares.length; i++) {
        const f = flares[i];
        if (f.dist > winMax) break;
        if (activeFlares >= MAX_ACTIVE_FLARES) break;

        const pulse = 0.85 + Math.sin(animTime * 19 + f.phase) * 0.25;
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(pulse);
        dummy.updateMatrix();
        flareTipInst.setMatrixAt(activeFlares, dummy.matrix);
        colorTmp.setHex(f.colorHex);
        flareTipInst.setColorAt(activeFlares, colorTmp);

        const smokeCol = colorTmp.clone().lerp(new THREE.Color(0xffb4a2), 0.35);
        for (let k = 0; k < SMOKE_PER_FLARE; k++) {
          const sIdx = activeFlares * SMOKE_PER_FLARE + k;
          const t = (animTime * 0.42 + k / SMOKE_PER_FLARE) % 1.0;
          const driftX = Math.sin(animTime * 0.9 + f.phase + k) * t * 1.4;
          const driftZ = Math.cos(animTime * 0.7 + f.phase) * t * 1.1;
          dummy.position.set(f.x + driftX, f.y + 0.25 + t * 5.4, f.z + driftZ);
          dummy.scale.setScalar(0.35 + t * 2.1);
          dummy.updateMatrix();
          flareSmokeInst.setMatrixAt(sIdx, dummy.matrix);
          flareSmokeInst.setColorAt(sIdx, smokeCol);
        }

        activeList.push({ f, d2: (f.x - carX) ** 2 + (f.z - carZ) ** 2 });
        activeFlares++;
      }

      flareTipInst.count = activeFlares;
      flareSmokeInst.count = activeFlares * SMOKE_PER_FLARE;
      if (activeFlares > 0) {
        flareTipInst.instanceMatrix.needsUpdate = true;
        if (flareTipInst.instanceColor) flareTipInst.instanceColor.needsUpdate = true;
        flareSmokeInst.instanceMatrix.needsUpdate = true;
        if (flareSmokeInst.instanceColor) flareSmokeInst.instanceColor.needsUpdate = true;
      }

      activeList.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < flareLights.length; i++) {
        const pick = activeList[i];
        const pl = flareLights[i];
        if (pick && pick.d2 < 120 * 120) {
          pl.position.set(pick.f.x, pick.f.y + 0.35, pick.f.z);
          pl.color.setHex(pick.f.colorHex);
          const baseInt = isNight ? 32 : isSunset ? 14 : 4;
          pl.intensity = baseInt * (0.82 + Math.sin(animTime * 23 + pick.f.phase) * 0.18);
        } else {
          pl.intensity = 0;
        }
      }
    }

    // 3. Stream ONLY active-segment spectator flashlights!
    if (flGeo && flPosArr && flashlights.length > 0) {
      const startL = lowerBound(flashlights, winMin);
      let activeFl = 0;
      for (let i = startL; i < flashlights.length; i++) {
        const fl = flashlights[i];
        if (fl.dist > winMax) break;
        if (activeFl >= MAX_ACTIVE_FLASHLIGHTS) break;
        flPosArr[activeFl * 3] = fl.x;
        flPosArr[activeFl * 3 + 1] = fl.y;
        flPosArr[activeFl * 3 + 2] = fl.z;
        activeFl++;
      }
      flGeo.setDrawRange(0, activeFl);
      if (activeFl > 0) flGeo.attributes.position.needsUpdate = true;
    }

    // Occasional photographer camera flash from active segment crowd!
    if (camFlashTimer > 0) {
      camFlashTimer -= dt;
      const a = Math.max(0, camFlashTimer / 0.075);
      camFlashLight.intensity = a * (isNight ? 55 : 22);
      camFlashSprite.material.opacity = a;
    } else if (flashCandidate && carSpeed > 8) {
      nextCamFlashCooldown -= dt;
      if (nextCamFlashCooldown <= 0) {
        nextCamFlashCooldown = (groupB ? 0.55 : 1.4) + Math.random() * (isNight ? 1.1 : 2.2);
        camFlashLight.position.set(flashCandidate.baseX, flashCandidate.y + 1.5, flashCandidate.baseZ);
        camFlashSprite.position.set(flashCandidate.baseX, flashCandidate.y + 1.5, flashCandidate.baseZ);
        camFlashTimer = 0.075;
      }
    }

    // 4. Periodic TV Broadcast Helicopter Overflights
    heliClock += dt;
    heli.mainRotor.rotation.y += dt * 28;
    heli.tailRotor.rotation.x += dt * 36;
    heli.strobe.material.color.setHex(Math.sin(heliClock * 9) > 0.55 ? 0xff2222 : 0x330505);

    if (forceHeliNear) {
      heliPassActive = true;
    } else if (!heliPassActive) {
      nextHeliPass -= dt;
      if (nextHeliPass <= 0) {
        heliPassActive = true;
        heliPassTimer = 0;
      }
    } else {
      heliPassTimer += dt;
      if (heliPassTimer > 14) {
        heliPassActive = false;
        nextHeliPass = 18 + Math.random() * 14;
      }
    }

    if (heliPassActive) {
      heli.group.visible = true;
      const aheadPt = stage.sampleAtDist(
        Math.min(stage.totalDistance - 10, carDist + (forceHeliNear ? 20 : 10 + heliPassTimer * 5))
      );
      const orbitSide = Math.sin(heliClock * 0.35) * (forceHeliNear ? 22 : 28);
      const targetX = aheadPt.x + Math.cos(aheadPt.heading) * orbitSide;
      const targetY = aheadPt.y + (forceHeliNear ? 20 : 22 + Math.sin(heliClock * 0.6) * 3.5);
      const targetZ = aheadPt.z + Math.sin(aheadPt.heading) * orbitSide;

      if (heliPos.distanceToSquared(new THREE.Vector3(targetX, targetY, targetZ)) > 220 * 220) {
        heliPos.set(targetX, targetY, targetZ);
      } else {
        heliPos.x += (targetX - heliPos.x) * Math.min(1, dt * 1.8);
        heliPos.y += (targetY - heliPos.y) * Math.min(1, dt * 1.8);
        heliPos.z += (targetZ - heliPos.z) * Math.min(1, dt * 1.8);
      }

      heli.group.position.copy(heliPos);
      const lookYaw = Math.atan2(carX - heliPos.x, carZ - heliPos.z);
      heli.group.rotation.set(0.14, lookYaw, Math.sin(heliClock * 0.5) * 0.16, 'YXZ');
    } else {
      heli.group.visible = false;
    }

    // Normalized live crowd audio intensity (0 = silent wilderness, 1 = roaring packed fan amphitheater!)
    const crowdIntensity = Math.min(1, closeCrowdScore / (groupB ? 22 : 11));
    return { crowdIntensity };
  }

  return {
    update,
    getHeliPosition: () => heliPos,
    spectatorCount: spectators.length,
    flareCount: flares.length,
  };
}

function buildBroadcastHelicopter(withSpotlight) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.15 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.4 });

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.45, 3.6), bodyMat);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 1.1), glassMat);
  nose.position.set(0, -0.05, 2.0);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.32, 3.64), redMat);
  stripe.position.set(0, -0.22, 0);

  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 4.4), bodyMat);
  boom.position.set(0, 0.28, -3.7);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 0.85), redMat);
  fin.position.set(0, 0.72, -5.7);

  const skidGeo = new THREE.BoxGeometry(0.12, 0.12, 3.8);
  const skidL = new THREE.Mesh(skidGeo, darkMat);
  skidL.position.set(-0.95, -1.15, 0.2);
  const skidR = skidL.clone();
  skidR.position.x = 0.95;

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.65, 6), darkMat);
  mast.position.set(0, 0.95, 0.1);
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.28, 0.1);
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.06, 0.28), darkMat);
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 8.6), darkMat);
  mainRotor.add(b1, b2);

  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.24, 0.75, -5.75);
  tailRotor.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.45, 0.14), darkMat));

  const strobe = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xff2222 })
  );
  strobe.position.set(0, -0.82, -0.8);

  group.add(cabin, nose, stripe, boom, fin, skidL, skidR, mast, mainRotor, tailRotor, strobe);

  if (withSpotlight) {
    const beamGeo = new THREE.ConeGeometry(4.8, 22, 12, 1, true);
    beamGeo.translate(0, -11, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff8dc,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(0, -0.75, 1.6);
    beam.rotation.x = 0.28;
    group.add(beam);
  }

  return { group, mainRotor, tailRotor, strobe };
}

function createSoftGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,245,210,0.65)');
  g.addColorStop(1, 'rgba(255,230,180,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
