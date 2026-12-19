/**
 * ============================================================================
 * SIMPLIFICATION DES MATÉRIAUX (RENDU LOGICIEL / CPU UNIQUEMENT)
 * ============================================================================
 *
 * Sur un rasteriseur CPU (llvmpipe / SwiftShader), le coût par fragment d'un
 * `MeshStandardMaterial` (BRDF GGX, échantillonnage IBL, tone-mapping) est le
 * premier poste GPU-logique. On le remplace par un `MeshLambertMaterial`
 * (diffus seul) — beaucoup moins d'instructions par pixel.
 *
 * La conversion est SÛRE vis-à-vis des shaders injectés :
 *  - `onBeforeCompile` et `customProgramCacheKey` sont réutilisés tels quels ;
 *    les matériaux dynamiques de Blackowl (découpes de métro, vent de la
 *    végétation, fenêtres de nuit) capturent un objet d'uniformes PARTAGÉ dans
 *    leur closure, donc les mises à jour (`setNightFactor`, etc.) continuent de
 *    se propager aux copies Lambert ;
 *  - les matériaux sont mis en cache par UUID : un matériau partagé entre
 *    plusieurs meshes ne produit qu'une seule copie.
 *
 * Un seul cache global (module) et un `Set` des copies créées permettent de tout
 * libérer proprement au démontage du monde.
 */

import * as T from 'three';

const cache = new WeakMap<T.Material, T.Material>();
const created = new Set<T.Material>();

function convert(src: T.Material): T.Material {
  if (!(src instanceof T.MeshStandardMaterial)) return src;
  const hit = cache.get(src);
  if (hit) return hit;
  const lam = new T.MeshLambertMaterial({
    color: src.color,
    map: src.map,
    lightMap: src.lightMap,
    lightMapIntensity: src.lightMapIntensity,
    aoMap: src.aoMap,
    aoMapIntensity: src.aoMapIntensity,
    emissive: src.emissive,
    emissiveMap: src.emissiveMap,
    emissiveIntensity: src.emissiveIntensity,
    // BL-29 / Q11 : en rendu logiciel (CPU), retire normalMap/normalScale pour éviter
    // un échantillonnage et un calcul TBN par fragment sur chaque pixel.
    alphaMap: src.alphaMap,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest,
    side: src.side,
    vertexColors: src.vertexColors,
    flatShading: src.flatShading,
    depthWrite: src.depthWrite,
    depthTest: src.depthTest,
    blending: src.blending,
  });
  lam.name = src.name;
  // Préserve les shaders injectés (découpes métro, vent, fenêtres) et leur clé
  // de cache : sans quoi les trous de métro et l'animation disparaîtraient.
  lam.onBeforeCompile = src.onBeforeCompile;
  lam.customProgramCacheKey = src.customProgramCacheKey;
  cache.set(src, lam);
  created.add(lam);
  return lam;
}

/** Remplace en place tous les `MeshStandardMaterial` d'un sous-arbre par des Lambert. */
export function simplifyMaterials(root: T.Object3D): void {
  root.traverse((o) => {
    const mesh = o as T.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(convert);
    else mesh.material = convert(mesh.material);
  });
}

/** Libère toutes les copies Lambert créées (à appeler au démontage du monde). */
export function disposeSimplifiedMaterials(): void {
  for (const m of created) m.dispose();
  created.clear();
}