/**
 * ============================================================================
 * ANCRAGE DES OMBRES SUR LA GRILLE DE TEXELS (PUR TS · ZÉRO THREE.JS)
 * ============================================================================
 *
 * La shadow map du soleil suit le joueur. Si son centre se déplace d'une
 * fraction de texel, chaque bord d'ombre est rééchantillonné différemment :
 * les contours « grésillent » à chaque recalage. On aligne donc l'ancre sur la
 * grille de texels exprimée dans le repère de la lumière (et non sur une grille
 * monde), comme le ferait `Matrix4.lookAt` de Three.js avec `up = +Y`.
 *
 * La composante le long de l'axe lumineux est conservée telle quelle : elle ne
 * déplace pas la projection orthographique.
 */

export interface ShadowAnchor {
  x: number;
  y: number;
  z: number;
}

/**
 * @param x,z Position au sol à couvrir (y = 0).
 * @param lightOffset Vecteur cible → lumière (seule sa direction compte).
 * @param texel      Taille monde d'un texel : (right - left) / mapSize.
 */
export function snapShadowAnchor(
  x: number,
  z: number,
  lightOffset: Readonly<ShadowAnchor>,
  texel: number
): ShadowAnchor {
  const len = Math.hypot(lightOffset.x, lightOffset.y, lightOffset.z);
  if (!(len > 0) || !(texel > 0) || !Number.isFinite(x) || !Number.isFinite(z)) return { x, y: 0, z };
  // Axe avant (Z de la caméra d'ombre) = direction cible → lumière.
  const fx = lightOffset.x / len;
  const fy = lightOffset.y / len;
  const fz = lightOffset.z / len;
  // Droite = up × avant = (fz, 0, -fx). Zénith exact : axe X par défaut.
  let rx = fz;
  let rz = -fx;
  const rl = Math.hypot(rx, rz);
  if (rl < 1e-6) {
    rx = 1;
    rz = 0;
  } else {
    rx /= rl;
    rz /= rl;
  }
  // Haut = avant × droite (ry = 0).
  const ux = fy * rz;
  const uy = fz * rx - fx * rz;
  const uz = -fy * rx;
  const u = x * rx + z * rz;
  const v = x * ux + z * uz;
  const w = x * fx + z * fz;
  const su = Math.round(u / texel) * texel;
  const sv = Math.round(v / texel) * texel;
  return {
    x: su * rx + sv * ux + w * fx,
    y: sv * uy + w * fy,
    z: su * rz + sv * uz + w * fz,
  };
}
