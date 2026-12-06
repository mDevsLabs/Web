import * as T from 'three';
import { seeded } from '../math.ts';
export type EnvironmentSurface =
  | 'masonry'
  | 'asphalt'
  | 'bark'
  | 'sand'
  | 'ice'
  | 'basalt_ember'
  | 'moss_stone'
  | 'steel_deck'
  | 'interior_wood'
  | 'interior_tile'
  | 'brick_warm'
  | 'plaster_facade'
  | 'cobble_plaza'
  | 'facade_glass';

const cache = new Map<EnvironmentSurface, ReturnType<typeof generate>>();

function generate(kind: EnvironmentSurface) {
  const size = 512;
  const color = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(color.length);
  const normal = new Uint8Array(color.length);
  const height = new Float32Array(size * size);
  const rand = seeded(kind.length * 8309 + kind.charCodeAt(0) * 97 + kind.charCodeAt(kind.length - 1) * 31);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / 64);
      const brickOffset = (row % 2) * 64;
      const bx = (x + brickOffset) % 128;
      const by = y % 64;
      const mortar = kind === 'masonry' && (by < 3 || bx < 3);
      const bevel = kind === 'masonry' && !mortar ? Math.min(1, Math.min(by - 3, 63 - by, bx - 3, 127 - bx) / 6) : 1;
      const brickTint = kind === 'masonry' ? ((row * 37 + Math.floor((x + brickOffset) / 128) * 73) % 17) - 8 : 0;
      const ridge =
        kind === 'bark'
          ? Math.sin((x * Math.PI) / 16 + Math.sin((y * Math.PI) / 64) * 0.45) * 0.5 +
            0.5 +
            Math.sin((x * Math.PI) / 6 + (y * Math.PI) / 48) * 0.18
          : 0;
      const low = Math.sin((x * Math.PI) / 64) * Math.sin((y * Math.PI) / 64);
      const mid = Math.sin((x * Math.PI) / 16 + 1.3) * Math.cos((y * Math.PI) / 16 - 0.7);
      const n = rand();
      const microCrack =
        kind === 'asphalt'
          ? Math.max(0, 1 - Math.abs(Math.sin((x * Math.PI) / 48 + Math.cos((y * Math.PI) / 32) * 1.8)) * 14) * 0.16
          : 0;
      const ripple =
        kind === 'sand'
          ? Math.sin(((x + y * 0.65) * Math.PI) / 24) * 0.035 + Math.sin(((x * 0.4 - y) * Math.PI) / 12) * 0.012
          : 0;
      const i = (y * size + x) * 4;

      if (kind === 'brick_warm') {
        const bRow = Math.floor(y / 32);
        const bOff = (bRow % 2) * 48;
        const tx = (x + bOff) % 96;
        const ty = y % 32;
        const isJoint = tx < 3 || ty < 3;
        const bBev = isJoint ? 0 : Math.min(1, Math.min(tx - 3, 95 - tx, ty - 3, 31 - ty) / 4);
        const colIdx = Math.floor((x + bOff) / 96);
        const tone = (((bRow * 53 + colIdx * 97) % 31) - 15) * 1.1;
        height[y * size + x] = isJoint ? 0.14 : 0.58 + bBev * 0.2 + low * 0.04 + n * 0.06;
        const base = isJoint ? 172 + (n - 0.5) * 14 : 210 + tone + bBev * 10 + (n - 0.5) * 18;
        color[i] = Math.min(255, Math.max(0, Math.round(isJoint ? base * 0.96 : base)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(isJoint ? base * 0.94 : base * 0.88)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(isJoint ? base * 0.9 : base * 0.82)));
        color[i + 3] = 255;
        const rVal = isJoint ? 245 : 196 - bBev * 16 + n * 28;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'plaster_facade') {
        const seamY = y % 128 < 2;
        const seamX = x % 256 < 2;
        const grain = low * 0.05 + mid * 0.025 + (n - 0.5) * 0.06;
        height[y * size + x] = seamY || seamX ? 0.26 : 0.62 + grain;
        const base = seamY || seamX ? 186 : 228 + low * 8 + (n - 0.5) * 14;
        color[i] = Math.min(255, Math.max(0, Math.round(base)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(base * 0.99)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(base * 0.96)));
        color[i + 3] = 255;
        const rVal = seamY || seamX ? 236 : 192 + n * 26;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'cobble_plaza') {
        const pRow = Math.floor(y / 32);
        const pOff = (pRow % 2) * 24;
        const px = (x + pOff) % 48;
        const py = y % 32;
        const isGap = px < 3 || py < 3;
        const pBev = isGap ? 0 : Math.min(1, Math.min(px - 3, 47 - px, py - 3, 31 - py) / 5);
        const tileShade = (((pRow * 41 + Math.floor((x + pOff) / 48) * 67) % 27) - 13);
        height[y * size + x] = isGap ? 0.12 : 0.55 + pBev * 0.24 + n * 0.05;
        const base = isGap ? 96 + n * 16 : 178 + tileShade + pBev * 12 + (n - 0.5) * 16;
        color[i] = Math.min(255, Math.max(0, Math.round(base * 0.98)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(base * 0.97)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(base * 0.93)));
        color[i + 3] = 255;
        const rVal = isGap ? 238 : 158 - pBev * 26 + n * 28;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'facade_glass') {
        const mullionX = x % 64 < 5;
        const mullionY = y % 128 < 6;
        const spandrel = y % 128 >= 102;
        const frame = mullionX || mullionY;
        const reflection = Math.sin((x * 0.02 + y * 0.015)) * 18 + (Math.floor(x / 64) * 17 + Math.floor(y / 128) * 31) % 24;
        height[y * size + x] = frame ? 0.78 : spandrel ? 0.56 : 0.42;
        const base = frame ? 68 + n * 10 : spandrel ? 102 + n * 10 : 148 + reflection + n * 6;
        color[i] = Math.min(255, Math.max(0, Math.round(base * (frame ? 0.92 : 0.84))));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(base * (frame ? 0.96 : 0.96))));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(base * (frame ? 1.0 : 1.06))));
        color[i + 3] = 255;
        const rVal = frame ? 128 : spandrel ? 110 : 28 + n * 14;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'ice') {
        const crystal = Math.abs(Math.sin(x * 0.03 + y * 0.02 + Math.cos(y * 0.045) * 1.4));
        const fracture = Math.max(0, 1 - crystal * 11) * 0.22;
        height[y * size + x] = 0.68 - fracture + low * 0.05 + mid * 0.025 + n * 0.03;
        const base = 212 + crystal * 28 - fracture * 95 + n * 10;
        color[i] = Math.min(255, Math.max(0, Math.round(base * 0.87)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(base * 0.96)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(base * 1.04)));
        color[i + 3] = 255;
        const rVal = 36 + fracture * 145 + n * 24;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'basalt_ember') {
        const crackWave = Math.abs(
          Math.sin(x * 0.028 + Math.sin(y * 0.022) * 2.6) + Math.cos(y * 0.034 - Math.sin(x * 0.018) * 2.1)
        );
        const lava = crackWave < 0.14 ? 1 - crackWave / 0.14 : 0;
        height[y * size + x] = lava > 0 ? 0.12 : 0.55 + low * 0.14 + mid * 0.08 + n * 0.11;
        const dark = 56 + low * 12 + n * 22;
        color[i] = Math.min(255, Math.max(0, Math.round(dark * (1 - lava) + 252 * lava)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(dark * 0.92 * (1 - lava) + 108 * lava)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(dark * 0.88 * (1 - lava) + 28 * lava)));
        color[i + 3] = 255;
        const rVal = lava > 0.2 ? 80 : 218 + n * 30;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'moss_stone') {
        const joint = x % 128 < 4 || y % 128 < 4;
        const mossPatch = Math.sin(x * 0.022) * Math.cos(y * 0.024) + Math.sin((x + y) * 0.05) * 0.35;
        const moss = joint ? 0.85 : mossPatch > 0.35 ? Math.min(1, (mossPatch - 0.35) * 1.4) : 0;
        height[y * size + x] = joint ? 0.22 : 0.58 + low * 0.06 + mid * 0.04 + n * 0.06;
        const stone = 142 + low * 14 + n * 20;
        color[i] = Math.min(255, Math.max(0, Math.round(stone * (1 - moss) + 68 * moss)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(stone * 1.02 * (1 - moss) + 112 * moss)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(stone * 0.92 * (1 - moss) + 58 * moss)));
        color[i + 3] = 255;
        const rVal = 206 + moss * 34 + n * 18;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'steel_deck') {
        const plate = x % 128 < 3 || y % 128 < 3;
        const tread = (x + y) % 16 < 4 && (x - y + 512) % 16 < 4;
        height[y * size + x] = plate ? 0.18 : tread ? 0.74 : 0.5 + n * 0.04;
        const base = plate ? 88 : tread ? 168 : 136 + low * 8 + n * 16;
        color[i] = Math.min(255, Math.max(0, Math.round(base * 0.92)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(base * 0.97)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(base * 1.02)));
        color[i + 3] = 255;
        const rVal = plate ? 190 : tread ? 102 : 134 + n * 28;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'interior_wood') {
        const plankRow = Math.floor(y / 32);
        const seamY = y % 32 < 2;
        const seamX = (x + (plankRow % 2) * 96) % 192 < 2;
        const grain = Math.sin(x * 0.04 + Math.sin(y * 0.18) * 2.1) * 0.5 + 0.5;
        const tint = ((plankRow * 29) % 19) - 9;
        height[y * size + x] = seamY || seamX ? 0.2 : 0.55 + grain * 0.08 + n * 0.03;
        const base = seamY || seamX ? 84 : 152 + tint + grain * 24 + n * 10;
        color[i] = Math.min(255, Math.max(0, Math.round(base)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(base * 0.76)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(base * 0.54)));
        color[i + 3] = 255;
        const rVal = seamY || seamX ? 215 : 118 + grain * 38 + n * 18;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      if (kind === 'interior_tile') {
        const grout = x % 64 < 2 || y % 64 < 2;
        const checker = (Math.floor(x / 64) + Math.floor(y / 64)) % 2 === 0 ? 8 : -8;
        height[y * size + x] = grout ? 0.15 : 0.65 + low * 0.02 + n * 0.015;
        const base = grout ? 128 : 208 + checker + low * 8 + n * 8;
        color[i] = Math.min(255, Math.max(0, Math.round(base * 0.97)));
        color[i + 1] = Math.min(255, Math.max(0, Math.round(base * 0.99)));
        color[i + 2] = Math.min(255, Math.max(0, Math.round(base)));
        color[i + 3] = 255;
        const rVal = grout ? 220 : 64 + n * 22;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
        rough[i + 3] = 255;
        continue;
      }

      height[y * size + x] = mortar
        ? 0.08
        : kind === 'masonry'
          ? 0.52 + bevel * 0.18 + low * 0.03 + mid * 0.018 + n * 0.045
          : kind === 'bark'
            ? 0.26 + ridge * 0.62 + n * 0.09
            : kind === 'asphalt'
              ? 0.36 - microCrack + mid * 0.035 + n * 0.21
              : kind === 'sand'
                ? 0.42 + ripple + n * 0.05
                : 0.65 + low * 0.04 + n * 0.07;
      const base =
        kind === 'masonry'
          ? mortar
            ? 158 + (n - 0.5) * 12
            : 222 + brickTint + bevel * 8 + low * 6 + (n - 0.5) * 16
          : kind === 'bark'
            ? 108 + ridge * 98 + n * 20
            : kind === 'asphalt'
              ? 166 - microCrack * 90 + mid * 8 + n * 52
              : 218 + ripple * 110 + n * 24;
      color[i] = Math.min(255, Math.max(0, Math.round(base)));
      color[i + 1] = Math.min(
        255,
        Math.max(0, Math.round(base * (kind === 'bark' ? 0.9 : kind === 'masonry' && !mortar ? 0.99 : 1)))
      );
      color[i + 2] = Math.min(
        255,
        Math.max(
          0,
          Math.round(base * (kind === 'bark' ? 0.74 : kind === 'sand' ? 0.94 : kind === 'masonry' && !mortar ? 0.96 : 1))
        )
      );
      color[i + 3] = 255;
      const rVal =
        kind === 'asphalt'
          ? 182 + microCrack * 55 + n * 58
          : kind === 'masonry'
            ? mortar
              ? 248
              : 214 - bevel * 12 + n * 28
            : kind === 'sand'
              ? 212 + n * 36
              : 228 + n * 25;
      rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, Math.max(0, Math.round(rVal)));
      rough[i + 3] = 255;
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = (height[y * size + ((x + 1) % size)] - height[y * size + ((x + size - 1) % size)]) * 2.35;
      const dy = (height[((y + 1) % size) * size + x] - height[((y + size - 1) % size) * size + x]) * 2.35;
      const l = Math.hypot(dx, dy, 1);
      normal[i] = Math.round((0.5 - (dx / l) * 0.5) * 255);
      normal[i + 1] = Math.round((0.5 - (dy / l) * 0.5) * 255);
      normal[i + 2] = Math.round((0.5 + 0.5 / l) * 255);
      normal[i + 3] = 255;
    }
  }

  const texture = (data: Uint8Array, srgb = false) => {
    const t = new T.DataTexture(data, size, size);
    t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  return { color: texture(color, true), normal: texture(normal), roughness: texture(rough) };
}

export function environmentMaps(kind: EnvironmentSurface) {
  let maps = cache.get(kind);
  if (!maps) {
    maps = generate(kind);
    cache.set(kind, maps);
  }
  return maps;
}

/**
 * Libère les textures procédurales d'environnement (color + normal + roughness)
 * mises en cache et vide le cache. Appelé au démontage du renderer BlackWorld :
 * sans cela, ~42 textures 512² survivent à la destruction de la scène.
 */
export function clearEnvironmentTextureCaches(): void {
  for (const maps of cache.values()) {
    maps.color.dispose();
    maps.normal.dispose();
    maps.roughness.dispose();
  }
  cache.clear();
}
