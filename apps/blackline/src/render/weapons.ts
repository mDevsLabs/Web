import type { UpgradeId } from '../progression.ts';
import type { SkinId } from '../skin-catalog.ts';
import type { WeaponSpec } from '../types.ts';
import { createPistol } from './pistol.ts';
import { createRifle } from './rifles.ts';
import { createSpecialWeapon } from './special-weapons.ts';
import {
  createBurstBullpup,
  createCarbine,
  createKnife,
  createLauncher,
  createMarksman,
  createPdw,
  createRevolver,
} from './weapons-heavy.ts';

export function createWeapon(
  w: WeaponSpec,
  firstPerson = false,
  skin: SkinId = 'factory',
  equipped: UpgradeId[] = []
) {
  switch (w.id) {
    case 'pistol':
      return createPistol(w, firstPerson, skin, equipped);
    case 'shotgun':
    case 'lmg':
      return createSpecialWeapon(w, firstPerson, skin, equipped);
    case 'carbine':
      return createCarbine(w, firstPerson, skin, equipped);
    case 'marksman':
      return createMarksman(w, firstPerson, skin, equipped);
    case 'burst':
      return createBurstBullpup(w, firstPerson, skin, equipped);
    case 'pdw':
      return createPdw(w, firstPerson, skin, equipped);
    case 'revolver':
      return createRevolver(w, firstPerson, skin, equipped);
    case 'launcher':
      return createLauncher(w, firstPerson, skin, equipped);
    case 'knife':
      return createKnife(w, firstPerson, skin, equipped);
    default:
      return createRifle(w, firstPerson, skin, equipped);
  }
}
