export type CarVariant =
  | 'sedan'
  | 'suv'
  | 'van'
  | 'patrol'
  | 'motorcycle'
  | 'truck'
  | 'bus'
  | 'ambulance'
  | 'utility';

/** Encombrement physique exact (repère local X=largeur, Z=longueur, Y=hauteur) partagé entre rendu et collisions. */
export function vehicleFootprint(variant: CarVariant): { width: number; length: number; height: number } {
  switch (variant) {
    case 'motorcycle':
      return { width: 0.9, length: 2.18, height: 1.18 };
    case 'truck':
      return { width: 2.48, length: 7.4, height: 3.15 };
    case 'bus':
      return { width: 2.52, length: 9.8, height: 3.12 };
    case 'ambulance':
      return { width: 2.18, length: 5.2, height: 2.45 };
    case 'utility':
      return { width: 2.12, length: 4.9, height: 2.25 };
    case 'van':
      return { width: 2.08, length: 4.65, height: 2.18 };
    case 'suv':
      return { width: 2.02, length: 4.45, height: 1.82 };
    case 'patrol':
      return { width: 1.98, length: 4.35, height: 1.58 };
    default:
      return { width: 1.96, length: 4.3, height: 1.52 };
  }
}
