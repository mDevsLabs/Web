import * as T from 'three';

/** Les véhicules partagent les textures fixes, mais jamais les écrans animés. */
export function transitTexturePool<K, V>(build: (key: K, textures: T.Texture[]) => V) {
  const entries = new Map<K, { value: V; textures: T.Texture[]; users: number }>();
  return (key: K) => {
    let entry = entries.get(key);
    if (!entry) {
      const textures: T.Texture[] = [];
      entry = { value: build(key, textures), textures, users: 0 };
      entries.set(key, entry);
    }
    entry.users++;
    const shared = entry;
    let released = false;
    return {
      value: shared.value,
      release() {
        if (released) return;
        released = true;
        if (--shared.users !== 0) return;
        for (const texture of shared.textures) texture.dispose();
        entries.delete(key);
      },
    };
  };
}

export type TransitSurfaceKind =
  | 'rubber'
  | 'fabric'
  | 'tactile'
  | 'ballast'
  | 'sleeper'
  | 'metro_tile'
  | 'granite';

/** Génère des textures procédurales haute netteté pour les infrastructures ferroviaires, bus et métro. */
export function transitSurface(kind: TransitSurfaceKind, owned: T.Texture[]): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = kind === 'ballast' || kind === 'metro_tile' || kind === 'granite' ? 128 : 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (kind === 'tactile') {
    ctx.fillStyle = '#e5e5e5';
    ctx.fillRect(0, 0, size, size);
    for (const x of [8, 24, 40, 56]) {
      for (const y of [8, 24, 40, 56]) {
        ctx.fillStyle = '#aaa';
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x - 1, y - 1, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'ballast') {
    // Ballast ferroviaire concassé (gravillons gris-granit nuancés avec micro-ombres)
    ctx.fillStyle = '#53575a';
    ctx.fillRect(0, 0, size, size);
    const shades = ['#3c4043', '#494e52', '#64696d', '#767a7d', '#5c5852', '#828587'];
    for (let i = 0; i < 900; i++) {
      const rx = (Math.imul(i + 17, 1103515245) >>> 16) % size;
      const ry = (Math.imul(i + 53, 2246822519) >>> 17) % size;
      const w = 2 + (i % 4);
      const h = 2 + ((i * 3) % 3);
      ctx.fillStyle = shades[i % shades.length];
      ctx.fillRect(rx, ry, w, h);
    }
  } else if (kind === 'sleeper') {
    // Traverses ferroviaires bois/béton nervurées
    ctx.fillStyle = '#5a4d41';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? '#473c32' : '#6c5d4f';
      ctx.fillRect(0, y, size, 1);
    }
    for (let i = 0; i < 80; i++) {
      const rx = (Math.imul(i + 5, 1103515245) >>> 16) % size;
      const ry = (Math.imul(i + 19, 2246822519) >>> 19) % size;
      ctx.fillStyle = 'rgba(20,16,12,0.28)';
      ctx.fillRect(rx, ry, 5, 1);
    }
  } else if (kind === 'metro_tile') {
    // Carrelage métro biseauté blanc/crème à joints fins
    ctx.fillStyle = '#d3dade';
    ctx.fillRect(0, 0, size, size);
    const tileW = 32;
    const tileH = 16;
    for (let row = 0; row < size / tileH; row++) {
      const offset = (row % 2) * (tileW / 2);
      for (let col = -1; col <= size / tileW; col++) {
        const tx = col * tileW + offset;
        const ty = row * tileH;
        const v = 236 + (((row * 7 + col * 13) & 3) * 3);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
        ctx.fillRect(tx + 1, ty + 1, tileW - 2, tileH - 2);
        // Biseau haut brillant & bas ombré
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(tx + 1, ty + 1, tileW - 2, 2);
        ctx.fillStyle = 'rgba(85,100,115,0.22)';
        ctx.fillRect(tx + 1, ty + tileH - 3, tileW - 2, 2);
      }
    }
  } else if (kind === 'granite') {
    // Sol de quai en dalles de granit antidérapant
    ctx.fillStyle = '#8b9296';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(40,46,52,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size / 2 - 2, size / 2 - 2);
    ctx.strokeRect(size / 2 + 1, 1, size / 2 - 2, size / 2 - 2);
    ctx.strokeRect(1, size / 2 + 1, size / 2 - 2, size / 2 - 2);
    ctx.strokeRect(size / 2 + 1, size / 2 + 1, size / 2 - 2, size / 2 - 2);
    for (let i = 0; i < 420; i++) {
      const rx = (Math.imul(i + 9, 1103515245) >>> 16) % size;
      const ry = (Math.imul(i + 31, 2246822519) >>> 17) % size;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(25,30,36,0.18)';
      ctx.fillRect(rx, ry, 2, 2);
    }
  } else {
    ctx.fillStyle = '#dadada';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 270; i++) {
      const x = (Math.imul(i + 1, 1103515245) >>> 16) % size;
      const y = (Math.imul(i + 11, 2246822519) >>> 19) % size;
      ctx.fillStyle = i % 4 === 0 ? '#f5f5f5' : '#a9a9a9';
      ctx.fillRect(x, y, kind === 'fabric' ? 3 : 1, 1);
    }
  }

  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.anisotropy = 4;
  if (kind === 'tactile') texture.repeat.set(24, 1);
  else if (kind === 'rubber') texture.repeat.set(6, 24);
  else if (kind === 'fabric') texture.repeat.set(2, 1);
  else if (kind === 'ballast') texture.repeat.set(1, 2);
  else if (kind === 'metro_tile') texture.repeat.set(12, 3);
  else if (kind === 'granite') texture.repeat.set(10, 2);
  owned.push(texture);
  return texture;
}
