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

/** Petit motif déterministe : grain de sol, tissu ou relief visuel de bande d'éveil. */
export function transitSurface(kind: 'rubber' | 'fabric' | 'tactile', owned: T.Texture[]): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = kind === 'tactile' ? '#e5e5e5' : '#dadada';
  ctx.fillRect(0, 0, 64, 64);
  if (kind === 'tactile') {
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
  } else {
    for (let i = 0; i < 270; i++) {
      const x = (Math.imul(i + 1, 1103515245) >>> 16) % 64;
      const y = (Math.imul(i + 11, 2246822519) >>> 19) % 64;
      ctx.fillStyle = i % 4 === 0 ? '#f5f5f5' : '#a9a9a9';
      ctx.fillRect(x, y, kind === 'fabric' ? 3 : 1, 1);
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(kind === 'tactile' ? 24 : kind === 'rubber' ? 6 : 2, kind === 'rubber' ? 24 : 1);
  owned.push(texture);
  return texture;
}
