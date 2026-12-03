import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Authentic CC0 low-poly WRC Rally Hatchback (Scitizia Rally Fleet — Rebojo 26 #65, 204 KB local GLB)
// Includes quad hood rally light pod, tall WRC wing, mudflaps, separate wheels (Roda_DE/DD/TE/TD),
// headlights (Farol), taillights (Lanterna), tinted glass (Vidro), interior & ground shadow (Sombra).
const RALLY_CAR_URL = './assets/models/rally_car.glb';
const RALLY_LIVERY_URL = './assets/models/rally_livery.png?v=1';
const RALLY_WHEEL_URL = './assets/models/rally_wheel.webp?v=1';

const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
let cachedCarPromise = null;
let cachedLiveryTex = null;
let cachedWheelTex = null;

function getLiveryTextures() {
  if (!cachedLiveryTex) {
    cachedLiveryTex = texLoader.load(RALLY_LIVERY_URL);
    cachedLiveryTex.flipY = false; // glTF UV convention
    cachedLiveryTex.colorSpace = THREE.SRGBColorSpace;
    cachedLiveryTex.anisotropy = 8;
  }
  if (!cachedWheelTex) {
    cachedWheelTex = texLoader.load(RALLY_WHEEL_URL);
    cachedWheelTex.flipY = false;
    cachedWheelTex.colorSpace = THREE.SRGBColorSpace;
    cachedWheelTex.anisotropy = 4;
  }
  return { liveryTex: cachedLiveryTex, wheelTex: cachedWheelTex };
}

function loadRallyCarAsset() {
  if (!cachedCarPromise) {
    cachedCarPromise = new Promise((resolve, reject) => {
      gltfLoader.load(
        RALLY_CAR_URL,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => reject(err)
      );
    });
  }
  return cachedCarPromise;
}

/**
 * Loads the local CC0 WRC Rally Car GLB with live front wheel steering, 4-wheel spin,
 * brake taillight glow, working headlight pods + spotlights, interior cockpit steering/wipers,
 * and dynamic surface-colored dust trails.
 */
export function createRallyCar(scene, dustColorHex = 0xb99d7c) {
  const root = new THREE.Group();
  const modelHolder = new THREE.Group();
  root.add(modelHolder);

  // Subtle cockpit steering wheel & 3D wipers (shown only in Cockpit / Passenger views so Chase/Lobby stay pure GLB)
  const interiorRig = new THREE.Group();
  const darkTrim = new THREE.MeshStandardMaterial({ color: 0x161c26, roughness: 0.75 });
  const redAccent = new THREE.MeshStandardMaterial({ color: 0xe63926, roughness: 0.45 });

  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(-0.36, 0.94, -0.20);
  steeringPivot.rotation.x = -0.24;
  const wRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 6, 16), darkTrim);
  const wTop = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.036), redAccent);
  wTop.position.set(0, 0.15, 0);
  const wSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.028, 0.02), darkTrim);
  steeringPivot.add(wRing, wTop, wSpoke);
  interiorRig.add(steeringPivot);

  const wiperL = createWiperPivot(-0.32, 0.96, -0.72);
  const wiperR = createWiperPivot(0.28, 0.96, -0.72);
  interiorRig.add(wiperL, wiperR);
  interiorRig.visible = false;
  root.add(interiorRig);

  // Headlight SpotLights (controlled by Co-Driver Deck or Solo L key)
  const spotL = new THREE.SpotLight(0xfff6d6, 0, 105, Math.PI * 0.29, 0.45, 1.0);
  spotL.position.set(-0.58, 0.72, -1.96);
  const targetL = new THREE.Object3D();
  targetL.position.set(-0.8, -0.8, -26);
  root.add(spotL, targetL);
  spotL.target = targetL;

  const spotR = new THREE.SpotLight(0xfff6d6, 0, 105, Math.PI * 0.29, 0.45, 1.0);
  spotR.position.set(0.58, 0.72, -1.96);
  const targetR = new THREE.Object3D();
  targetR.position.set(0.8, -0.8, -26);
  root.add(spotR, targetR);
  spotR.target = targetR;

  const frontSteerPivots = [];
  const wheelSpinMeshes = [];
  const brakeEmissiveMats = [];
  const headEmissiveMats = [];
  let disposed = false;

  loadRallyCarAsset()
    .then((loadedScene) => {
      if (disposed) return;

      const model = loadedScene.clone(true);

      // Scitizia fleet cars are built in meters, Y up, front = +Z; rotate PI to face -Z (forward)
      model.rotation.y = Math.PI;
      model.updateMatrixWorld(true);

      // Temporarily detach ground shadow plane before measuring Box3 (setFromObject still includes invisible meshes!)
      const shadowObj = model.getObjectByName('Sombra');
      const shadowParent = shadowObj?.parent || null;
      if (shadowObj && shadowParent) shadowParent.remove(shadowObj);

      const rawBox = new THREE.Box3().setFromObject(model);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);

      // Full, muscular WRC rally car proportions (~4.55m long x 2.14m wide) that feel planted on 10m rally stages
      const targetLength = 4.55;
      const scale = rawSize.z > 0.01 ? targetLength / rawSize.z : 1.15;
      model.scale.setScalar(scale);
      model.updateMatrixWorld(true);

      const scaledBox = new THREE.Box3().setFromObject(model);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);
      model.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);

      if (shadowObj && shadowParent) shadowParent.add(shadowObj);

      // Apply crisp 1024x1024 WRC Racing Livery + authentic glossy automotive clearcoat paint
      // (replaces washed-out matte-shiny plastic with deep saturated WRC colors & crisp specular highlights!)
      const { liveryTex, wheelTex } = getLiveryTextures();
      model.traverse((child) => {
        if (!child.isMesh || !child.material) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        const cloned = mats.map((m) => {
          const mName = (m.name || '').toLowerCase();

          if (mName === 'carroceria') {
            return new THREE.MeshPhysicalMaterial({
              name: m.name,
              map: liveryTex,
              color: 0xffffff,
              roughness: 0.28,
              metalness: 0.04,
              clearcoat: 0.88,
              clearcoatRoughness: 0.11,
              envMapIntensity: 0.45,
              side: THREE.FrontSide,
            });
          }
          if (mName === 'pintura') {
            return new THREE.MeshPhysicalMaterial({
              name: m.name,
              color: 0x0e3aa8,
              roughness: 0.26,
              metalness: 0.05,
              clearcoat: 0.85,
              clearcoatRoughness: 0.12,
              envMapIntensity: 0.45,
              side: THREE.FrontSide,
            });
          }
          if (mName === 'secundaria') {
            // WRC Racing Red rear wing blade & rally mudflaps!
            return new THREE.MeshPhysicalMaterial({
              name: m.name,
              color: 0xe02230,
              roughness: 0.30,
              metalness: 0.04,
              clearcoat: 0.72,
              clearcoatRoughness: 0.16,
              envMapIntensity: 0.40,
              side: THREE.FrontSide,
            });
          }
          if (mName === 'roda') {
            return new THREE.MeshStandardMaterial({
              name: m.name,
              map: wheelTex,
              color: 0xffffff,
              roughness: 0.78,
              metalness: 0.08,
              envMapIntensity: 0.35,
            });
          }

          const nm = m.clone();
          if (nm.map) {
            nm.map.anisotropy = 4;
          }

          if (mName === 'vidro') {
            // Smoked rally glass from outside, 100% clear looking out from cockpit/passenger camera
            nm.side = THREE.FrontSide;
            nm.transparent = true;
            nm.opacity = 0.44;
            nm.roughness = 0.10;
            nm.metalness = 0.1;
            nm.envMapIntensity = 0.8;
            nm.depthWrite = false;
          } else if (mName === 'sombra') {
            nm.depthWrite = false;
            nm.polygonOffset = true;
            nm.polygonOffsetFactor = -3;
          } else if (mName === 'lanterna') {
            nm.map = liveryTex;
            nm.emissive = new THREE.Color(0x550808);
            nm.emissiveIntensity = 1.0;
            brakeEmissiveMats.push(nm);
          } else if (mName === 'farol' || mName === 'luz') {
            if (mName === 'farol') nm.map = liveryTex;
            nm.emissive = new THREE.Color(0xfff6d2);
            nm.emissiveIntensity = 0.35;
            headEmissiveMats.push(nm);
          } else if (mName === 'preto' || mName === 'caixa') {
            nm.roughness = 0.72;
            nm.metalness = 0.05;
            nm.envMapIntensity = 0.3;
          }
          return nm;
        });
        child.material = Array.isArray(child.material) ? cloned : cloned[0];
      });

      // Bind exact wheel nodes: Roda_DE (front-left), Roda_DD (front-right), Roda_TE (rear-left), Roda_TD (rear-right)
      for (const name of ['Roda_DE', 'Roda_DD', 'Roda_TE', 'Roda_TD']) {
        const wheel = model.getObjectByName(name);
        if (!wheel || !wheel.parent) continue;

        const isFront = name === 'Roda_DE' || name === 'Roda_DD';
        if (isFront) {
          const parent = wheel.parent;
          const steerPivot = new THREE.Group();
          steerPivot.position.copy(wheel.position);
          parent.add(steerPivot);
          wheel.position.set(0, 0, 0);
          steerPivot.add(wheel);
          frontSteerPivots.push(steerPivot);
        }
        wheelSpinMeshes.push(wheel);
      }

      modelHolder.add(model);
    })
    .catch((err) => {
      console.warn('Could not load rally_car.glb:', err);
    });

  scene.add(root);

  // Dynamic surface tire dust / snow / mud spray pool
  const dustCount = 48;
  const dustPuffs = [];
  const dustGeo = new THREE.DodecahedronGeometry(0.32, 0);
  const dustMat = new THREE.MeshBasicMaterial({ color: dustColorHex, transparent: true, opacity: 0.44 });
  const dustInst = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
  dustInst.frustumCulled = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < dustCount; i++) {
    dustPuffs.push({ active: false, life: 0, maxLife: 0.6, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0 });
    dummy.position.set(0, -50, 0);
    dummy.scale.setScalar(0.01);
    dummy.updateMatrix();
    dustInst.setMatrixAt(i, dummy.matrix);
  }
  scene.add(dustInst);
  let dustCursor = 0;
  let dustTimer = 0;
  let wiperPhase = 0;

  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();

  return {
    root,
    updateVisuals(dt, state) {
      root.position.set(state.x, state.y, state.z);
      if (state.qw !== undefined) {
        root.quaternion.set(state.qx, state.qy, state.qz, state.qw);
      } else {
        root.rotation.set(state.pitch || 0, -state.heading, state.roll || 0, 'YXZ');
      }

      // Steer front wheels & spin all 4 wheels (+X in +Z-forward model local space = forward roll)
      const steerRad = state.steer * 0.46;
      for (const fp of frontSteerPivots) fp.rotation.y = -steerRad;
      for (const w of wheelSpinMeshes) w.rotation.x += (state.speed / 0.32) * dt;
      steeringPivot.rotation.z = -state.steer * 1.45;

      // Live brake taillight glow
      for (const bm of brakeEmissiveMats) {
        bm.emissive.setHex(state.braking ? 0xff1e1e : 0x3b0606);
        bm.emissiveIntensity = state.braking ? 2.4 : 0.6;
      }

      // Live headlight pods + spotlights
      if (state.lightsMode === 0) {
        spotL.intensity = 0;
        spotR.intensity = 0;
        for (const hm of headEmissiveMats) hm.emissiveIntensity = 0.25;
      } else if (state.lightsMode === 1) {
        spotL.intensity = 42;
        spotR.intensity = 42;
        spotL.distance = 75;
        spotR.distance = 75;
        targetL.position.set(-0.7, -1.2, -20);
        targetR.position.set(0.7, -1.2, -20);
        for (const hm of headEmissiveMats) hm.emissiveIntensity = 1.4;
      } else {
        spotL.intensity = 95;
        spotR.intensity = 95;
        spotL.distance = 140;
        spotR.distance = 140;
        targetL.position.set(-0.5, 0.1, -35);
        targetR.position.set(0.5, 0.1, -35);
        for (const hm of headEmissiveMats) hm.emissiveIntensity = 2.6;
      }

      // Animated wipers
      if (state.wipersOn) {
        wiperPhase += dt * 4.8;
      } else if (wiperPhase % (Math.PI * 2) > 0.08) {
        wiperPhase += dt * 4.8;
        if (Math.sin(wiperPhase) < 0.05) wiperPhase = 0;
      } else {
        wiperPhase = 0;
      }
      const sweep = Math.sin(wiperPhase) * 0.5 + 0.5;
      const angle = -0.05 + sweep * 1.38;
      wiperL.rotation.z = -angle;
      wiperR.rotation.z = -angle;

      // Dynamic surface tire dust (clean on tarmac, dusty on gravel/dirt/sand/snow!)
      if (state.surfaceDustColor) {
        dustMat.color.setHex(state.surfaceDustColor);
      }
      const absSpeed = Math.abs(state.speed);
      const isAsphaltClean = state.surfaceId === 'asphalt' && !state.offRoad && !state.drifting;
      if (absSpeed > 6 && !state.airborne && !isAsphaltClean) {
        dustTimer += dt * (absSpeed * 0.85 + Math.abs(state.slipAngle) * 50);
        while (dustTimer > 1) {
          dustTimer -= 1;
          const side = dustCursor % 2 === 0 ? -0.82 : 0.82;
          const fx = Math.sin(state.heading);
          const fz = -Math.cos(state.heading);
          const rx = Math.cos(state.heading);
          const rz = Math.sin(state.heading);
          const puff = dustPuffs[dustCursor];
          puff.active = true;
          puff.life = 0;
          puff.maxLife = 0.45 + Math.random() * 0.35;
          puff.x = state.x - fx * 1.85 + rx * side;
          puff.y = state.y + 0.24;
          puff.z = state.z - fz * 1.85 + rz * side;
          puff.vx = (Math.random() - 0.5) * 1.6;
          puff.vy = 1.4 + Math.random() * 1.2;
          puff.vz = (Math.random() - 0.5) * 1.6;
          dustCursor = (dustCursor + 1) % dustCount;
        }
      }

      for (let i = 0; i < dustCount; i++) {
        const p = dustPuffs[i];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          dummy.position.set(0, -50, 0);
          dummy.scale.setScalar(0.01);
        } else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          const t = p.life / p.maxLife;
          const s = (0.5 + t * 2.5) * (1 - t * 0.55);
          dummy.position.set(p.x, p.y, p.z);
          dummy.scale.setScalar(Math.max(0.01, s));
        }
        dummy.updateMatrix();
        dustInst.setMatrixAt(i, dummy.matrix);
      }
      dustInst.instanceMatrix.needsUpdate = true;

      return sweep;
    },

    positionCamera(camera, mode, state, smoothCam) {
      const isInterior = mode === 'cockpit' || mode === 'passenger';
      interiorRig.visible = isInterior;

      if (state.qw !== undefined) {
        tmpQuat.set(state.qx, state.qy, state.qz, state.qw);
      } else {
        tmpQuat.setFromEuler(new THREE.Euler(state.pitch || 0, -state.heading, state.roll || 0, 'YXZ'));
      }
      tmpPos.set(state.x, state.y, state.z);
      tmpFwd.set(0, 0, -1).applyQuaternion(tmpQuat);
      tmpRight.set(1, 0, 0).applyQuaternion(tmpQuat);
      tmpUp.set(0, 1, 0).applyQuaternion(tmpQuat);

      if (isInterior) {
        const seatX = mode === 'cockpit' ? -0.38 : 0.38;
        camera.position
          .copy(tmpPos)
          .addScaledVector(tmpRight, seatX)
          .addScaledVector(tmpUp, 1.38)
          .addScaledVector(tmpFwd, 0.28);

        const lookTarget = camera.position
          .clone()
          .addScaledVector(tmpFwd, 24)
          .add(new THREE.Vector3(0, -0.86, 0));
        camera.lookAt(lookTarget);
      } else if (mode === 'hood') {
        camera.position
          .copy(tmpPos)
          .addScaledVector(tmpUp, 1.62)
          .addScaledVector(tmpFwd, 0.56);

        const lookTarget = camera.position
          .clone()
          .addScaledVector(tmpFwd, 26)
          .add(new THREE.Vector3(0, -1.15, 0));
        camera.lookAt(lookTarget);
      } else {
        const travelHeading = state.heading + state.slipAngle * 0.45;
        const fx = Math.sin(travelHeading);
        const fz = -Math.cos(travelHeading);
        const distBack = 4.85 + Math.min(1.05, Math.abs(state.speed) * 0.028);
        const desiredX = state.x - fx * distBack;
        const desiredY = state.y + 2.22 - state.slope * 0.9;
        const desiredZ = state.z - fz * distBack;

        if (!smoothCam.init) {
          smoothCam.x = desiredX;
          smoothCam.y = desiredY;
          smoothCam.z = desiredZ;
          smoothCam.init = true;
        } else {
          smoothCam.x += (desiredX - smoothCam.x) * 0.15;
          smoothCam.y += (desiredY - smoothCam.y) * 0.15;
          smoothCam.z += (desiredZ - smoothCam.z) * 0.15;
        }
        camera.position.set(smoothCam.x, smoothCam.y, smoothCam.z);
        camera.lookAt(state.x + fx * 12, state.y + 1.05 + state.slope * 7, state.z + fz * 12);
      }
    },

    dispose() {
      disposed = true;
      scene.remove(root);
      scene.remove(dustInst);
      dustGeo.dispose();
      dustMat.dispose();
    },
  };
}

function createWiperPivot(x, y, z) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  pivot.rotation.x = -0.45;
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, 0.48, 0.02),
    new THREE.MeshLambertMaterial({ color: 0x0f172a })
  );
  blade.position.set(0, 0.24, 0.02);
  pivot.add(blade);
  return pivot;
}
