import type { Box, Vec2, Vec3 } from './types.ts';

function boxRadiusXZ(b: Box) {
  return b.obb && b.rotY ? Math.hypot(b.w, b.d) * 0.5 : Math.max(b.w, b.d) * 0.5;
}

const CELL = 8;
const GRID_OFFSET = 1024;
const GRID_STRIDE = 2048;
const cellKey = (x: number, z: number) => (x + GRID_OFFSET) * GRID_STRIDE + (z + GRID_OFFSET);

type GridCacheEntry = {
  len: number;
  version: number;
  grid: Map<number, Box[]>;
  marks: WeakMap<Box, number>;
  token: number;
};

const cache = new WeakMap<Box[], GridCacheEntry>();
const arrayVersions = new WeakMap<Box[], number>();

/** BL-40 : à appeler après mutation d'une boîte à longueur constante pour invalider la grille. */
export function invalidateSpatialGrid(boxes: Box[]): void {
  arrayVersions.set(boxes, (arrayVersions.get(boxes) ?? 0) + 1);
}

function indexEntry(boxes: Box[]): GridCacheEntry {
  const version = arrayVersions.get(boxes) ?? 0;
  let entry = cache.get(boxes);
  if (entry && entry.len === boxes.length && entry.version === version) return entry;
  const grid = new Map<number, Box[]>();
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const p = b as Box & { kind?: string; collisionOnly?: boolean };
    if (
      b.solid === false &&
      !(
        b.dynamic ||
        p.collisionOnly ||
        p.kind === 'garage_door' ||
        p.kind === 'window_glass' ||
        p.kind === 'vehicle' ||
        p.kind === 'destructible'
      )
    )
      continue;
    const hw = b.obb && b.rotY ? boxRadiusXZ(b) : b.w * 0.5;
    const hd = b.obb && b.rotY ? boxRadiusXZ(b) : b.d * 0.5;
    const x0 = Math.floor((b.x - hw) / CELL);
    const x1 = Math.floor((b.x + hw) / CELL);
    const z0 = Math.floor((b.z - hd) / CELL);
    const z1 = Math.floor((b.z + hd) / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const key = cellKey(x, z);
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push(b);
      }
    }
  }
  entry = { len: boxes.length, version, grid, marks: new WeakMap(), token: 1 };
  cache.set(boxes, entry);
  return entry;
}

/** Teste un prédicat sur les boîtes proches de `p` sans allouer ni Set ni tableau intermédiaire. */
export function someNearBox<T extends Box>(
  boxes: T[],
  p: Vec2,
  r: number,
  pred: (b: T) => boolean
): boolean {
  if (boxes.length < 80) {
    for (let i = 0; i < boxes.length; i++) {
      if (pred(boxes[i])) return true;
    }
    return false;
  }
  const entry = indexEntry(boxes);
  const token = ++entry.token;
  const marks = entry.marks;
  const grid = entry.grid;
  const x0 = Math.floor((p.x - r) / CELL);
  const x1 = Math.floor((p.x + r) / CELL);
  const z0 = Math.floor((p.z - r) / CELL);
  const z1 = Math.floor((p.z + r) / CELL);
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      const cell = grid.get(cellKey(x, z));
      if (!cell) continue;
      for (let i = 0; i < cell.length; i++) {
        const b = cell[i] as T;
        if (marks.get(b) === token) continue;
        marks.set(b, token);
        if (pred(b)) return true;
      }
    }
  }
  return false;
}

/** Parcourt les boîtes traversées par un rayon DDA sans aucune allocation GC. */
export function someRayBox<T extends Box>(
  boxes: T[],
  origin: Vec3,
  dir: Vec3,
  max: number,
  pred: (b: T) => boolean
): boolean {
  if (boxes.length < 80 || !Number.isFinite(max)) {
    for (let i = 0; i < boxes.length; i++) {
      if (pred(boxes[i])) return true;
    }
    return false;
  }
  const entry = indexEntry(boxes);
  const token = ++entry.token;
  const marks = entry.marks;
  const grid = entry.grid;
  let x = Math.floor(origin.x / CELL);
  let z = Math.floor(origin.z / CELL);
  const sx = dir.x >= 0 ? 1 : -1;
  const sz = dir.z >= 0 ? 1 : -1;
  const dx = Math.abs(dir.x) < 1e-8 ? Infinity : CELL / Math.abs(dir.x);
  const dz = Math.abs(dir.z) < 1e-8 ? Infinity : CELL / Math.abs(dir.z);
  let tx = Math.abs(dir.x) < 1e-8 ? Infinity : ((x + (sx > 0 ? 1 : 0)) * CELL - origin.x) / dir.x;
  let tz = Math.abs(dir.z) < 1e-8 ? Infinity : ((z + (sz > 0 ? 1 : 0)) * CELL - origin.z) / dir.z;
  let t = 0;
  for (let i = 0; t <= max && i < 512; i++) {
    const cell = grid.get(cellKey(x, z));
    if (cell) {
      for (let j = 0; j < cell.length; j++) {
        const b = cell[j] as T;
        if (marks.get(b) === token) continue;
        marks.set(b, token);
        if (pred(b)) return true;
      }
    }
    if (tx < tz) {
      t = tx;
      tx += dx;
      x += sx;
    } else {
      t = tz;
      tz += dz;
      z += sz;
    }
  }
  return false;
}

