import * as THREE from 'three';
import { createRng, randRange } from './rng.js';
import { createStageAmbience } from './ambient.js';

/**
 * Stylized Art-of-Rally 3D World Builder:
 *  - Atmospheric GLSL Sky Dome (3-band gradient, sun disc & halo, drifting procedural clouds) + Distant Mountains
 *  - Multi-surface vertex-colored road ribbon with feathered shoulder verges blending seamlessly into terrain
 *  - Vertex-colored road-carved heightfield terrain (zero folds on 8m hairpins, natural roadside dust blending)
 *  - Multi-species biome flora & props (Spruce + Birch/Oak + Bushes + Boulders; Mesas + Saguaro Cacti + Scrub; Frosted Pines + Birches + Snow Poles)
 *  - Bridges, Water Splashes, Inside-Apex Rocks, Corner Chevrons, Start/Finish Gantries & Weather Precipitation
 */
export function buildStageWorld(scene, stage) {
  const worldGroup = new THREE.Group();
  const { theme, weather, timeOfDay, points, roadWidth } = stage;
  const isNight = !!timeOfDay?.isNight;
  const isSunset = !!timeOfDay?.isSunset;
  const rng = createRng(`${stage.seed}::props`);

  const nearestRoadInfo = stage.nearestRoadSurface;
  const sampleTerrainHeight = stage.sampleVisualTerrainHeight;

  // 1. Atmospheric Horizon & Fog (supports independent Day / Sunset / Night x Clear / Fog / Rain!)
  const horizonHex = isNight
    ? weather.id === 'fog'
      ? 0x162235
      : 0x0d1729
    : isSunset
      ? weather.id === 'fog'
        ? 0xc99c8c
        : weather.id === 'rain'
          ? 0x6b5c6e
          : 0xf49257
      : weather.id === 'fog'
        ? 0xcbd5df
        : weather.id === 'rain'
          ? 0x67788a
          : theme.skyHorizon;

  scene.background = new THREE.Color(horizonHex);
  scene.fog = new THREE.Fog(horizonHex, weather.fogNear, weather.fogFar);

  // 2. Custom GLSL Sky Dome (gradient + sun/moon disc + drifting clouds) & Distant Mountain Silhouette
  const skyDome = buildSkyDome(theme, weather, timeOfDay);
  const mountainRing = buildDistantMountains(theme, weather, timeOfDay, rng);
  worldGroup.add(skyDome.mesh, mountainRing);

  // 3. Vibrant Three.js r170 Physical Lighting (Day, Golden Hour Sunset, or Moody Night!)
  scene.environmentIntensity = isNight ? 0.16 : isSunset ? 0.48 : 0.65;
  const hemiSky = isNight ? 0x3b588c : isSunset ? 0xffb780 : 0xeef6ff;
  const hemiGround = isNight
    ? 0x182133
    : isSunset
      ? 0x5c3c45
      : new THREE.Color(theme.groundColor).lerp(new THREE.Color(0xffffff), 0.35).getHex();
  const hemiIntensity = isNight
    ? 0.58
    : (weather.ambientIntensity * 2.1 + 0.35) * (isSunset ? 0.78 : 1.0);
  const hemiLight = new THREE.HemisphereLight(hemiSky, hemiGround, hemiIntensity);
  worldGroup.add(hemiLight);

  const sunIntensity = isNight
    ? 0.38
    : (weather.sunIntensity * 1.95 + 0.45) * (isSunset ? 0.92 : 1.0);
  const sunColor = isNight ? 0xa5c8ff : isSunset ? 0xff9e54 : 0xfff8e6;
  const sunLight = new THREE.DirectionalLight(sunColor, sunIntensity);
  if (isSunset) {
    sunLight.position.set(170, 52, -135);
  } else {
    sunLight.position.set(125, 190, 120);
  }
  worldGroup.add(sunLight);

  const fillLight = new THREE.DirectionalLight(isSunset ? 0x9b7ed4 : 0xdbeafe, isNight ? 0.28 : isSunset ? 0.68 : 0.95);
  fillLight.position.set(-130, 110, -110);
  worldGroup.add(fillLight);

  // 4. Multi-Surface Road Ribbon with Feathered Verge Shoulders (wet reflective shader when raining!)
  const isWetRain = (weather.rain || 0) >= 0.5 && theme.id !== 'snow';
  const roadTex = createNeutralRoadTexture();
  const roadGeo = buildBlendedRoadRibbon(points, theme);
  const roadMat = isWetRain
    ? new THREE.MeshStandardMaterial({
        map: roadTex,
        vertexColors: true,
        color: 0xd0dce6,
        roughness: 0.22,
        metalness: 0.14,
        envMapIntensity: 1.15,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    : new THREE.MeshLambertMaterial({
        map: roadTex,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  worldGroup.add(roadMesh);

  // 5. Vertex-Colored Road-Carved Terrain Heightfield (visibly dampened & glossy in rain!)
  const groundTex = createNeutralGroundTexture();
  const terrainGeo = buildCarvedTerrainGrid(stage.bounds, sampleTerrainHeight, nearestRoadInfo, theme);
  const terrainMat = isWetRain
    ? new THREE.MeshStandardMaterial({
        map: groundTex,
        vertexColors: true,
        color: 0xcbd5df,
        roughness: 0.52,
        metalness: 0.06,
        envMapIntensity: 0.7,
      })
    : new THREE.MeshLambertMaterial({
        map: groundTex,
        vertexColors: true,
      });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  worldGroup.add(terrainMesh);

  // 6. Special Physical Road Features (Bridges, Water Splashes, Don't-Cut Apex Boulders) + Standing Rainwater Puddles!
  addSpecialRoadFeatures(worldGroup, stage);
  if (isWetRain) {
    addRainWaterPuddles(worldGroup, stage, rng, sampleTerrainHeight);
  }

  // 7. Start & Finish Gantries
  worldGroup.add(buildGantry(points[2], roadWidth, 'START', 0x22c55e));
  worldGroup.add(buildGantry(points[points.length - 6], roadWidth, 'FINISH', 0xff5b2e));

  // 8. Multi-Species Roadside Trees, Bushes, Cacti, Rocks & Snow Poles
  addMultiSpeciesProps(worldGroup, stage, rng, nearestRoadInfo, sampleTerrainHeight);

  // 9. Rally Corner Chevron Signs
  addCornerChevrons(worldGroup, stage, nearestRoadInfo);

  // 10. Living Ambience: Spectators (Normal or Group B!), Night Flares & Flashlights, TV Helicopter!
  const ambience = createStageAmbience(worldGroup, stage);

  // 11. Precipitation Particles (Rain / Snow)
  const precip = buildPrecipitation(stage);
  if (precip) worldGroup.add(precip.mesh);

  scene.add(worldGroup);

  return {
    group: worldGroup,
    getHeliPosition: () => ambience.getHeliPosition(),
    update(dt, camPos, carState = null, forceHeliNear = false) {
      skyDome.update(dt, camPos);
      mountainRing.position.set(camPos.x, camPos.y * 0.35 - 12, camPos.z);
      const amb = ambience.update(dt, camPos, carState, forceHeliNear);
      if (precip) precip.update(dt, camPos);
      return amb;
    },
    dispose() {
      scene.remove(worldGroup);
      worldGroup.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}

/**
 * Custom GLSL Atmospheric Sky Dome with smooth 3-band Rayleigh gradient, glowing sun/moon disc,
 * and soft drifting procedural clouds.
 */
function buildSkyDome(theme, weather, timeOfDay) {
  const isNight = !!timeOfDay?.isNight;
  const isSunset = !!timeOfDay?.isSunset;

  const topColor = isNight
    ? new THREE.Color(0x040814)
    : isSunset
      ? new THREE.Color(weather.id === 'rain' ? 0x2a2438 : 0x222659)
      : weather.id === 'rain'
        ? new THREE.Color(0x3a4859)
        : weather.id === 'fog'
          ? new THREE.Color(0x9aaab9)
          : new THREE.Color(theme.skyTop);

  const midColor = isNight
    ? new THREE.Color(0x0d1b36)
    : isSunset
      ? new THREE.Color(weather.id === 'rain' ? 0x524259 : 0x8d4f7a)
      : weather.id === 'rain'
        ? new THREE.Color(0x556678)
        : weather.id === 'fog'
          ? new THREE.Color(0xb8c6d4)
          : new THREE.Color(theme.skyMid || 0x7cb0e0);

  const horizonColor = isNight
    ? new THREE.Color(weather.id === 'fog' ? 0x162235 : 0x14223d)
    : isSunset
      ? new THREE.Color(weather.id === 'fog' ? 0xc99c8c : weather.id === 'rain' ? 0x6b5c6e : 0xf49257)
      : weather.id === 'rain'
        ? new THREE.Color(0x67788a)
        : weather.id === 'fog'
          ? new THREE.Color(0xcbd5df)
          : new THREE.Color(theme.skyHorizon);

  const sunColor = isNight
    ? new THREE.Color(0xcbdcff)
    : isSunset
      ? new THREE.Color(0xffb562)
      : new THREE.Color(0xfff4d2);
  const sunDir = isSunset
    ? new THREE.Vector3(0.68, 0.14, -0.72).normalize()
    : new THREE.Vector3(0.55, isNight ? 0.42 : 0.38, -0.74).normalize();

  const uniforms = {
    uTopColor: { value: topColor },
    uMidColor: { value: midColor },
    uHorizonColor: { value: horizonColor },
    uSunColor: { value: sunColor },
    uSunDir: { value: sunDir },
    uTime: { value: 0 },
    uCloudAmount: { value: isNight ? 0.14 : weather.id === 'rain' ? 0.72 : weather.id === 'fog' ? 0.48 : isSunset ? 0.50 : 0.42 },
    uSunStrength: { value: weather.id === 'clear' ? (isSunset ? 1.35 : isNight ? 0.65 : 1.0) : 0.22 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uCloudAmount;
      uniform float uSunStrength;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        v += 0.55 * noise(p);
        v += 0.30 * noise(p * 2.1 + 1.7);
        v += 0.15 * noise(p * 4.3 + 4.1);
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Natural 3-band atmospheric sky gradient
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.26, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.78, h));

        // Sun / Moon disc + warm atmospheric halo
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunDot, 7.0) * 0.24 * uSunStrength;
        col += uSunColor * smoothstep(0.9965, 0.9992, sunDot) * 1.15 * uSunStrength;

        // Soft drifting cloud layer above horizon
        if (d.y > 0.03) {
          vec2 uv = d.xz / (d.y + 0.24) * 1.6 + vec2(uTime * 0.012, uTime * 0.006);
          float n = fbm(uv);
          float cloudMask = smoothstep(1.0 - uCloudAmount, 1.0 - uCloudAmount + 0.32, n) * smoothstep(0.03, 0.18, d.y);
          vec3 cloudCol = mix(uHorizonColor * 1.06, vec3(1.0), 0.55);
          col = mix(col, cloudCol, cloudMask * 0.58);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(370, 24, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;

  return {
    mesh,
    update(dt, camPos) {
      uniforms.uTime.value += dt;
      mesh.position.copy(camPos);
    },
  };
}

/**
 * Low-poly 360° distant mountain silhouette ring sitting gently in atmospheric haze.
 */
function buildDistantMountains(theme, weather, timeOfDay, rng) {
  const segs = 64;
  const radius = 310;
  const positions = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    const x = Math.cos(ang) * radius;
    const z = Math.sin(ang) * radius;
    const peak =
      22 +
      Math.sin(ang * 5 + 0.8) * 14 +
      Math.cos(ang * 11 + 2.1) * 9 +
      Math.sin(ang * 19) * 5 +
      (theme.id === 'snow' ? 18 : theme.id === 'desert' ? 6 : 10);

    positions.push(x, -26, z);
    positions.push(x, peak, z);

    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const isNight = !!timeOfDay?.isNight;
  const isSunset = !!timeOfDay?.isSunset;
  const mtHex = isNight
    ? 0x0e182e
    : isSunset
      ? 0x5c3d59
      : theme.id === 'desert'
        ? 0xb57b5b
        : theme.id === 'snow'
          ? 0xa8bfd4
          : 0x5c7a7c;

  const mat = new THREE.MeshBasicMaterial({
    color: mtHex,
    side: THREE.DoubleSide,
    fog: false,
    depthWrite: false,
    transparent: true,
    opacity: weather.id === 'fog' ? 0.35 : 0.72,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Multi-surface vertex-colored road ribbon with 4 columns per row:
 * [outerLeftVerge, roadLeft, roadRight, outerRightVerge]
 * Outer verges slope down slightly into the terrain and blend smoothly into the terrain color,
 * while road center smoothly transitions across Asphalt -> Gravel -> Mud / Sand / Snow / Ice!
 */
function buildBlendedRoadRibbon(points, theme) {
  const n = points.length;
  const cols = 4;
  const positions = new Float32Array(n * cols * 3);
  const colors = new Float32Array(n * cols * 3);
  const uvs = new Float32Array(n * cols * 2);
  const indices = [];

  const groundCol = new THREE.Color(theme.groundColor);
  const tmpSurfCol = new THREE.Color();
  const nextSurfCol = new THREE.Color();
  const vergeCol = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const hw = p.halfWidth || 4.8;
    const camberLift = Math.sin(p.camber || 0) * hw;

    // Smoothly blend surface color over ~12m across surface-change boundaries!
    tmpSurfCol.setHex(p.surface?.color || 0x997c5e);
    const lookAhead = points[Math.min(n - 1, i + 6)];
    if (lookAhead.surface && lookAhead.surface.id !== p.surface?.id) {
      // Find exact boundary within next 6 samples
      let stepsToChange = 6;
      for (let k = 1; k <= 6; k++) {
        if (points[Math.min(n - 1, i + k)].surface?.id !== p.surface?.id) {
          stepsToChange = k;
          break;
        }
      }
      nextSurfCol.setHex(lookAhead.surface.color);
      tmpSurfCol.lerp(nextSurfCol, (6 - stepsToChange) / 12);
    }

    // Verge color blends road surface 40% with biome ground 60% -> zero harsh ribbon edge!
    vergeCol.copy(tmpSurfCol).lerp(groundCol, 0.62);

    const offsets = [-(hw + 1.4), -hw, hw, hw + 1.4];
    const yOffs = [-0.24 - camberLift, 0.08 - camberLift, 0.08 + camberLift, -0.24 + camberLift];
    const uCoords = [0.0, 0.12, 0.88, 1.0];
    const colRefs = [vergeCol, tmpSurfCol, tmpSurfCol, vergeCol];

    for (let c = 0; c < cols; c++) {
      const vi = (i * cols + c) * 3;
      positions[vi] = p.x + p.rx * offsets[c];
      positions[vi + 1] = p.y + yOffs[c];
      positions[vi + 2] = p.z + p.rz * offsets[c];

      colors[vi] = colRefs[c].r;
      colors[vi + 1] = colRefs[c].g;
      colors[vi + 2] = colRefs[c].b;

      const uvi = (i * cols + c) * 2;
      uvs[uvi] = uCoords[c];
      uvs[uvi + 1] = p.dist * 0.20;
    }

    if (i < n - 1) {
      for (let c = 0; c < cols - 1; c++) {
        const a = i * cols + c;
        const b = a + 1;
        const d = (i + 1) * cols + c;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * World-space road-carved heightfield terrain with organic vertex-color blending:
 * paints natural dusty/earthy road verges near the track and sunlit/shaded biome hills farther out!
 */
function buildCarvedTerrainGrid(bounds, sampleHeight, nearestRoadInfo, theme) {
  const pad = 80;
  const minX = bounds.minX - pad;
  const maxX = bounds.maxX + pad;
  const minZ = bounds.minZ - pad;
  const maxZ = bounds.maxZ + pad;

  const cell = 4.2;
  const cols = Math.max(4, Math.ceil((maxX - minX) / cell) + 1);
  const rows = Math.max(4, Math.ceil((maxZ - minZ) / cell) + 1);
  const dx = (maxX - minX) / (cols - 1);
  const dz = (maxZ - minZ) / (rows - 1);

  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  const baseGround = new THREE.Color(theme.groundColor);
  const accentGround = new THREE.Color(theme.groundAccent);
  const vergeCol = new THREE.Color();
  const outCol = new THREE.Color();

  for (let r = 0; r < rows; r++) {
    const wz = minZ + r * dz;
    for (let c = 0; c < cols; c++) {
      const wx = minX + c * dx;
      const wy = sampleHeight(wx, wz);
      const idx = r * cols + c;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;
      uvs[idx * 2] = wx * 0.055;
      uvs[idx * 2 + 1] = wz * 0.055;

      // Blend biome ground variation + organic roadside dust/verge transition!
      const patch = 0.5 + 0.5 * Math.sin(wx * 0.045) * Math.cos(wz * 0.042);
      outCol.copy(baseGround).lerp(accentGround, patch * 0.45);

      const info = nearestRoadInfo(wx, wz);
      const hw = info.halfWidth || 4.8;
      if (info.dist < hw + 11) {
        const t = Math.max(0, Math.min(1, 1 - (info.dist - hw) / 11));
        vergeCol.setHex(info.surface?.color || 0x8d7357);
        outCol.lerp(vergeCol, t * 0.52);
      }

      colors[idx * 3] = outCol.r;
      colors[idx * 3 + 1] = outCol.g;
      colors[idx * 3 + 2] = outCol.b;
    }
  }

  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let ptr = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = e;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-Species Instanced Flora & Props per Biome (4 distinct prop types each — rich & 60fps!)
 */
function addMultiSpeciesProps(worldGroup, stage, rng, nearestRoadInfo, sampleTerrainHeight) {
  const { points, roadWidth, theme } = stage;
  const minClear = roadWidth * 0.5 + 3.2;

  const groupA = []; // Tall pines / Mesas / Frosted Spruces
  const groupB = []; // Deciduous Birch/Oak / Saguaro Cacti / Bare Alpine Trees
  const groupC = []; // Bushes / Desert Scrub / Alpine Rocks
  const groupD = []; // Boulders / Red Rocks / Orange Snow Poles

  for (let i = 4; i < points.length - 4; i += 3) {
    const p = points[i];
    for (const side of [-1, 1]) {
      // Roadside snow poles in Glacier Pass
      if (theme.id === 'snow' && i % 9 === 0) {
        const px = p.x + p.rx * side * ((p.halfWidth || 4.8) + 1.2);
        const pz = p.z + p.rz * side * ((p.halfWidth || 4.8) + 1.2);
        if (nearestRoadInfo(px, pz).dist >= (p.halfWidth || 4.8) + 0.7) {
          groupD.push({ x: px, y: p.y, z: pz, scale: 1, rotY: 0 });
        }
      }

      const count = theme.id === 'desert' ? (rng() < 0.55 ? 2 : 1) : rng() < 0.75 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        // In Desert, keep roadside open & scenic — push big mesas far back onto the valley floor!
        const kindRoll = rng();
        const isFarMesa = theme.id === 'desert' && kindRoll < 0.14;
        const distOut = isFarMesa
          ? minClear + randRange(rng, 24, 62)
          : minClear + (k === 0 ? randRange(rng, 1.2, 15) : randRange(rng, 16, 48));
        const wx = p.x + p.rx * side * distOut + randRange(rng, -2.5, 2.5);
        const wz = p.z + p.rz * side * distOut + randRange(rng, -2.5, 2.5);
        if (nearestRoadInfo(wx, wz).dist < (isFarMesa ? minClear + 18 : minClear)) continue;

        const wy = sampleTerrainHeight(wx, wz) - 0.15;
        const scale = randRange(rng, 0.75, 1.55);
        const rotY = rng() * Math.PI * 2;
        const item = { x: wx, y: wy, z: wz, scale, rotY };

        if (theme.id === 'desert') {
          if (isFarMesa) groupA.push(item);          // Sparse monumental distant Mesas/Buttes
          else if (kindRoll < 0.36) groupB.push(item); // Dual-arm Saguaro Cacti
          else if (kindRoll < 0.72) groupC.push(item); // Sagebrush & Desert Agave
          else groupD.push(item);                      // Layered Red Sandstone Boulders
        } else {
          if (kindRoll < 0.44) groupA.push(item);
          else if (kindRoll < 0.72) groupB.push(item);
          else if (kindRoll < 0.90) groupC.push(item);
          else if (theme.id !== 'snow') groupD.push(item);
          else groupC.push(item);
        }
      }
    }
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  if (theme.id === 'forest') {
    // A: Multi-tiered Tall Douglas Fir / Spruce (trunk + lower wide cone + upper peak cone)
    if (groupA.length) {
      const trunkGeo = new THREE.CylinderGeometry(0.24, 0.40, 3.0, 5);
      trunkGeo.translate(0, 1.5, 0);
      const lowCone = new THREE.ConeGeometry(2.5, 4.8, 7);
      lowCone.translate(0, 4.4, 0);
      const topCone = new THREE.ConeGeometry(1.75, 4.4, 7);
      topCone.translate(0, 7.2, 0);

      const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x523724 }), groupA.length);
      const lows = new THREE.InstancedMesh(lowCone, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupA.length);
      const tops = new THREE.InstancedMesh(topCone, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupA.length);

      groupA.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.setScalar(pl.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);
        lows.setMatrixAt(idx, dummy.matrix);
        tops.setMatrixAt(idx, dummy.matrix);
        color.setHSL(0.35 + (idx % 5) * 0.012, 0.40, 0.24 + (idx % 4) * 0.025);
        lows.setColorAt(idx, color);
        tops.setColorAt(idx, color.clone().offsetHSL(0, 0.03, 0.05));
      });
      if (lows.instanceColor) lows.instanceColor.needsUpdate = true;
      if (tops.instanceColor) tops.instanceColor.needsUpdate = true;
      worldGroup.add(trunks, lows, tops);
    }

    // B: Broadleaf Birch & Autumn-Accent Oak Trees (pale bark + puffy low-poly icosahedron crown!)
    if (groupB.length) {
      const bTrunkGeo = new THREE.CylinderGeometry(0.20, 0.30, 3.6, 5);
      bTrunkGeo.translate(0, 1.8, 0);
      const crownGeo = new THREE.IcosahedronGeometry(2.35, 0);
      crownGeo.translate(0, 4.9, 0);

      const bTrunks = new THREE.InstancedMesh(bTrunkGeo, new THREE.MeshLambertMaterial({ color: 0xd6cfc2 }), groupB.length);
      const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupB.length);

      groupB.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.set(pl.scale, pl.scale * (0.9 + (idx % 3) * 0.14), pl.scale);
        dummy.updateMatrix();
        bTrunks.setMatrixAt(idx, dummy.matrix);
        crowns.setMatrixAt(idx, dummy.matrix);
        // Mix lush olive/lime greens with occasional warm golden-autumn birch!
        if (idx % 5 === 0) color.setHSL(0.11, 0.72, 0.48);
        else color.setHSL(0.26 + (idx % 4) * 0.022, 0.45, 0.34 + (idx % 3) * 0.04);
        crowns.setColorAt(idx, color);
      });
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      worldGroup.add(bTrunks, crowns);
    }

    // C: Forest Shrubs & Ferns
    if (groupC.length) {
      const bushGeo = new THREE.DodecahedronGeometry(1.15, 0);
      bushGeo.translate(0, 0.65, 0);
      const bushes = new THREE.InstancedMesh(bushGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupC.length);
      groupC.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.set(pl.scale * 1.15, pl.scale * 0.65, pl.scale);
        dummy.updateMatrix();
        bushes.setMatrixAt(idx, dummy.matrix);
        color.setHSL(0.28 + (idx % 3) * 0.02, 0.44, 0.28 + (idx % 3) * 0.04);
        bushes.setColorAt(idx, color);
      });
      if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
      worldGroup.add(bushes);
    }

    // D: Mossy Granite Boulders
    if (groupD.length) {
      const rockGeo = new THREE.DodecahedronGeometry(1.4, 0);
      rockGeo.translate(0, 0.7, 0);
      const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ color: 0x6b7280 }), groupD.length);
      groupD.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.set(pl.scale * 1.3, pl.scale * 0.75, pl.scale);
        dummy.updateMatrix();
        rocks.setMatrixAt(idx, dummy.matrix);
      });
      worldGroup.add(rocks);
    }
  } else if (theme.id === 'desert') {
    // A: Monumental Stepped Flat-Top Red Sandstone Mesas & Buttes (far back on the desert floor!)
    if (groupA.length) {
      const talusGeo = new THREE.CylinderGeometry(5.6, 9.2, 6.0, 8);
      talusGeo.translate(0, 2.5, 0);
      const cliffGeo = new THREE.CylinderGeometry(4.6, 5.5, 7.5, 8);
      cliffGeo.translate(0, 8.8, 0);

      const talus = new THREE.InstancedMesh(talusGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupA.length);
      const cliffs = new THREE.InstancedMesh(cliffGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupA.length);

      groupA.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y - 1.2, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        const wScale = pl.scale * (1.1 + (idx % 3) * 0.45);
        const hScale = pl.scale * (0.85 + (idx % 4) * 0.35);
        const dScale = pl.scale * (0.85 + ((idx + 1) % 3) * 0.4);
        dummy.scale.set(wScale, hScale, dScale);
        dummy.updateMatrix();
        talus.setMatrixAt(idx, dummy.matrix);
        cliffs.setMatrixAt(idx, dummy.matrix);

        // Warm Monument-Valley terracotta & ochre sandstone strata (no muddy double-multiply!)
        color.setHSL(0.055 + (idx % 4) * 0.008, 0.56, 0.44 + (idx % 3) * 0.04);
        talus.setColorAt(idx, color);
        cliffs.setColorAt(idx, color.clone().offsetHSL(-0.008, 0.06, -0.04));
      });
      if (talus.instanceColor) talus.instanceColor.needsUpdate = true;
      if (cliffs.instanceColor) cliffs.instanceColor.needsUpdate = true;
      worldGroup.add(talus, cliffs);
    }

    // B: Classic Dual-Arm Sonora Saguaro Cacti (tall rounded stem + staggered left & right arms!)
    if (groupB.length) {
      const stemGeo = new THREE.CapsuleGeometry(0.27, 3.6, 4, 7);
      stemGeo.translate(0, 2.0, 0);
      const armLGeo = new THREE.CapsuleGeometry(0.18, 0.55, 3, 6);
      armLGeo.rotateZ(Math.PI / 2);
      armLGeo.translate(-0.46, 2.15, 0);
      const armLUpGeo = new THREE.CapsuleGeometry(0.19, 1.15, 3, 6);
      armLUpGeo.translate(-0.78, 2.75, 0);
      const armRGeo = new THREE.CapsuleGeometry(0.17, 0.50, 3, 6);
      armRGeo.rotateZ(Math.PI / 2);
      armRGeo.translate(0.44, 1.65, 0);
      const armRUpGeo = new THREE.CapsuleGeometry(0.18, 0.95, 3, 6);
      armRUpGeo.translate(0.74, 2.18, 0);

      const cactusMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const stems = new THREE.InstancedMesh(stemGeo, cactusMat, groupB.length);
      const armsLH = new THREE.InstancedMesh(armLGeo, cactusMat, groupB.length);
      const armsLV = new THREE.InstancedMesh(armLUpGeo, cactusMat, groupB.length);
      const armsRH = new THREE.InstancedMesh(armRGeo, cactusMat, groupB.length);
      const armsRV = new THREE.InstancedMesh(armRUpGeo, cactusMat, groupB.length);

      groupB.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y - 0.1, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.setScalar(pl.scale * 0.92);
        dummy.updateMatrix();
        stems.setMatrixAt(idx, dummy.matrix);
        armsLH.setMatrixAt(idx, dummy.matrix);
        armsLV.setMatrixAt(idx, dummy.matrix);
        armsRH.setMatrixAt(idx, dummy.matrix);
        armsRV.setMatrixAt(idx, dummy.matrix);
        color.setHSL(0.30 + (idx % 3) * 0.018, 0.36, 0.32 + (idx % 3) * 0.03);
        stems.setColorAt(idx, color);
        armsLH.setColorAt(idx, color);
        armsLV.setColorAt(idx, color);
        armsRH.setColorAt(idx, color);
        armsRV.setColorAt(idx, color);
      });
      for (const m of [stems, armsLH, armsLV, armsRH, armsRV]) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      worldGroup.add(stems, armsLH, armsLV, armsRH, armsRV);
    }

    // C: Dry Desert Sagebrush & Baja Scrub Clusters
    if (groupC.length) {
      const scrubGeo = new THREE.DodecahedronGeometry(0.85, 0);
      scrubGeo.translate(0, 0.42, 0);
      const scrubs = new THREE.InstancedMesh(scrubGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupC.length);
      groupC.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.set(pl.scale * 1.15, pl.scale * 0.52, pl.scale * 0.95);
        dummy.updateMatrix();
        scrubs.setMatrixAt(idx, dummy.matrix);
        // Natural silvery-olive sagebrush & sun-baked golden grass scrub
        if (idx % 3 === 0) color.setHSL(0.12, 0.42, 0.44);
        else color.setHSL(0.24 + (idx % 3) * 0.02, 0.28, 0.38 + (idx % 2) * 0.05);
        scrubs.setColorAt(idx, color);
      });
      if (scrubs.instanceColor) scrubs.instanceColor.needsUpdate = true;
      worldGroup.add(scrubs);
    }

    // D: Sun-Baked Layered Red Sandstone Outcrops & Roadside Boulders
    if (groupD.length) {
      const bGeo = new THREE.DodecahedronGeometry(1.55, 0);
      bGeo.translate(0, 0.55, 0);
      const boulders = new THREE.InstancedMesh(bGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), groupD.length);
      groupD.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y - 0.15, pl.z);
        dummy.rotation.set((idx % 3 - 1) * 0.12, pl.rotY, 0);
        dummy.scale.set(pl.scale * 1.55, pl.scale * 0.58, pl.scale * 1.15);
        dummy.updateMatrix();
        boulders.setMatrixAt(idx, dummy.matrix);
        color.setHSL(0.05 + (idx % 4) * 0.01, 0.50, 0.42 + (idx % 3) * 0.05);
        boulders.setColorAt(idx, color);
      });
      if (boulders.instanceColor) boulders.instanceColor.needsUpdate = true;
      worldGroup.add(boulders);
    }
  } else {
    // SNOW / ALPINE BIOME
    // A: Two-Tone Frosted Alpine Spruces (dark green under-canopy + thick white snow crown!)
    if (groupA.length) {
      const trunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 2.8, 5);
      trunkGeo.translate(0, 1.4, 0);
      const greenCone = new THREE.ConeGeometry(2.4, 4.6, 6);
      greenCone.translate(0, 4.2, 0);
      const snowCone = new THREE.ConeGeometry(1.9, 4.2, 6);
      snowCone.translate(0, 6.8, 0);

      const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x4b382a }), groupA.length);
      const greens = new THREE.InstancedMesh(greenCone, new THREE.MeshLambertMaterial({ color: 0x2a4a3f }), groupA.length);
      const snows = new THREE.InstancedMesh(snowCone, new THREE.MeshLambertMaterial({ color: 0xe6f0f8 }), groupA.length);

      groupA.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.setScalar(pl.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);
        greens.setMatrixAt(idx, dummy.matrix);
        snows.setMatrixAt(idx, dummy.matrix);
      });
      worldGroup.add(trunks, greens, snows);
    }

    // B: Frosted Winter Birches
    if (groupB.length) {
      const bTrunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 5.2, 5);
      bTrunkGeo.translate(0, 2.6, 0);
      const bTopGeo = new THREE.IcosahedronGeometry(1.6, 0);
      bTopGeo.translate(0, 5.2, 0);
      const bTrunks = new THREE.InstancedMesh(bTrunkGeo, new THREE.MeshLambertMaterial({ color: 0xdbe3ea }), groupB.length);
      const bTops = new THREE.InstancedMesh(bTopGeo, new THREE.MeshLambertMaterial({ color: 0xc2d4e3 }), groupB.length);
      groupB.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.setScalar(pl.scale);
        dummy.updateMatrix();
        bTrunks.setMatrixAt(idx, dummy.matrix);
        bTops.setMatrixAt(idx, dummy.matrix);
      });
      worldGroup.add(bTrunks, bTops);
    }

    // C: Jagged Slate Alpine Rocks
    if (groupC.length) {
      const rockGeo = new THREE.DodecahedronGeometry(1.8, 0);
      rockGeo.translate(0, 0.85, 0);
      const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ color: 0x64748b }), groupC.length);
      groupC.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, pl.rotY, 0);
        dummy.scale.set(pl.scale * 1.2, pl.scale * 0.85, pl.scale);
        dummy.updateMatrix();
        rocks.setMatrixAt(idx, dummy.matrix);
      });
      worldGroup.add(rocks);
    }

    // D: Bright Orange Alpine Snow Guide Poles lining the verges!
    if (groupD.length) {
      const poleGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.2, 5);
      poleGeo.translate(0, 1.1, 0);
      const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshBasicMaterial({ color: 0xff5b2e }), groupD.length);
      groupD.forEach((pl, idx) => {
        dummy.position.set(pl.x, pl.y, pl.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        poles.setMatrixAt(idx, dummy.matrix);
      });
      worldGroup.add(poles);
    }
  }
}

