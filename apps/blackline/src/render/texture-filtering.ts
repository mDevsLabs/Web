import { LinearMipmapLinearFilter, type Texture } from 'three';
import type { Quality } from '../types.ts';

/** Réservé aux textures déjà configurées pour un filtrage trilinéaire. */
export function applyTextureAnisotropy(textures: Iterable<Texture>, quality: Quality): void {
  const density = quality === 'performance' ? 2 : quality === 'balanced' ? 4 : 8;
  for (const texture of textures) {
    if (texture.minFilter !== LinearMipmapLinearFilter || texture.anisotropy === density) continue;
    texture.anisotropy = density;
    texture.needsUpdate = true;
  }
}