// Maps are immutable after creation; small transient collider lists remain uncached.
export function nearBoxes<T extends Box>(boxes: T[], p: Vec2, r = 1, out?: T[]): T[] {
  if (boxes.length < 80) {
    // BL-40 : renvoie toujours une copie/tampon pour empêcher la corruption de l'original.
    const dst = out ?? ([] as T[]);
    dst.length = 0;
    for (let i = 0; i < boxes.length; i++) dst.push(boxes[i]);
    return dst;
  }
  const entry = indexEntry(boxes);
  const token = ++entry.token;
  const marks = entry.marks;
  const grid = entry.grid;
  const dst = out ?? ([] as T[]);
  dst.length = 0;
  const x0 = Math.floor((p.x - r) / CELL);
  const x1 = Math.floor((p.x + r) / CELL);
  const z0 = Math.floor((p.z - r) / CELL);
  const z1 = Math.floor((p.z + r) / CELL);
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      const cell = grid.get(cellKey(x, z));
      if (!cell) continue;
      for (let i = 0; i < cell.length; i++) {
        const b = cell[i] as T;
        if (marks.get(b) === token) continue;
        marks.set(b, token);
        dst.push(b);
      }
    }
  }
  return dst;
}

/** Fusionne des boîtes statiques filtrées par le cache avec des boîtes mobiles sans invalider la WeakMap. */
export function combineCollisionBoxes(
  staticBoxes: Box[],
  dynamicBoxes: readonly Box[],
  center: Vec2,
  radius = 6,
  out?: Box[]
): Box[] {
  const dst = out ?? [];
  nearBoxes(staticBoxes, center, radius, dst);
  if (!dynamicBoxes.length) return dst;
  for (let i = 0; i < dynamicBoxes.length; i++) {
    const b = dynamicBoxes[i];
    if (b.solid === false) continue;
    const reach = radius + boxRadiusXZ(b) + 1;
    if (Math.abs(b.x - center.x) <= reach && Math.abs(b.z - center.z) <= reach) {
      dst.push(b);
    }
  }
  return dst;
}

export function rayBoxes<T extends Box>(boxes: T[], origin: Vec3, dir: Vec3, max: number): T[] {
  if (boxes.length < 80 || !Number.isFinite(max)) return boxes;
  const entry = indexEntry(boxes);
  const token = ++entry.token;
  const marks = entry.marks;
  const grid = entry.grid;
  const out: T[] = [];
  let x = Math.floor(origin.x / CELL);
  let z = Math.floor(origin.z / CELL);
  const sx = dir.x >= 0 ? 1 : -1;
  const sz = dir.z >= 0 ? 1 : -1;
  const dx = Math.abs(dir.x) < 1e-8 ? Infinity : CELL / Math.abs(dir.x);
  const dz = Math.abs(dir.z) < 1e-8 ? Infinity : CELL / Math.abs(dir.z);
  let tx = Math.abs(dir.x) < 1e-8 ? Infinity : ((x + (sx > 0 ? 1 : 0)) * CELL - origin.x) / dir.x;
  let tz = Math.abs(dir.z) < 1e-8 ? Infinity : ((z + (sz > 0 ? 1 : 0)) * CELL - origin.z) / dir.z;
  let t = 0;
  for (let i = 0; t <= max && i < 512; i++) {
    const cell = grid.get(cellKey(x, z));
    if (cell) {
      for (let j = 0; j < cell.length; j++) {
        const b = cell[j] as T;
        if (marks.get(b) === token) continue;
        marks.set(b, token);
        out.push(b);
      }
    }
    if (tx < tz) {
      t = tx;
      tx += dx;
      x += sx;
    } else {
      t = tz;
      tz += dz;
      z += sz;
    }
  }
  return out;
}

/** Grille spatiale 8 m réutilisée sans allocation GC pour la séparation/évitement des acteurs O(1). */
export class SpatialActorGrid<T extends { x: number; z: number; alive?: boolean }> {
  private readonly cellSize: number;
  private readonly cells = new Map<number, T[]>();
  private readonly pool: T[][] = [];
  private poolUsed = 0;

  constructor(cellSize = CELL) {
    this.cellSize = cellSize;
  }

  rebuild(actors: readonly T[]): void {
    for (let i = 0; i < this.poolUsed; i++) this.pool[i].length = 0;
    this.poolUsed = 0;
    this.cells.clear();
    const cs = this.cellSize;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a.alive === false) continue;
      const k = cellKey(Math.floor(a.x / cs), Math.floor(a.z / cs));
      let bucket = this.cells.get(k);
      if (!bucket) {
        bucket = this.pool[this.poolUsed] ?? (this.pool[this.poolUsed] = []);
        this.poolUsed++;
        this.cells.set(k, bucket);
      }
      bucket.push(a);
    }
  }

  query(x: number, z: number, radius: number, out: T[]): T[] {
    out.length = 0;
    const cs = this.cellSize;
    const x0 = Math.floor((x - radius) / cs);
    const x1 = Math.floor((x + radius) / cs);
    const z0 = Math.floor((z - radius) / cs);
    const z1 = Math.floor((z + radius) / cs);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = this.cells.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) out.push(bucket[i]);
      }
    }
    return out;
  }
}
