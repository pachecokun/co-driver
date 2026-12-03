import { createRng, randRange } from './rng.js';
import { generatePaceNotes } from './pacenotes.js';

export const SURFACES = {
  asphalt: { id: 'asphalt', nameEn: 'Tarmac', nameEs: 'Asfalto', grip: 1.18, drag: 0.85, color: 0x3b4048, dustColor: 0x9ca3af, mudRate: 0.02 },
  gravel:  { id: 'gravel',  nameEn: 'Gravel', nameEs: 'Terracería', grip: 1.00, drag: 1.0,  color: 0x997c5e, dustColor: 0xbba080, mudRate: 0.14 },
  mud:     { id: 'mud',     nameEn: 'Mud',    nameEs: 'Lodo',       grip: 0.82, drag: 1.38, color: 0x5c422c, dustColor: 0x6b4f35, mudRate: 0.95 },
  dirt:    { id: 'dirt',    nameEn: 'Dirt',   nameEs: 'Tierra',     grip: 0.96, drag: 1.05, color: 0xb67948, dustColor: 0xcf9160, mudRate: 0.18 },
  sand:    { id: 'sand',    nameEn: 'Sand',   nameEs: 'Arena',      grip: 0.84, drag: 1.28, color: 0xd69e66, dustColor: 0xe3b17a, mudRate: 0.12 },
  snow:    { id: 'snow',    nameEn: 'Snow',   nameEs: 'Nieve',      grip: 0.78, drag: 1.15, color: 0xcbd8e6, dustColor: 0xf1f5f9, mudRate: 0.16 },
  ice:     { id: 'ice',     nameEn: 'Ice',    nameEs: 'Hielo',      grip: 0.66, drag: 0.92, color: 0x9bc4e2, dustColor: 0xe0f2fe, mudRate: 0.05 },
};

export const THEMES = {
  forest: {
    id: 'forest',
    name: 'Pine Ridge',
    surface: 'gravel',
    surfacePlan: ['asphalt', 'gravel', 'mud', 'gravel'],
    grip: 1.0,
    driftSlip: 0.92,
    roadWidth: 9.6,
    skyTop: 0x1e5aa8,
    skyMid: 0x6ea8df,
    skyHorizon: 0xeadac3,
    fogColor: 0xcfd9e2,
    groundColor: '#3f6132',
    groundAccent: '#2e4a24',
    roadColor: '#8d7357',
    roadEdge: '#6e563d',
    dustColor: 0xb99d7c,
    propType: 'pine',
    straightRange: [95, 210],
    maxHairpins: 2,
    maxSpecials: 3,
  },
  desert: {
    id: 'desert',
    name: 'Red Mesa',
    surface: 'sand',
    surfacePlan: ['asphalt', 'dirt', 'sand', 'dirt'],
    grip: 0.88,
    driftSlip: 0.95,
    roadWidth: 10.0,
    skyTop: 0x1a539c,
    skyMid: 0x6da2d4,
    skyHorizon: 0xf6c999,
    fogColor: 0xe8bc8e,
    groundColor: '#b96d40',
    groundAccent: '#96512c',
    roadColor: '#c98e59',
    roadEdge: '#9f6838',
    dustColor: 0xdba06b,
    propType: 'mesa',
    straightRange: [120, 260],
    maxHairpins: 2,
    maxSpecials: 3,
  },
  snow: {
    id: 'snow',
    name: 'Glacier Pass',
    surface: 'snow',
    surfacePlan: ['asphalt', 'snow', 'ice', 'snow'],
    grip: 0.72,
    driftSlip: 0.98,
    roadWidth: 9.8,
    skyTop: 0x264d7d,
    skyMid: 0x7ba4cc,
    skyHorizon: 0xe8eef6,
    fogColor: 0xdde8f2,
    groundColor: '#dce6ef',
    groundAccent: '#b8cadb',
    roadColor: '#c7d5e2',
    roadEdge: '#9cb2c7',
    dustColor: 0xffffff,
    propType: 'snowpine',
    straightRange: [80, 185],
    maxHairpins: 3,
    maxSpecials: 3,
  },
};

export const TIMES_OF_DAY = {
  day: {
    id: 'day',
    name: 'Day',
    isNight: false,
    isSunset: false,
    sunMul: 1.0,
    ambientMul: 1.0,
    gripMul: 1.0,
  },
  sunset: {
    id: 'sunset',
    name: 'Sunset',
    isNight: false,
    isSunset: true,
    sunMul: 0.85,
    ambientMul: 0.78,
    gripMul: 0.98,
  },
  night: {
    id: 'night',
    name: 'Night',
    isNight: true,
    isSunset: false,
    sunMul: 0.14,
    ambientMul: 0.24,
    gripMul: 0.95,
  },
};