function addSpecialRoadFeatures(worldGroup, stage) {
  const { points, featureSpans } = stage;
  if (!featureSpans || !featureSpans.length) return;

  const bridgeWallMat = new THREE.MeshLambertMaterial({ color: 0x9ca3af });
  const bridgeStripeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const waterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.58,
  });
  const apexRockMat = new THREE.MeshLambertMaterial({ color: 0x57534e });
  const apexRockGeo = new THREE.DodecahedronGeometry(0.95, 0);

  for (const sp of featureSpans) {
    const startIdx = Math.max(2, Math.floor(sp.startDist / stage.step));
    const endIdx = Math.min(points.length - 3, Math.ceil(sp.endDist / stage.step));
    const midIdx = Math.floor((startIdx + endIdx) / 2);

    if (sp.kind === 'bridge') {
      for (let i = startIdx + 2; i < endIdx - 2; i += 2) {
        const p = points[i];
        const hw = (p.halfWidth || 3.4) + 0.25;
        for (const side of [-1, 1]) {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.15, stage.step * 2.1), bridgeWallMat);
          wall.position.set(p.x + p.rx * side * hw, p.y + 0.62, p.z + p.rz * side * hw);
          wall.rotation.y = -p.heading;
          worldGroup.add(wall);
        }
      }
      const entry = points[startIdx + 2];
      const hwE = (entry.halfWidth || 3.4) + 0.25;
      for (const side of [-1, 1]) {
        const marker = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.5, 0.55), bridgeStripeMat);
        marker.position.set(entry.x + entry.rx * side * hwE, entry.y + 0.8, entry.z + entry.rz * side * hwE);
        marker.rotation.y = -entry.heading;
        worldGroup.add(marker);
      }
    } else if (sp.kind === 'splash') {
      const p = points[midIdx];
      const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(24, 15), waterMat);
      waterMesh.rotation.x = -Math.PI / 2;
      waterMesh.rotation.z = p.heading;
      waterMesh.position.set(p.x, p.y + 0.16, p.z);
      worldGroup.add(waterMesh);
    }

    if (sp.dontCut && sp.turnDir) {
      const inside = sp.turnDir;
      for (let offsetIdx = -2; offsetIdx <= 2; offsetIdx += 2) {
        const idx = Math.max(2, Math.min(points.length - 3, midIdx + offsetIdx));
        const p = points[idx];
        const hw = (p.halfWidth || 4.8) + 0.85;
        const rock = new THREE.Mesh(apexRockGeo, apexRockMat);
        rock.position.set(p.x + p.rx * inside * hw, p.y + 0.45, p.z + p.rz * inside * hw);
        rock.scale.set(1.1, 0.78, 1.0);
        worldGroup.add(rock);
      }
    }
  }
}

