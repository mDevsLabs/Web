import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ATLAS_COLS = 8;
const ATLAS_ROWS = 32;
const ATLAS_CAPACITY = ATLAS_COLS * ATLAS_ROWS; // 256 enseignes distinctes

/**
 * Atlas d'enseignes partagé et dédupliqué :
 * - Capacité de 256 cellules (8 × 32) plafonnée à 1024×1024 sur desktop comme sur mobile ;
 * - Éviction LRU des enseignes hors champ (jamais d'écrasement d'une enseigne affichée) ;
 * - Upload GPU coalescé : au plus un `texture.needsUpdate = true` par frame via `flushUpload()`.
 */
interface AtlasSlot {
  index: number;
  lastUsed: number;
  refs: number;
}

export class SignAtlas {
  canvas: HTMLCanvasElement;
  texture: T.CanvasTexture;
  material: T.MeshStandardMaterial;
  count = 0;
  meshes: T.Mesh[] = [];
  private readonly slots = new Map<string, AtlasSlot>();
  private readonly slotKeys: (string | null)[] = new Array(ATLAS_CAPACITY).fill(null);
  private tick = 0;
  private uploadDirty = false;

  constructor(readonly mobile: boolean) {
    const c = (this.canvas = document.createElement('canvas'));
    c.width = 1024;
    c.height = 1024;
    this.texture = new T.CanvasTexture(c);
    this.texture.colorSpace = T.SRGBColorSpace;
    this.material = new T.MeshStandardMaterial({ map: this.texture, roughness: 0.72, metalness: 0.12 });
  }

  touchChunkSigns(keys: readonly string[]): void {
    const t = ++this.tick;
    for (let i = 0; i < keys.length; i++) {
      const slot = this.slots.get(keys[i]);
      if (slot) slot.lastUsed = t;
    }
  }

  releaseChunkSigns(keys: readonly string[]): void {
    for (let i = 0; i < keys.length; i++) {
      const slot = this.slots.get(keys[i]);
      if (slot && slot.refs > 0) slot.refs--;
    }
  }

  flushUpload(): void {
    if (!this.uploadDirty) return;
    this.texture.needsUpdate = true;
    this.uploadDirty = false;
  }

  private allocSlot(key: string): number {
    let index: number;
    if (this.count < ATLAS_CAPACITY) {
      index = this.count++;
    } else {
      let bestIdx = 0;
      let bestTick = Infinity;
      let foundUnused = false;
      for (let i = 0; i < ATLAS_CAPACITY; i++) {
        const k = this.slotKeys[i];
        const entry = k ? this.slots.get(k) : undefined;
        if (!entry) {
          bestIdx = i;
          foundUnused = true;
          break;
        }
        const unused = entry.refs <= 0;
        if (unused && (!foundUnused || entry.lastUsed < bestTick)) {
          foundUnused = true;
          bestTick = entry.lastUsed;
          bestIdx = i;
        } else if (!foundUnused && entry.lastUsed < bestTick) {
          bestTick = entry.lastUsed;
          bestIdx = i;
        }
      }
      const evictedKey = this.slotKeys[bestIdx];
      if (evictedKey) this.slots.delete(evictedKey);
      index = bestIdx;
    }
    this.slotKeys[index] = key;
    this.slots.set(key, { index, lastUsed: ++this.tick, refs: 0 });
    return index;
  }

  sign(
    text: string,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    ry: number,
    color: number,
    bg: number,
    outKey?: { key: string }
  ) {
    const cellW = this.canvas.width / ATLAS_COLS;
    const cellH = this.canvas.height / ATLAS_ROWS;
    const key = `${text}|${color}|${bg}`;
    let slot = this.slots.get(key);
    let index: number;
    if (!slot) {
      index = this.allocSlot(key);
      slot = this.slots.get(key)!;
      const cx = (index % ATLAS_COLS) * cellW;
      const cy = Math.floor(index / ATLAS_COLS) * cellH;
      const ctx = this.canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = `#${bg.toString(16).padStart(6, '0')}`;
        ctx.fillRect(cx, cy, cellW, cellH);
        ctx.strokeStyle = `#${color.toString(16).padStart(6, '0')}`;
        ctx.lineWidth = Math.max(1.5, cellW / 180);
        ctx.strokeRect(cx + cellW * 0.018, cy + cellH * 0.08, cellW * 0.964, cellH * 0.84);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.font = `bold ${Math.round(cellH * 0.42)}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, cx + cellW / 2, cy + cellH * 0.53, cellW * 0.9);
      }
      this.uploadDirty = true;
    } else {
      index = slot.index;
      slot.lastUsed = ++this.tick;
    }
    slot.refs++;
    if (outKey) outKey.key = key;

    const cx = (index % ATLAS_COLS) * cellW;
    const cy = Math.floor(index / ATLAS_COLS) * cellH;
    const geometry = new T.PlaneGeometry(w, h);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(
        i,
        (cx + 1 + uv.getX(i) * (cellW - 2)) / this.canvas.width,
        1 - (cy + 1 + (1 - uv.getY(i)) * (cellH - 2)) / this.canvas.height
      );
    }
    const mesh = new T.Mesh(geometry, this.material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    this.meshes.push(mesh);
    return mesh;
  }

  batch(root: T.Group) {
    const geometries: T.BufferGeometry[] = [];
    for (const mesh of this.meshes) {
      if (mesh.parent !== root) continue;
      mesh.updateMatrix();
      geometries.push(mesh.geometry.clone().applyMatrix4(mesh.matrix));
      root.remove(mesh);
      mesh.geometry.dispose();
    }
    if (geometries.length) {
      const geometry = mergeGeometries(geometries, false);
      if (geometry) root.add(new T.Mesh(geometry, this.material));
      for (const g of geometries) g.dispose();
    }
    this.meshes = [];
  }

  /** Libère la texture GPU, le matériau et l'état interne de l'atlas. */
  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
    this.slots.clear();
    this.slotKeys.fill(null);
    this.meshes = [];
    this.count = 0;
    this.uploadDirty = false;
  }
}