export const WEATHERS = {
  clear: { id: 'clear', name: 'Clear', fogNear: 90, fogFar: 340, sunIntensity: 1.35, ambientIntensity: 0.72, rain: 0, mudRate: 0, gripMul: 1.0 },
  fog: { id: 'fog', name: 'Heavy Fog', fogNear: 14, fogFar: 74, sunIntensity: 0.65, ambientIntensity: 0.75, rain: 0, mudRate: 0, gripMul: 0.94 },
  rain: { id: 'rain', name: 'Rain & Mud', fogNear: 28, fogFar: 135, sunIntensity: 0.55, ambientIntensity: 0.55, rain: 1.0, mudRate: 0.85, gripMul: 0.78 },
};

const THEME_KEYS = ['forest', 'desert', 'snow'];
const WEATHER_KEYS = ['clear', 'fog', 'rain'];
const TIME_KEYS = ['day', 'sunset', 'night'];

/**
 * Resolves any 'random' selection (landscape, weather, time of day) deterministically from the seed
 * so Driver & Navigator always sync to the exact same resolved stage configuration.
 */
export function resolveStageConfig({ seed = 'PINE-101', theme = 'forest', weather = 'clear', timeOfDay = 'day', groupB = false } = {}) {
  const rng = createRng(`${seed}::config`);
  // Backward compatibility if legacy 'night' weather is passed
  if (weather === 'night') {
    weather = 'clear';
    timeOfDay = 'night';
  }
  const resolvedTheme = theme === 'random' ? THEME_KEYS[Math.floor(rng() * THEME_KEYS.length)] : (THEMES[theme] ? theme : 'forest');
  const resolvedWeather = weather === 'random' ? WEATHER_KEYS[Math.floor(rng() * WEATHER_KEYS.length)] : (WEATHERS[weather] ? weather : 'clear');
  const resolvedTime = timeOfDay === 'random' ? TIME_KEYS[Math.floor(rng() * TIME_KEYS.length)] : (TIMES_OF_DAY[timeOfDay] ? timeOfDay : 'day');
  return {
    seed: String(seed || 'PINE-101').toUpperCase(),
    theme: resolvedTheme,
    weather: resolvedWeather,
    timeOfDay: resolvedTime,
    groupB: !!groupB,
  };
}

const MAX_HEADING = 1.49; // ~85.4 deg -> allows true 168° U-turn switchback hairpins with strictly monotonic -Z!

/**
 * Generates a realistic ~2.7 km WRC rally stage with authentic breathing room:
 *  - Real 100–250m straights and fast 6/5 sweepers so the car stretches its legs
 *  - Flowing 4/3 technical sections with natural cadence (14–20 notes total, not overcrowded!)
 *  - 1–3 signature hairpins and 2–3 signature road features (Bridge, Jump, Splash, Dip, Narrows)
 */
