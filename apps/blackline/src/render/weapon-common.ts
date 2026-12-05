import * as T from 'three';

/** Lentille optique traitée antireflet haute transparence (sans voiler la visée). */
export const opticGlass = new T.MeshPhysicalMaterial({
  color: 0x9fdde8,
  transparent: true,
  opacity: 0.18,
  roughness: 0.035,
  metalness: 0.12,
  clearcoat: 1,
  clearcoatRoughness: 0.03,
  envMapIntensity: 1.35,
  ior: 1.52,
  depthWrite: false,
  side: T.DoubleSide,
});

/** Point rouge holographique émissif au cœur du viseur réflexe. */
export const redDotMat = new T.MeshBasicMaterial({
  color: 0xff3b30,
  transparent: true,
  opacity: 0.92,
  depthWrite: false,
});