/**
 * Adds gleaming reflective rainwater puddles across the wet road shoulders & low roadside terrain hollows
 * whenever Rain & Mud weather is active (non-snow biomes).
 */
function addRainWaterPuddles(worldGroup, stage, rng, sampleTerrainHeight) {
  const { points, rainPuddles = [] } = stage;
  const puddleGeo = new THREE.CircleGeometry(1, 14);
  puddleGeo.rotateX(-Math.PI / 2);

  const puddleMat = new THREE.MeshStandardMaterial({
    color: stage.theme.id === 'desert' ? 0x5c7c8c : 0x396885,
    roughness: 0.06,
    metalness: 0.52,
    envMapIntensity: 1.5,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  // Collect both drivable road puddles AND scenic water pools pooled along the roadside terrain!
  const entries = [];
  for (const pd of rainPuddles) {
    entries.push({
      x: pd.x,
      y: pd.y + 0.03,
      z: pd.z,
      yaw: -pd.heading,
      sx: pd.radiusX,
      sz: pd.radiusZ,
    });
  }

  for (let i = 14; i < points.length - 14; i += 24) {
    const p = points[i];
    const side = rng() < 0.5 ? -1 : 1;
    const distOut = (p.halfWidth || 5.0) + randRange(rng, 4.5, 16.0);
    const wx = p.x + p.rx * side * distOut;
    const wz = p.z + p.rz * side * distOut;
    const wy = sampleTerrainHeight(wx, wz);
    entries.push({
      x: wx,
      y: wy + 0.14,
      z: wz,
      yaw: randRange(rng, 0, Math.PI * 2),
      sx: randRange(rng, 3.2, 7.5),
      sz: randRange(rng, 4.2, 9.5),
    });
  }

  if (entries.length === 0) return;

  const inst = new THREE.InstancedMesh(puddleGeo, puddleMat, entries.length);
  const dummy = new THREE.Object3D();
  entries.forEach((e, idx) => {
    dummy.position.set(e.x, e.y, e.z);
    dummy.rotation.set(0, e.yaw, 0);
    dummy.scale.set(e.sx, 1, e.sz);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
  });
  worldGroup.add(inst);
}

function addCornerChevrons(worldGroup, stage, nearestRoadInfo) {
  const { points, roadWidth } = stage;
  const signs = [];
  const minClear = roadWidth * 0.5 + 0.6;
  for (let i = 10; i < points.length - 12; i += 4) {
    const c = points[i].curvature;
    if (Math.abs(c) > 0.022) {
      const outside = c > 0 ? -1 : 1;
      const p = points[i];
      const offset = (p.halfWidth || roadWidth * 0.5) + 1.35;
      const sx = p.x + p.rx * outside * offset;
      const sz = p.z + p.rz * outside * offset;
      if (nearestRoadInfo(sx, sz).dist < minClear) continue;
      signs.push({ x: sx, y: p.y, z: sz, heading: p.heading, turnRight: c > 0 });
    }
  }
  if (!signs.length) return;

  const postGeo = new THREE.BoxGeometry(0.16, 1.8, 0.16);
  postGeo.translate(0, 0.9, 0);
  const postMat = new THREE.MeshLambertMaterial({ color: 0x333b45 });
  const posts = new THREE.InstancedMesh(postGeo, postMat, signs.length);

  // Separate left- and right-pointing chevron InstancedMeshes with positive scale (1,1,1):
  // negative X scale on an InstancedMesh flips triangle winding, causing FrontSide culling
  // to hide the front face and reveal the back face (whose UVs mirror the arrow back to right!).
  const rightSigns = signs.filter((s) => s.turnRight);
  const leftSigns = signs.filter((s) => !s.turnRight);

  const boardGeo = new THREE.BoxGeometry(1.5, 0.95, 0.12);
  boardGeo.translate(0, 1.75, 0);
  const backMat = new THREE.MeshLambertMaterial({ color: 0x475569 });

  const dummy = new THREE.Object3D();
  const applySignPose = (s) => {
    dummy.position.set(s.x, s.y, s.z);
    // Angle slightly inward toward the approaching driver's sightline
    dummy.rotation.set(0, -s.heading + (s.turnRight ? 0.22 : -0.22), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
  };

  signs.forEach((s, idx) => {
    applySignPose(s);
    posts.setMatrixAt(idx, dummy.matrix);
  });
  worldGroup.add(posts);

  if (rightSigns.length) {
    const rightFrontMat = new THREE.MeshLambertMaterial({ map: createChevronTexture(false) });
    const rightBoards = new THREE.InstancedMesh(
      boardGeo,
      [backMat, backMat, backMat, backMat, rightFrontMat, backMat],
      rightSigns.length
    );
    rightSigns.forEach((s, idx) => {
      applySignPose(s);
      rightBoards.setMatrixAt(idx, dummy.matrix);
    });
    worldGroup.add(rightBoards);
  }

  if (leftSigns.length) {
    const leftFrontMat = new THREE.MeshLambertMaterial({ map: createChevronTexture(true) });
    const leftBoards = new THREE.InstancedMesh(
      boardGeo,
      [backMat, backMat, backMat, backMat, leftFrontMat, backMat],
      leftSigns.length
    );
    leftSigns.forEach((s, idx) => {
      applySignPose(s);
      leftBoards.setMatrixAt(idx, dummy.matrix);
    });
    worldGroup.add(leftBoards);
  }
}

function buildGantry(p, roadWidth, label, accentHex) {
  const group = new THREE.Group();
  group.position.set(p.x, p.y, p.z);
  group.rotation.y = -p.heading;

  const span = roadWidth + 2.4;
  const pillarGeo = new THREE.BoxGeometry(0.7, 6.2, 0.7);
  const pillarMat = new THREE.MeshLambertMaterial({ color: 0x202936 });
  const leftP = new THREE.Mesh(pillarGeo, pillarMat);
  leftP.position.set(-span * 0.5, 3.1, 0);
  const rightP = new THREE.Mesh(pillarGeo, pillarMat);
  rightP.position.set(span * 0.5, 3.1, 0);

  const bannerTex = createBannerTexture(label, accentHex);
  const bannerGeo = new THREE.BoxGeometry(span + 0.8, 1.7, 0.6);
  const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 5.7, 0);

  group.add(leftP, rightP, banner);
  return group;
}

function buildPrecipitation(stage) {
  const isSnow = stage.theme.id === 'snow' && (stage.weather.rain || 0) > 0.25;
  const isRain = (stage.weather.rain || 0) > 0.25 && !isSnow;
  if (!isSnow && !isRain) return null;

  const count = isRain ? 550 : 420;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 44;
    positions[i * 3 + 1] = Math.random() * 22;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 44;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: isSnow ? 0xffffff : 0xb8d4f0,
    size: isSnow ? 0.28 : 0.16,
    transparent: true,
    opacity: isSnow ? 0.85 : 0.55,
  });
  const mesh = new THREE.Points(geo, mat);
  mesh.frustumCulled = false;

  const fallSpeed = isSnow ? 5.5 : 26;
  return {
    mesh,
    update(dt, camPos) {
      mesh.position.set(camPos.x, camPos.y - 4, camPos.z);
      const pos = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        pos[i * 3 + 1] -= fallSpeed * dt;
        if (isSnow) pos[i * 3] += Math.sin(performance.now() * 0.002 + i) * dt * 1.4;
        if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 22;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

/**
 * Neutral grayscale high-detail road texture multiplied cleanly by vertex colors so
 * Asphalt, Gravel, Mud, Sand, Snow, and Ice all look crisp and natural!
 */
function createNeutralRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#f6f6f6';
  ctx.fillRect(0, 0, 256, 256);

  // Soft darker gravel verge transition near outer edges
  const gradL = ctx.createLinearGradient(0, 0, 40, 0);
  gradL.addColorStop(0, '#dcdcdc');
  gradL.addColorStop(1, '#f6f6f6');
  ctx.fillStyle = gradL;
  ctx.fillRect(0, 0, 40, 256);

  const gradR = ctx.createLinearGradient(216, 0, 256, 0);
  gradR.addColorStop(0, '#f6f6f6');
  gradR.addColorStop(1, '#dcdcdc');
  ctx.fillStyle = gradR;
  ctx.fillRect(216, 0, 40, 256);

  // Subtle worn tire ruts
  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  ctx.fillRect(72, 0, 28, 256);
  ctx.fillRect(156, 0, 28, 256);

  // Fine surface grain for crisp speed perception
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, y, 2 + Math.random() * 2, 2 + Math.random() * 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createNeutralGroundTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f6f6';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 5 + Math.random() * 14, 5 + Math.random() * 14);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createChevronTexture(pointLeft = false) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 128, 64);
  if (pointLeft) {
    ctx.translate(128, 0);
    ctx.scale(-1, 1);
  }
  ctx.fillStyle = '#111827';
  for (let x = -16; x < 128; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 22, 0);
    ctx.lineTo(x + 42, 32);
    ctx.lineTo(x + 22, 64);
    ctx.lineTo(x, 64);
    ctx.lineTo(x + 20, 32);
    ctx.closePath();
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

function createBannerTexture(label, accentHex) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 512, 96);

  for (let r = 0; r < 4; r++) {
    for (let col = 0; col < 4; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#ffffff' : '#111827';
      ctx.fillRect(col * 24, r * 24, 24, 24);
      ctx.fillRect(512 - 96 + col * 24, r * 24, 24, 24);
    }
  }

  ctx.fillStyle = '#' + accentHex.toString(16).padStart(6, '0');
  ctx.fillRect(102, 10, 308, 76);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 50);

  return new THREE.CanvasTexture(c);
}
