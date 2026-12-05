import { Material, Texture, type Object3D } from 'three';

export function collectTextures(roots: Iterable<Object3D>): Set<Texture> {
  const textures = new Set<Texture>();
  const materials = new Set<Material>();
  for (const root of roots) {
    root.traverse((object) => {
      const material = (object as Object3D & { material?: Material | Material[] }).material;
      if (!material) return;
      for (const item of Array.isArray(material) ? material : [material]) {
        if (materials.has(item)) continue;
        materials.add(item);
        for (const value of Object.values(item)) {
          if (value instanceof Texture && !value.isRenderTargetTexture) textures.add(value);
        }
      }
    });
  }
  return textures;
}
