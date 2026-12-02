import * as T from 'three';
import type { WeaponSpec } from './types.ts';
export function opticY(weapon:WeaponSpec){return weapon.id==='dmr'||weapon.id==='marksman'?.21:weapon.id==='pistol'||weapon.id==='revolver'?.16:.23;}
export function opticCenter(gun:T.Group,camera:T.PerspectiveCamera,weapon:WeaponSpec){
  gun.updateMatrixWorld(true);camera.updateMatrixWorld(true);return new T.Vector3(0,opticY(weapon),weapon.id==='dmr'||weapon.id==='marksman'?.075:-.019).applyMatrix4(gun.matrixWorld).project(camera);
}

export { aimFov,magnification } from './aim-optics.ts';
