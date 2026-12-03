// Deterministic PRNG utilities for identical procedural stages across Driver & Navigator

export function hashSeed(str) {
  const clean = String(str || 'PINE-101').trim().toUpperCase();
  let h = 2166136261 >>> 0;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedStr) {
  let a = hashSeed(seedStr) || 1;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randRange(rng, min, max) {
  return min + rng() * (max - min);
}

export function randInt(rng, min, max) {
  return Math.floor(randRange(rng, min, max + 1));
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

export function randomSeedString(theme = 'forest') {
  const prefixes = {
    forest: ['PINE', 'MOSS', 'FERN', 'OAK'],
    desert: ['MESA', 'DUNE', 'DUST', 'CANYON'],
    snow: ['SNOW', 'ALPS', 'FROST', 'PEAK'],
  };
  const list = prefixes[theme] || prefixes.forest;
  const p = list[Math.floor(Math.random() * list.length)];
  const n = Math.floor(100 + Math.random() * 900);
  return `${p}-${n}`;
}

export function randomRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}