export function generateStage(rawCfg = {}) {
  const resolved = resolveStageConfig(rawCfg);
  const { seed, theme, weather, timeOfDay, groupB } = resolved;
  const themeCfg = THEMES[theme] || THEMES.forest;
  const baseWeather = WEATHERS[weather] || WEATHERS.clear;
  const timeCfg = TIMES_OF_DAY[timeOfDay] || TIMES_OF_DAY.day;

  // Combine independent Weather & Time-of-Day cleanly!
  const weatherCfg = {
    ...baseWeather,
    isNight: timeCfg.isNight,
    isSunset: timeCfg.isSunset,
    gripMul: +(baseWeather.gripMul * timeCfg.gripMul).toFixed(3),
    fogNear: timeCfg.isNight ? Math.min(baseWeather.fogNear, 22) : baseWeather.fogNear,
    fogFar: timeCfg.isNight ? Math.min(baseWeather.fogFar, 108) : baseWeather.fogFar,
  };
  const rng = createRng(`${seed}::${theme}::v4`);

  const step = 1.6;
  const targetLength = 2700; // ~2.7 km realistic fast stage (~95–120s at rally speed)
  const baseHalfW = themeCfg.roadWidth * 0.5;
  const [minStr, maxStr] = themeCfg.straightRange;

  const segments = [];
  // Clean opening launch straight (120m) so driver gets up to speed & co-driver reads smoothly
  segments.push({ len: 120, rate: 0, hillKind: 'flat', hillAmp: 0, sharp: false, feature: null, camber: 0, widthMul: 1 });

  let builtDist = 120;
  let simHeading = 0;
  let lastDir = rng() < 0.5 ? -1 : 1;
  let hairpinsBuilt = 0;
  let specialsBuilt = 0;
  let lastWasStraight = true;

  // Shuffle a small curated pool of signature hazards so each stage feels distinct, never repetitive
  const specialPool = theme === 'desert'
    ? ['jump', 'bridge', 'dip', 'narrows']
    : ['jump', 'bridge', 'splash', 'dip', 'narrows'];

  function addBreathingStraight(minL = minStr, maxL = maxStr, allowCrest = true) {
    const len = randRange(rng, minL, maxL);
    const hasCrest = allowCrest && len > 110 && rng() < 0.28;
    segments.push({
      len,
      rate: 0,
      hillKind: hasCrest ? 'crest' : 'flat',
      hillAmp: hasCrest ? randRange(rng, 3.2, 4.8) : 0,
      sharp: false,
      feature: hasCrest ? 'crest' : null,
      camber: 0,
      widthMul: 1,
    });
    builtDist += len;
    lastWasStraight = true;
  }

  while (builtDist < targetLength - 180) {
    const progressFrac = builtDist / targetLength;
    const roll = rng();
    let dir = -lastDir;
    if (rng() < 0.25) dir = lastDir;
    if (simHeading > 0.78) dir = -1;
    if (simHeading < -0.78) dir = 1;

    // 1. Insert realistic breathing straight between corner sequences (~55% of transitions)
    if (!lastWasStraight && rng() < 0.62) {
      addBreathingStraight(minStr * 0.75, maxStr, true);
      continue;
    }

    // 2. TRUE 160–168° SWITCHBACK HAIRPIN (tight 8.0–8.8m radius — real heavy braking + handbrake pivot!)
    const wantHairpin =
      hairpinsBuilt < themeCfg.maxHairpins &&
      progressFrac > 0.20 + hairpinsBuilt * 0.28 &&
      roll < 0.48;

    if (wantHairpin) {
      // First sweep out wide to ±82° so the hairpin genuinely doubles back ~165°!
      const entrySign = simHeading >= 0 ? 1 : -1;
      const entryTarget = entrySign * 1.42; // ~81.5°
      const setupDelta = clampDeltaHeading(simHeading, entryTarget - simHeading);
      if (Math.abs(setupDelta) > 0.22) {
        const setupR = randRange(rng, 38, 52);
        const setupLen = Math.max(26, Math.abs(setupDelta) * setupR);
        segments.push({ len: setupLen, rate: setupDelta / setupLen, hillKind: 'flat', hillAmp: 0, sharp: false, feature: null, camber: 0, widthMul: 1 });
        simHeading += setupDelta;
        builtDist += setupLen;
        // Short 65–110m braking chute into the hairpin!
        const chute = randRange(rng, 68, 125);
        segments.push({ len: chute, rate: 0, hillKind: 'flat', hillAmp: 0, sharp: false, feature: null, camber: 0, widthMul: 1 });
        builtDist += chute;
      }

      const swingDir = -entrySign;
      const targetH = swingDir * randRange(rng, 1.40, 1.46); // ~80–84° opposite!
      const deltaH = clampDeltaHeading(simHeading, targetH - simHeading); // ~2.82 rad = ~162–166°!!
      const radius = randRange(rng, 8.0, 8.8); // TRUE tight rally hairpin radius (inner edge ~3.2m, zero overlap!)
      const len = Math.max(20, Math.abs(deltaH) * radius);
      segments.push({
        len,
        rate: deltaH / len,
        hillKind: 'flat',
        hillAmp: 0,
        sharp: true,
        isHairpinSeg: true,
        feature: 'hairpin',
        camber: 0,
        widthMul: 0.98,
        dontCut: true,
        turnDir: swingDir,
      });
      simHeading += deltaH;
      builtDist += len;
      lastDir = swingDir;
      hairpinsBuilt++;
      lastWasStraight = false;
      // Generous exit chute running almost parallel back the other way!
      addBreathingStraight(minStr * 0.9, maxStr * 0.95, false);
      continue;
    }

    // 3. Signature Road Feature (Bridge, Jump, Water Splash, Dip, or Narrows — 2–3 per stage!)
    const wantSpecial =
      specialsBuilt < themeCfg.maxSpecials &&
      progressFrac > 0.16 + specialsBuilt * 0.26 &&
      lastWasStraight &&
      roll > 0.58;

    if (wantSpecial) {
      const kind = specialPool[Math.floor(rng() * specialPool.length)];
      if (kind === 'jump') {
        const len = randRange(rng, 48, 60);
        segments.push({ len, rate: 0, hillKind: 'jump', hillAmp: randRange(rng, 3.0, 4.0), sharp: false, feature: 'jump', camber: 0, widthMul: 1 });
        builtDist += len;
      } else if (kind === 'bridge') {
        const len = randRange(rng, 46, 62);
        segments.push({ len, rate: 0, hillKind: 'flat', hillAmp: 0, sharp: false, feature: 'bridge', camber: 0, widthMul: 0.68 });
        builtDist += len;
      } else if (kind === 'splash') {
        const len = randRange(rng, 42, 54);
        segments.push({ len, rate: 0, hillKind: 'dip', hillAmp: -1.45, sharp: false, feature: 'splash', camber: 0, widthMul: 1.06 });
        builtDist += len;
      } else if (kind === 'dip') {
        const len = randRange(rng, 46, 60);
        segments.push({ len, rate: 0, hillKind: 'dip', hillAmp: randRange(rng, -2.6, -1.8), sharp: false, feature: 'dip', camber: 0, widthMul: 1 });
        builtDist += len;
      } else {
        const len = randRange(rng, 52, 70);
        segments.push({ len, rate: 0, hillKind: 'crest', hillAmp: 2.2, sharp: false, feature: 'narrows', camber: 0, widthMul: 0.72 });
        builtDist += len;
      }
      specialsBuilt++;
      lastWasStraight = false;
      addBreathingStraight(80, 150, false);
      continue;
    }

    // 4. Core WRC Corner Distribution: mostly fast/flowing 6, 5, 4, 3 with occasional sharp 2 / Sq!
    if (roll < 0.34) {
      // Fast 6 / 5 sweeper (flat-out rhythm!)
      const angle = randRange(rng, 0.36, 0.72) * dir;
      const clampedAngle = clampDeltaHeading(simHeading, angle);
      const radius = randRange(rng, 68, 125);
      const len = Math.max(46, Math.abs(clampedAngle) * radius);
      segments.push({
        len,
        rate: clampedAngle / len,
        hillKind: rng() < 0.22 ? 'crest' : 'flat',
        hillAmp: 2.4,
        sharp: false,
        feature: null,
        camber: 0,
        widthMul: 1,
        cuttable: rng() < 0.35,
        turnDir: dir,
      });
      simHeading += clampedAngle;
      builtDist += len;
      lastDir = dir;
      lastWasStraight = false;
    } else if (roll < 0.70) {
      // Flowing 4 / 3 corner (R = 25–48m -> genuine 3rd-gear braking corners & fast 4th-gear sweepers!)
      const angle = randRange(rng, 0.72, 1.24) * dir;
      const clampedAngle = clampDeltaHeading(simHeading, angle);
      const radius = randRange(rng, 25, 48);
      const len = Math.max(32, Math.abs(clampedAngle) * radius);
      const camberRoll = rng();
      const camber = camberRoll < 0.20 ? -dir * 0.10 : camberRoll < 0.42 ? dir * 0.08 : 0;
      segments.push({
        len,
        rate: clampedAngle / len,
        hillKind: rng() < 0.2 ? 'crest' : 'flat',
        hillAmp: 2.6,
        sharp: false,
        feature: null,
        camber,
        widthMul: 1,
        dontCut: rng() < 0.22,
        cuttable: rng() < 0.35,
        turnDir: dir,
      });
      simHeading += clampedAngle;
      builtDist += len;
      lastDir = dir;
      lastWasStraight = false;
    } else if (roll < 0.83) {
      // Technical 2 or deceptive tightening bend (4 tightens 2 — genuine 2nd-gear heavy braking!)
      const angle = randRange(rng, 1.05, 1.48) * dir;
      const clampedAngle = clampDeltaHeading(simHeading, angle);
      const radius = randRange(rng, 16.5, 22.0);
      const len = Math.max(26, Math.abs(clampedAngle) * radius);
      const isTighten = rng() < 0.45;
      segments.push({
        len,
        rate: clampedAngle / len,
        hillKind: 'flat',
        hillAmp: 0,
        sharp: true,
        feature: isTighten ? 'tightens' : null,
        camber: rng() < 0.25 ? -dir * 0.10 : 0,
        widthMul: 1,
        dontCut: rng() < 0.45,
        turnDir: dir,
      });
      simHeading += clampedAngle;
      builtDist += len;
      lastDir = dir;
      lastWasStraight = false;
    } else if (roll < 0.93) {
      // True Grade 1 Acute Corner (1st-gear 105–130° bend, R = 11.5–14.2m — tighter than 2, less than 165° Hairpin!)
      const angle = randRange(rng, 1.85, 2.25) * dir;
      const clampedAngle = clampDeltaHeading(simHeading, angle);
      if (Math.abs(clampedAngle) >= 1.55) {
        const radius = randRange(rng, 11.8, 14.0);
        const len = Math.max(22, Math.abs(clampedAngle) * radius);
        segments.push({
          len,
          rate: clampedAngle / len,
          hillKind: 'flat',
          hillAmp: 0,
          sharp: true,
          feature: 'grade1',
          camber: 0,
          widthMul: 0.96,
          dontCut: rng() < 0.7,
          turnDir: dir,
        });
        simHeading += clampedAngle;
        builtDist += len;
        lastDir = dir;
        lastWasStraight = false;
        addBreathingStraight(75, 145, false);
      } else {
        addBreathingStraight(minStr, maxStr, true);
      }
    } else {
      // Crisp Square 90° corner (SQ L / SQ R)
      const angle = randRange(rng, 1.38, 1.62) * dir;
      const clampedAngle = clampDeltaHeading(simHeading, angle);
      if (Math.abs(clampedAngle) >= 1.25) {
        const radius = randRange(rng, 15.5, 18.5);
        const len = Math.max(24, Math.abs(clampedAngle) * radius);
        segments.push({
          len,
          rate: clampedAngle / len,
          hillKind: 'flat',
          hillAmp: 0,
          sharp: true,
          feature: 'square',
          camber: 0,
          widthMul: 0.96,
          dontCut: rng() < 0.6,
          turnDir: dir,
        });
        simHeading += clampedAngle;
        builtDist += len;
        lastDir = dir;
        lastWasStraight = false;
        addBreathingStraight(85, 160, false);
      } else {
        addBreathingStraight(minStr, maxStr, true);
      }
    }
  }

  // Long full-throttle sprint to the Finish Arch!
  const finishStraight = 150;
  segments.push({ len: finishStraight, rate: -simHeading * 0.22 / finishStraight, hillKind: 'flat', hillAmp: 0, sharp: false, feature: null, camber: 0, widthMul: 1 });
  builtDist += finishStraight;

  // Integrate smoothly into 2m spline samples
  const rawSamples = [];
  let x = 0;
  let y = 0;
  let z = 0;
  let heading = 0;
  let curRate = 0;
  let curWidthMul = 1;
  let curCamber = 0;
  let dist = 0;

  let segIdx = 0;
  let segStartDist = 0;
  const phase1 = randRange(rng, 0, Math.PI * 2);
  const phase2 = randRange(rng, 0, Math.PI * 2);

  const featureSpans = [];
  let spanStartDist = 0;
  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    if (seg.feature || seg.dontCut || seg.camber !== 0 || seg.cuttable) {
      featureSpans.push({
        kind: seg.feature,
        startDist: spanStartDist,
        endDist: spanStartDist + seg.len,
        camber: seg.camber || 0,
        dontCut: !!seg.dontCut,
        cuttable: !!seg.cuttable && !seg.dontCut,
        turnDir: seg.turnDir || 0,
      });
    }
    spanStartDist += seg.len;
  }

  const totalSamples = Math.floor(builtDist / step);
  for (let i = 0; i <= totalSamples; i++) {
    while (segIdx < segments.length - 1 && dist > segStartDist + segments[segIdx].len) {
      segStartDist += segments[segIdx].len;
      segIdx++;
    }
    const seg = segments[segIdx];
    const segT = Math.min(1, Math.max(0, (dist - segStartDist) / seg.len));

    let desiredRate;
    let blend;
    if (seg.isHairpinSeg) {
      // Razor-sharp constant-radius U-turn hook (minimal entry/exit lag so the hairpin stays a true 8m pivot!)
      const hpRamp = Math.min(1, segT / 0.08, (1 - segT) / 0.08);
      desiredRate = seg.rate * (0.35 + 0.72 * hpRamp);
      blend = 0.85;
    } else {
      let rateEnv = Math.min(1, segT / 0.18, (1 - segT) / 0.18);
      if (seg.feature === 'tightens') {
        rateEnv = segT < 0.15 ? segT / 0.15 * 0.55 : segT < 0.85 ? 0.55 + ((segT - 0.15) / 0.7) * 0.95 : (1 - segT) / 0.15 * 1.4;
      }
      desiredRate = seg.rate * (seg.sharp ? 0.22 + 1.02 * rateEnv : 0.28 + 0.92 * rateEnv);
      blend = seg.sharp ? 0.50 : 0.34;
    }
    curRate += (desiredRate - curRate) * blend;

    const nextHeading = heading + curRate * step;
    if (Math.abs(nextHeading) > MAX_HEADING) {
      curRate = 0;
    } else {
      heading = nextHeading;
    }

    const targetW = seg.widthMul || 1;
    curWidthMul += (targetW - curWidthMul) * 0.20;
    const targetCamber = seg.camber ? seg.camber * Math.sin(segT * Math.PI) : 0;
    curCamber += (targetCamber - curCamber) * 0.22;

    const endFade = Math.min(1, dist / 60) * Math.min(1, (builtDist - dist) / 80);
    const rolling =
      Math.sin(dist * 0.0072 + phase1) * 6.2 +
      Math.sin(dist * 0.018 + phase2) * 2.5;

    let localElev = 0;
    if (seg.hillKind === 'jump') {
      localElev = segT < 0.58
        ? Math.pow(segT / 0.58, 1.5) * seg.hillAmp
        : Math.cos(((segT - 0.58) / 0.42) * Math.PI * 0.5) * seg.hillAmp;
    } else if (seg.hillKind === 'dip') {
      localElev = Math.sin(segT * Math.PI) * seg.hillAmp;
    } else if (seg.hillKind === 'crest') {
      localElev = Math.sin(segT * Math.PI) * seg.hillAmp;
    }

    y = (rolling + localElev) * endFade;

    rawSamples.push({
      x, y, z, heading, dist,
      curvature: curRate,
      halfWidth: baseHalfW * curWidthMul,
      camber: curCamber,
      feature: seg.feature,
    });

    x += Math.sin(heading) * step;
    z -= Math.cos(heading) * step;
    dist += step;
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < rawSamples.length - 1; i++) {
      if (rawSamples[i].feature === 'jump') continue;
      rawSamples[i].y = (rawSamples[i - 1].y + rawSamples[i].y * 2 + rawSamples[i + 1].y) * 0.25;
    }
  }

  // Build realistic in-stage surface zones (e.g. Asphalt -> Gravel -> Mud -> Gravel)
  const plan = themeCfg.surfacePlan || ['gravel'];
  const zoneBreaks = [0, 0.24 + rng() * 0.08, 0.56 + rng() * 0.09, 0.78 + rng() * 0.08];
  const surfaceZones = plan.map((surfId, idx) => ({
    startDist: Math.round((zoneBreaks[idx] || 0) * builtDist),
    surface: SURFACES[surfId] || SURFACES.gravel,
  }));

  function surfaceAtDist(d) {
    let cur = surfaceZones[0].surface;
    for (let z = 1; z < surfaceZones.length; z++) {
      if (d >= surfaceZones[z].startDist) cur = surfaceZones[z].surface;
    }
    return cur;
  }

  // Record surface change spans so the co-driver calls them out in pace notes!
  for (let z = 1; z < surfaceZones.length; z++) {
    const prevS = surfaceZones[z - 1].surface;
    const nextS = surfaceZones[z].surface;
    if (prevS.id !== nextS.id) {
      featureSpans.push({
        kind: 'surface',
        surfaceId: nextS.id,
        startDist: surfaceZones[z].startDist,
        endDist: surfaceZones[z].startDist + 24,
      });
    }
  }

  const points = rawSamples.map((p, i) => {
    const prev = rawSamples[Math.max(0, i - 1)];
    const next = rawSamples[Math.min(rawSamples.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const h = Math.atan2(dx, -dz);
    const surf = surfaceAtDist(p.dist);
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      dist: p.dist,
      heading: h,
      tx: dx / len,
      ty: dy / len,
      tz: dz / len,
      rx: Math.cos(h),
      rz: Math.sin(h),
      slope: dy / len,
      curvature: 0,
      halfWidth: p.halfWidth,
      camber: p.camber,
      feature: p.feature,
      surface: surf,
    };
  });

  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 2)];
    const b = points[Math.min(points.length - 1, i + 2)];
    const dh = wrapAngle(b.heading - a.heading);
    const ds = Math.max(0.1, b.dist - a.dist);
    points[i].curvature = dh / ds;
  }

  const totalDistance = points[points.length - 1].dist;
  const paceNotes = generatePaceNotes(points, totalDistance, featureSpans);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  const terrainPhaseA = randRange(rng, 0, Math.PI * 2);
  const terrainPhaseB = randRange(rng, 0, Math.PI * 2);

  function findIndexByZ(targetZ) {
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid].z > targetZ) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function nearestRoadSurface(wx, wz) {
    const centerIdx = findIndexByZ(wz);
    const zMin = wz - 85;
    const zMax = wz + 85;
    let start = centerIdx;
    while (start > 0 && points[start].z < zMax) start--;
    let end = centerIdx;
    while (end < points.length - 1 && points[end].z > zMin) end++;

    let bestD2 = Infinity;
    let bestY = points[centerIdx].y;
    let bestHw = points[centerIdx].halfWidth || baseHalfW;
    let bestCamber = 0;
    let bestLat = 0;
    let bestSurf = points[centerIdx].surface || SURFACES.gravel;

    for (let i = start; i < end; i++) {
      const a = points[i];
      const b = points[i + 1];
      const vx = b.x - a.x;
      const vz = b.z - a.z;
      const segLen2 = vx * vx + vz * vz || 1;
      let t = ((wx - a.x) * vx + (wz - a.z) * vz) / segLen2;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;

      const cx = a.x + vx * t;
      const cz = a.z + vz * t;
      const dx = wx - cx;
      const dz = wz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestY = a.y + (b.y - a.y) * t;
        bestHw = (a.halfWidth || baseHalfW) + ((b.halfWidth || baseHalfW) - (a.halfWidth || baseHalfW)) * t;
        bestCamber = (a.camber || 0) + ((b.camber || 0) - (a.camber || 0)) * t;
        const h = a.heading + wrapAngle(b.heading - a.heading) * t;
        bestLat = dx * Math.cos(h) + dz * Math.sin(h);
        bestSurf = a.surface || bestSurf;
      }
    }

    return { dist: Math.sqrt(bestD2), y: bestY, halfWidth: bestHw, camber: bestCamber, lateral: bestLat, surface: bestSurf };
  }

  function smoothstep(e0, e1, v) {
    const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  function samplePhysicsHeight(wx, wz) {
    const info = nearestRoadSurface(wx, wz);
    const hw = info.halfWidth;
    // Keep the road & shoulder completely smooth with zero edge lip so Heightfield seams never pull the car!
    const flatLimit = hw + 2.4;
    if (info.dist <= flatLimit) {
      const clampedLat = Math.max(-hw, Math.min(hw, info.lateral));
      // Mild realistic camber tilt only inside cambered turns (strictly 0 on straights)
      const gentleCamber = Math.sin(info.camber * 0.55) * clampedLat;
      return info.y + 0.08 + gentleCamber;
    }
    const out = info.dist - flatLimit;
    const blend = smoothstep(0, 16, out);
    const hill =
      Math.sin(wx * 0.028 + terrainPhaseA) * Math.cos(wz * 0.025 + terrainPhaseB) * Math.min(18, out * 0.28) +
      Math.sin(wx * 0.072 - wz * 0.064) * Math.min(4.2, out * 0.11);
    const rise = out > 9 ? Math.min(22, (out - 9) * 0.16) : 0;
    return info.y + 0.08 * (1 - blend) + (hill + rise) * blend;
  }

  function sampleVisualTerrainHeight(wx, wz) {
    const info = nearestRoadSurface(wx, wz);
    const clearStart = info.halfWidth + 2.8;
    if (info.dist <= clearStart) {
      return info.y - 0.38;
    }
    const out = info.dist - clearStart;
    const blend = smoothstep(0, 15, out);
    const hill =
      Math.sin(wx * 0.028 + terrainPhaseA) * Math.cos(wz * 0.025 + terrainPhaseB) * Math.min(18, out * 0.28) +
      Math.sin(wx * 0.072 - wz * 0.064) * Math.min(4.2, out * 0.11);
    const rise = out > 9 ? Math.min(22, (out - 9) * 0.16) : 0;
    return info.y - 0.38 * (1 - blend) + (hill + rise) * blend;
  }

  // Generate deterministic standing rainwater puddles across road & verges when raining (non-snow biomes)
  const rainPuddles = [];
  if (weatherCfg.rain >= 0.5 && themeCfg.id !== 'snow') {
    const pRng = createRng(`${seed}::rainpuddles`);
    for (let d = 95; d < totalDistance - 110; d += randRange(pRng, 58, 105)) {
      const idx = Math.min(points.length - 2, Math.max(2, Math.floor(d / step)));
      const pt = points[idx];
      if (pt.feature === 'bridge' || pt.feature === 'jump') continue;
      const hw = pt.halfWidth || baseHalfW;
      const latOffset = randRange(pRng, -hw * 0.72, hw * 0.72);
      const radiusX = randRange(pRng, 2.2, 4.0);
      const radiusZ = randRange(pRng, 3.6, 7.2);
      rainPuddles.push({
        x: pt.x + pt.rx * latOffset,
        y: pt.y + 0.055,
        z: pt.z + pt.rz * latOffset,
        heading: pt.heading,
        dist: pt.dist,
        latOffset,
        radiusX,
        radiusZ,
      });
    }
  }

  return {
    seed: String(seed).toUpperCase(),
    theme: themeCfg,
    weather: weatherCfg,
    timeOfDay: timeCfg,
    groupB: !!groupB,
    step,
    roadWidth: themeCfg.roadWidth,
    points,
    featureSpans,
    rainPuddles,
    totalDistance,
    paceNotes,
    bounds: { minX, maxX, minZ, maxZ },
    nearestRoadSurface,
    samplePhysicsHeight,
    sampleVisualTerrainHeight,
    projectToRoad(px, pz, hintIndex = 0) {
      return projectPointToRoad(points, px, pz, hintIndex);
    },
    sampleAtDist(d) {
      const idxF = Math.max(0, Math.min(points.length - 1, d / step));
      const i0 = Math.floor(idxF);
      const i1 = Math.min(points.length - 1, i0 + 1);
      const t = idxF - i0;
      const a = points[i0];
      const b = points[i1];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        heading: a.heading + wrapAngle(b.heading - a.heading) * t,
        slope: a.slope + (b.slope - a.slope) * t,
        halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t,
        camber: a.camber + (b.camber - a.camber) * t,
        feature: a.feature,
        dist: a.dist + (b.dist - a.dist) * t,
        index: i0,
      };
    },
  };
}

