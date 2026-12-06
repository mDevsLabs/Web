/**
 * Profils morphologiques, faciaux et tactiques déterministes des soldats PNJ
 * des modes classiques (module pur, sans Three.js).
 *
 * Chaque bot reçoit un gabarit (`slim` / `standard` / `broad`), une taille naturelle,
 * un visage distinctif et un équipement lisible selon son rôle (`assault`, `anchor`, `flanker`).
 */
import type { TacticalRole } from '../squad.ts';
import type { Team } from '../types.ts';
import type { BodyBuild, FaceProfile, HairStyle, HeadwearKind } from './character-anatomy.ts';

export interface SoldierProfile {
  role: TacticalRole;
  build: BodyBuild;
  heightScale: number;
  face: Omit<FaceProfile, 'headwearColor'>;
  /** Porte-plaques renforcé + collier balistique + grand sac radio (rôle `anchor`). */
  heavyArmor: boolean;
  /** Bandoulière diagonale + sac compact léger (rôle `flanker`). */
  lightRig: boolean;
  /** Antenne fouet radio sur le sac dorsal. */
  radioAntenna: boolean;
  /** Visière/lunettes tactiques sur le casque. */
  tacticalVisor: boolean;
}

const SKIN_TONES = [0xd4aa8c, 0xc4987b, 0xb18367, 0x996d53, 0x7b543f, 0xd9b399] as const;
const HAIR_COLORS = [0x221d19, 0x3b2c22, 0x5c4330, 0x191819, 0x6e5942, 0x302925] as const;
const IRIS_COLORS = [0x3b6e8c, 0x5c402d, 0x456b48, 0x3c4d63, 0x6b5336] as const;
const HAIR_STYLES: readonly HairStyle[] = ['buzz', 'crop', 'sidepart', 'pompadour', 'wavy'];
const FACIAL_HAIRS: readonly NonNullable<FaceProfile['facialHair']>[] = ['none', 'stubble', 'mustache', 'beard'];

function hashInt(seed: number): number {
  let h = (seed ^ 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function soldierProfileFor(id: number, team: Team, role: TacticalRole): SoldierProfile {
  const h = hashInt(id * 977 + team * 313 + (role === 'anchor' ? 17 : role === 'flanker' ? 53 : 91));
  const build: BodyBuild = role === 'anchor' ? 'broad' : role === 'flanker' ? 'slim' : 'standard';
  const heightBase = role === 'anchor' ? 1.02 : role === 'flanker' ? 0.96 : 0.99;
  const heightScale = Number((heightBase + ((h % 7) - 3) * 0.012).toFixed(3));

  const headwear: HeadwearKind =
    role === 'flanker'
      ? h % 3 === 0
        ? 'cap'
        : h % 3 === 1
          ? 'beanie'
          : 'helmet_open'
      : 'helmet_open';

  const facialHair = FACIAL_HAIRS[(h >>> 4) % FACIAL_HAIRS.length];
  const glasses = false;

  return {
    role,
    build,
    heightScale,
    face: {
      skinColor: SKIN_TONES[h % SKIN_TONES.length],
      hairColor: HAIR_COLORS[(h >>> 3) % HAIR_COLORS.length],
      irisColor: IRIS_COLORS[(h >>> 6) % IRIS_COLORS.length],
      hairStyle: HAIR_STYLES[(h >>> 9) % HAIR_STYLES.length],
      headwear,
      facialHair,
      glasses,
      browMood: role === 'anchor' ? 'stern' : role === 'flanker' ? 'alert' : 'neutral',
    },
    heavyArmor: role === 'anchor',
    lightRig: role === 'flanker',
    radioAntenna: role === 'anchor' || (role === 'assault' && (h >>> 11) % 2 === 0),
    tacticalVisor: role === 'anchor' || (role === 'assault' && (h >>> 12) % 2 === 0),
  };
}
