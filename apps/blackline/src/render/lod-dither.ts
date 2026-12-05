import { Mesh, type Material, type Object3D } from 'three';

/** Masques complémentaires, fixes à l'écran. Aucune passe de transparence supplémentaire. */
export function createLodDither(detail: Object3D, shell: Object3D) {
  const mix = { value: 0 };
  const variants = new Map<Material, Material>();
  const originals: { mesh: Mesh; material: Material | Material[] }[] = [];
  for (const [group, detailed] of [[detail, true], [shell, false]] as const) {
    const variant = (source: Material) => {
      let copy = variants.get(source);
      if (copy) return copy;
      copy = source.clone();
      copy.onBeforeCompile = (shader, renderer) => {
        source.onBeforeCompile(shader, renderer);
        shader.uniforms.bwLodMix = mix;
        shader.fragmentShader = 'uniform float bwLodMix;\n' + shader.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          vec2 bwPixel = mod(floor(gl_FragCoord.xy), 4.);
          vec2 bwLo = mod(bwPixel, 2.);
          vec2 bwHi = floor(bwPixel * .5);
          float bwLow = 2. * mod(bwLo.x + bwLo.y, 2.) + bwLo.y;
          float bwHigh = 2. * mod(bwHi.x + bwHi.y, 2.) + bwHi.y;
          float bwThreshold = (4. * bwLow + bwHigh + .5) / 16.;
          if (${detailed ? 'bwThreshold >= bwLodMix' : 'bwThreshold < bwLodMix'}) discard;`
        );
      };
      copy.customProgramCacheKey = () => `${source.customProgramCacheKey()}|bw-lod-${detailed ? 'detail' : 'shell'}`;
      variants.set(source, copy);
      return copy;
    };
    group.traverse(object => {
      if (!(object instanceof Mesh)) return;
      const material = object.material;
      originals.push({ mesh: object, material });
      object.material = Array.isArray(material) ? material.map(variant) : variant(material);
    });
    // Un matériau partagé par les deux groupes doit avoir deux masques distincts.
    variants.clear();
  }
  return {
    mix,
    dispose() {
      const copies = new Set<Material>();
      for (const { mesh, material } of originals) {
        for (const copy of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) copies.add(copy);
        mesh.material = material;
      }
      for (const copy of copies) copy.dispose();
    },
  };
}