function clampDeltaHeading(current, delta) {
  const target = Math.max(-MAX_HEADING, Math.min(MAX_HEADING, current + delta));
  return target - current;
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function projectPointToRoad(points, px, pz, hintIndex = 0) {
  const n = points.length;
  const searchRadius = 55;
  let bestIdx = Math.max(0, Math.min(n - 1, hintIndex));
  let bestD2 = Infinity;

  const start = Math.max(0, bestIdx - searchRadius);
  const end = Math.min(n - 1, bestIdx + searchRadius);

  for (let i = start; i <= end; i++) {
    const dx = px - points[i].x;
    const dz = pz - points[i].z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }

  if (bestD2 > 40 * 40) {
    for (let i = 0; i < n; i += 2) {
      const dx = px - points[i].x;
      const dz = pz - points[i].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
  }

  const p = points[bestIdx];
  const next = points[Math.min(n - 1, bestIdx + 1)];
  const vx = next.x - p.x;
  const vz = next.z - p.z;
  const segLen2 = vx * vx + vz * vz || 1;
  let t = ((px - p.x) * vx + (pz - p.z) * vz) / segLen2;
  t = Math.max(0, Math.min(1, t));

  const cx = p.x + vx * t;
  const cy = p.y + (next.y - p.y) * t;
  const cz = p.z + vz * t;
  const dist = p.dist + (next.dist - p.dist) * t;
  const heading = p.heading + wrapAngle(next.heading - p.heading) * t;
  const slope = p.slope + (next.slope - p.slope) * t;
  const halfWidth = p.halfWidth + (next.halfWidth - p.halfWidth) * t;
  const camber = p.camber + (next.camber - p.camber) * t;

  const rx = Math.cos(heading);
  const rz = Math.sin(heading);
  const lateral = (px - cx) * rx + (pz - cz) * rz;

  return {
    index: bestIdx,
    x: cx,
    y: cy,
    z: cz,
    dist,
    heading,
    slope,
    halfWidth,
    camber,
    feature: p.feature,
    surface: p.surface || SURFACES.gravel,
    lateral,
    absLateral: Math.abs(lateral),
  };
}
