import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ATLAS_COLS = 8;
const ATLAS_ROWS = 32;
const ATLAS_CAPACITY = ATLAS_COLS * ATLAS_ROWS; // 256 enseignes distinctes

/**
 * Atlas d'enseignes partagé et dédupliqué :
 * - Capacité étendue à 256 cellules (8 × 32) pour la métropole dense Blackowl ;
 * - Déduplication par clé `text|color|bg` afin que le streaming/éviction de chunks
 *   réutilise les cellules existantes sans jamais saturer l'atlas.
 */
export class SignAtlas {
  canvas: HTMLCanvasElement;
  texture: T.CanvasTexture;
  material: T.MeshStandardMaterial;
  count = 0;
  meshes: T.Mesh[] = [];
  private readonly slots = new Map<string, number>();

  constructor(readonly mobile: boolean) {
    const c = (this.canvas = document.createElement('canvas'));
    c.width = mobile ? 1024 : 2048;
    c.height = c.width;
    this.texture = new T.CanvasTexture(c);
    this.texture.colorSpace = T.SRGBColorSpace;
    this.material = new T.MeshStandardMaterial({ map: this.texture, roughness: 0.72, metalness: 0.12 });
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
    bg: number
  ) {
    const cellW = this.canvas.width / ATLAS_COLS;
    const cellH = this.canvas.height / ATLAS_ROWS;
    const key = `${text}|${color}|${bg}`;
    let index = this.slots.get(key);
    if (index === undefined) {
      index = this.count % ATLAS_CAPACITY;
      this.count += 1;
      this.slots.set(key, index);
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
      this.texture.needsUpdate = true;
    }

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
}
