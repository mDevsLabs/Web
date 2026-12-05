/**
 * ============================================================================
 * INFRASTRUCTURE 3D DU RÉSEAU MÉTRO 100 % SOUTERRAIN (STATIONS, MEZZANINES,
 * PORTES PALIÈRES AUTOMATIQUES, ESCALATORS ANIMÉS & PANNEAUX LED SIEL)
 * ============================================================================
 *
 * Construit toute l'infrastructure souterraine de M1 / M2 / M3 :
 *  - Tubes de tunnels fermés à 360° (radier, piédroits, voûte opaque, balisage jaune),
 *    voies ferrées 1,435 m sur ballast/traverses HD + 3e rail jaune ;
 *  - Stations souterraines 100 % étanches (zéro ciel ou vide visible sous la ville) :
 *      • Dalle pleine, quais granit, bandes podotactiles, murs carrelés `metro_tile`,
 *        plafond voûté opaque + double rampe LED ;
 *      • Portes palières vitrées automatiques (PSD) synchronisées avec chaque rame ;
 *      • Salle mezzanine (-4,2 m) avec 2 à 4 bouches d'accès vitrées en surface ;
 *      • Cages d'escaliers fermées avec marches granit douces (~23°) ET double escalator
 *        mécanique aux marches animées en continu ;
 *      • Couloirs de correspondance piétons + accès directs aux 3 ateliers souterrains ;
 *      • Panneaux LED SIEL temps réel mis à jour par `MetroSystem`.
 */

import * as T from 'three';
import { Batch } from '../render/primitives.ts';
import type { Box } from '../types.ts';
import { METRO_ENTRANCE_OPENING_HALF } from './metro-entrance-siting.ts';
import {
  METRO_DEPOT_STATION_ENDS,
  METRO_HALL_LENGTH,
  METRO_LINES,
  METRO_MEZZANINE_Y,
  METRO_PLATFORM_HEIGHT,
  METRO_PLATFORM_WIDTH,
  METRO_PSD_OFFSET,
  METRO_TRACK_SPACING,
  type MetroCorridorSpec,
  type MetroDepotSpec,
  type MetroEntranceSpec,
  type MetroLineId,
  type MetroNetworkData,
  type MetroPsdWallSpec,
  type MetroStairFlightSpec,
  type MetroStationSpec,
} from './metro-layout.ts';
import type { RailSwitchRuntimeState } from './rail-interlocking.ts';
import { RAIL_TOP_Y, TRACK_GAUGE, type TramDirection, type TramTrack } from './tram-layout.ts';
import { transitSurface } from './transit-surfaces.ts';

interface MetroSwitchRig {
  bladeLeft: T.Group;
  bladeRight: T.Group;
  divergeSign: 1 | -1;
  primaryLampMat: T.MeshStandardMaterial;
  secondaryLampMat: T.MeshStandardMaterial;
  lockLampMat: T.MeshStandardMaterial;
}

interface PsdWallRig {
  spec: MetroPsdWallSpec;
  /** Paires de vantaux coulissants [gauche, droite] avec leur position fermée le long de l'axe quai. */
  leaves: { left: T.Mesh; right: T.Mesh; centerLocal: number }[];
  statusMat: T.MeshStandardMaterial;
  openProgress: number;
}

interface EscalatorAnimRig {
  flight: MetroStairFlightSpec;
  /** Marches mobiles [descente, montée] translatées en boucle le long de la pente. */
  downSteps: { mesh: T.Mesh; phaseOffset: number }[];
  upSteps: { mesh: T.Mesh; phaseOffset: number }[];
}

interface SielDisplayRig {
  station: MetroStationSpec;
  direction: TramDirection;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: T.CanvasTexture;
  lastText: string;
}

/** Rectangle porteur du radier d'un tunnel métro (repère monde, orientation Y). */
export interface MetroTunnelFloorRect {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
}

function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ownedTex: T.Texture[]
): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  ownedTex.push(tex);
  return tex;
}

export class MetroInfrastructure {
  readonly root = new T.Group();
  /** Parois et extrémités des tunnels, exposées aux collisions dynamiques du jeu. */
  readonly colliders: Box[] = [];
  /** Radiers exacts des tunnels : évite la chute au niveau -15 m hors station. */
  readonly tunnelFloors: MetroTunnelFloorRect[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private readonly ownedTex: T.Texture[] = [];
  private readonly switchRigs: MetroSwitchRig[] = [];
  private readonly psdRigs: PsdWallRig[] = [];
  private readonly escalatorRigs: EscalatorAnimRig[] = [];
  private readonly sielRigs: SielDisplayRig[] = [];
  private readonly stationLights: T.PointLight[] = [];
  private escalatorClock = 0;
  private sielTimer = 0;

  constructor(private readonly network: MetroNetworkData) {
    this.root.name = 'metro-infrastructure';
    this.buildAll();
    // Pool mobile de 4 lumières souterraines localisées (2 quais + 1 mezzanine + 1 escalier/dépôt)
    for (let i = 0; i < 4; i++) {
      const l = new T.PointLight(i === 2 ? 0xdff2ff : 0xfff1d6, 0, 38, 1.5);
      this.stationLights.push(l);
      this.root.add(l);
    }
  }

  /**
   * Hauteur du radier d'un tunnel sous les pieds du joueur, ou `null` hors emprise.
   * La bande verticale empêche de capturer un piéton qui marche au-dessus du tunnel.
   */
  floorAt(x: number, z: number, feetY?: number): number | null {
    if (feetY === undefined) return null;
    let best: number | null = null;
    for (const f of this.tunnelFloors) {
      if (feetY < f.y - 1.1 || feetY > f.y + 2.6) continue;
      const cos = Math.cos(f.yaw);
      const sin = Math.sin(f.yaw);
      const dx = x - f.x;
      const dz = z - f.z;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) <= f.w * 0.5 && Math.abs(lz) <= f.d * 0.5) {
        if (best === null || f.y > best) best = f.y;
      }
    }
    return best;
  }

  getColliders(): Box[] {
    return this.colliders;
  }

  private geo<G extends T.BufferGeometry>(g: G): G {
    this.ownedGeos.push(g);
    return g;
  }

  private mat<M extends T.Material>(m: M): M {
    this.ownedMats.push(m);
    return m;
  }

  private buildAll(): void {
    const batch = new Batch();

    // ── MATÉRIAUX HD PARTAGÉS ──
    const ballastTex = transitSurface('ballast', this.ownedTex);
    if (ballastTex) ballastTex.repeat.set(1.5, 4);
    const sleeperTex = transitSurface('sleeper', this.ownedTex);
    const tileTex = transitSurface('metro_tile', this.ownedTex);
    if (tileTex) tileTex.repeat.set(6, 2.5);
    const graniteTex = transitSurface('granite', this.ownedTex);
    if (graniteTex) graniteTex.repeat.set(5, 2);
    const tactileTex = transitSurface('tactile', this.ownedTex);
    if (tactileTex) tactileTex.repeat.set(16, 1);

    const ballastMat = this.mat(
      new T.MeshStandardMaterial({ color: 0x6c6a66, ...(ballastTex ? { map: ballastTex } : {}), roughness: 0.96, metalness: 0.04 })
    );
    const sleeperMat = this.mat(
      new T.MeshStandardMaterial({ color: 0x614d3d, ...(sleeperTex ? { map: sleeperTex } : {}), roughness: 0.88, metalness: 0.06 })
    );
    const steelRailMat = this.mat(new T.MeshStandardMaterial({ color: 0xb7c2cc, metalness: 0.86, roughness: 0.24 }));
    const thirdRailMat = this.mat(new T.MeshStandardMaterial({ color: 0xf4c430, metalness: 0.52, roughness: 0.36 }));
    const tileWallMat = this.mat(
      new T.MeshStandardMaterial({ color: 0xe6edf2, ...(tileTex ? { map: tileTex } : {}), roughness: 0.34, metalness: 0.08 })
    );
    const graniteMat = this.mat(
      new T.MeshStandardMaterial({ color: 0x9aa4ac, ...(graniteTex ? { map: graniteTex } : {}), roughness: 0.68, metalness: 0.08 })
    );
    const tactileMat = this.mat(
      new T.MeshStandardMaterial({ color: 0xf5cc2e, ...(tactileTex ? { map: tactileTex } : {}), roughness: 0.56, metalness: 0.04 })
    );
    const tunnelConcreteMat = this.mat(new T.MeshStandardMaterial({ color: 0x262d35, roughness: 0.92, metalness: 0.06 }));
    const darkFloorMat = this.mat(new T.MeshStandardMaterial({ color: 0x2e353d, roughness: 0.88, metalness: 0.06 }));
    const darkSteelMat = this.mat(new T.MeshStandardMaterial({ color: 0x1f2730, metalness: 0.72, roughness: 0.34 }));
    const brushedSteelMat = this.mat(new T.MeshStandardMaterial({ color: 0x8e9aa4, metalness: 0.8, roughness: 0.28 }));
    const escalatorStepMat = this.mat(new T.MeshStandardMaterial({ color: 0x454f59, metalness: 0.62, roughness: 0.42 }));
    const yellowSafetyMat = this.mat(new T.MeshStandardMaterial({ color: 0xf5c42e, roughness: 0.45, metalness: 0.12 }));
    const woodMat = this.mat(new T.MeshStandardMaterial({ color: 0x996b45, roughness: 0.7 }));
    const glassMat = this.mat(
      new T.MeshPhysicalMaterial({
        color: 0x9cd4eb,
        roughness: 0.1,
        metalness: 0.14,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      })
    );
    const psdGlassMat = this.mat(
      new T.MeshPhysicalMaterial({
        color: 0xb6e3f5,
        roughness: 0.08,
        metalness: 0.18,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      })
    );
    const ledCeilingMat = this.mat(
      new T.MeshStandardMaterial({ color: 0xfff8ea, emissive: 0xffecc9, emissiveIntensity: 2.3, roughness: 0.2 })
    );
    const tunnelBeaconMat = this.mat(
      new T.MeshStandardMaterial({ color: 0xffe49e, emissive: 0xffc857, emissiveIntensity: 1.9, roughness: 0.25 })
    );

    const lineAccentMats: Record<MetroLineId, T.MeshStandardMaterial> = {
      M1: this.mat(new T.MeshStandardMaterial({ color: METRO_LINES.M1.colorNum, roughness: 0.35, metalness: 0.25 })),
      M2: this.mat(new T.MeshStandardMaterial({ color: METRO_LINES.M2.colorNum, roughness: 0.35, metalness: 0.25 })),
      M3: this.mat(new T.MeshStandardMaterial({ color: METRO_LINES.M3.colorNum, roughness: 0.35, metalness: 0.25 })),
    };

    const mats = {
      tileWallMat,
      graniteMat,
      tactileMat,
      darkFloorMat,
      tunnelConcreteMat,
      darkSteelMat,
      brushedSteelMat,
      escalatorStepMat,
      yellowSafetyMat,
      woodMat,
      glassMat,
      psdGlassMat,
      ledCeilingMat,
    };

    // ── 1. VOIES FERRÉES, BALLAST, TRAVERSES, 3E RAIL & TUNNELS FERMÉS 360° ──
    const halfGauge = TRACK_GAUGE * 0.5;
    const renderMetroTrack = (track: TramTrack, isOutbound: boolean) => {
      const pts = track.points;
      let sleeperDist = 0;
      let beaconDist = 0;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const hLen = Math.hypot(dx, dz);
        if (hLen < 0.2) continue;

        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const yaw = Math.atan2(dx, dz);
        const pitch = Math.atan2(dy, hLen);
        const segLen = Math.hypot(hLen, dy) + 0.16;

        const segGrp = new T.Group();
        segGrp.position.set(mx, my, mz);
        segGrp.rotation.order = 'YXZ';
        segGrp.rotation.set(-pitch, yaw, 0);

        const bed = new T.Mesh(this.geo(new T.BoxGeometry(2.7, 0.16, segLen)), ballastMat);
        bed.position.set(0, -0.07, 0);
        segGrp.add(bed);

        for (const side of [-1, 1] as const) {
          const r = new T.Mesh(this.geo(new T.BoxGeometry(0.075, 0.045, segLen)), steelRailMat);
          r.position.set(side * halfGauge, RAIL_TOP_Y - 0.02, 0);
          segGrp.add(r);
        }
        const thirdR = new T.Mesh(this.geo(new T.BoxGeometry(0.08, 0.1, segLen)), thirdRailMat);
        thirdR.position.set(halfGauge + 0.34, 0.11, 0);
        segGrp.add(thirdR);

        sleeperDist += hLen;
        if (sleeperDist >= 1.25) {
          sleeperDist = 0;
          const sl = new T.Mesh(this.geo(new T.BoxGeometry(2.35, 0.04, 0.24)), sleeperMat);
          sl.position.set(0, 0.015, 0);
          segGrp.add(sl);
        }

        // Tube de tunnel fermé à 360° (radier + 2 piédroits + plafond opaque) hors stations.
        // Il est prolongé jusqu'aux cavernes de dépôt (qui l'englobent) afin de combler le
        // raccord station↔dépôt : sous le Grand Lac Boréal (terminus M2), la suppression du
        // tunnel à proximité du dépôt laissait un tronçon ouvert où la nappe était visible
        // depuis la cabine de pilotage.
        if (isOutbound && !track.mergeInto) {
          const nearStation = this.network.allStations.some((st) => {
            const stHalf = (st.y < -11.5 ? 60 : METRO_HALL_LENGTH) * 0.5 + 1.0;
            return Math.hypot(st.x - mx, st.z - mz) < stHalf && Math.abs(st.y - my) < 2.2;
          });
          // Ne jamais murer un appareil de voie : le tube s'interrompt autour des aiguillages
          // (les deux voies se rejoignent ou divergent, une paroi latérale serait traversante).
          const nearSwitch = this.network.switches.some(
            (sw) => Math.hypot(sw.x - mx, sw.z - mz) < 24 && Math.abs(sw.y - my) < 3
          );
          // Dans les dépôts, les piédroits sombres du tube traversaient les rames garées (mur noir
          // devant la cabine, colliders solides bloquant l'accès conducteur). La caverne du dépôt
          // fournit déjà murs et plafond : on n'y garde que le radier.
          const insideDepot = this.network.allDepots.some(
            (dp) => Math.abs(mx - dp.x) <= dp.w * 0.5 && Math.abs(mz - dp.z) <= dp.d * 0.5 && Math.abs(my - dp.y) < 3
          );
          if (!nearStation) {
            // Tube centré ENTRE les deux voies : la voie inbound est à +METRO_TRACK_SPACING.
            // L'ancien profil était construit du mauvais côté (parois -5,65/+1,85), laissant
            // la voie retour hors du tunnel et la nappe du lac visible depuis la cabine.
            const wallH = 4.9;
            const spanW = METRO_TRACK_SPACING + 4.2;
            const tunnelCenter = METRO_TRACK_SPACING * 0.5;
            const cosYaw = Math.cos(yaw);
            const sinYaw = Math.sin(yaw);
            const toWorld = (localX: number) => ({
              x: mx + cosYaw * localX,
              z: mz - sinYaw * localX,
            });

            // Les parois et la voûte s'interrompent autour des aiguillages, mais le RADIER
            // doit rester continu : sinon `floorAt` renvoie null et le joueur remonte au sol.
            if (!nearSwitch && !insideDepot) {
              const wallGeo = this.geo(new T.BoxGeometry(0.55, wallH, segLen + 0.16));
              const leftW = new T.Mesh(wallGeo, tunnelConcreteMat);
              leftW.position.set(-1.85, wallH * 0.5 - 0.2, 0);
              const rightW = new T.Mesh(wallGeo, tunnelConcreteMat);
              rightW.position.set(METRO_TRACK_SPACING + 1.85, wallH * 0.5 - 0.2, 0);
              const roofM = new T.Mesh(this.geo(new T.BoxGeometry(spanW, 0.5, segLen + 0.16)), tunnelConcreteMat);
              roofM.position.set(tunnelCenter, wallH - 0.2, 0);
              segGrp.add(leftW, rightW, roofM);

              // Colliders monde des deux piédroits : ils étaient purement visuels, donc
              // le joueur pouvait traverser le mur et sortir du tunnel sous le lac.
              for (const localX of [-1.85, METRO_TRACK_SPACING + 1.85]) {
                const p = toWorld(localX);
                this.colliders.push({
                  x: p.x,
                  y: my - 0.2,
                  z: p.z,
                  w: 0.55,
                  d: segLen + 0.16,
                  h: wallH,
                  rotY: yaw,
                  obb: true,
                  solid: true,
                });
              }
            }

            const floorM = new T.Mesh(this.geo(new T.BoxGeometry(spanW, 0.4, segLen + 0.16)), darkFloorMat);
            floorM.position.set(tunnelCenter, -0.32, 0);
            segGrp.add(floorM);
            const floorCenter = toWorld(tunnelCenter);
            this.tunnelFloors.push({
              x: floorCenter.x,
              y: my - 0.12,
              z: floorCenter.z,
              yaw,
              w: spanW,
              d: segLen + 0.16,
            });

            beaconDist += hLen;
            if (beaconDist >= 20) {
              beaconDist = 0;
              const lamp = new T.Mesh(this.geo(new T.BoxGeometry(1.8, 0.08, 0.45)), tunnelBeaconMat);
              lamp.position.set(tunnelCenter, wallH - 0.52, 0);
              segGrp.add(lamp);
            }
          }
          // Fond de tiroir en bout de tunnel principal (ferme proprement l'extrême fond, loin des quais)
          if (i === 0 || i === pts.length - 2) {
            const endPt = i === 0 ? a : b;
            const nearAnyDepot = this.network.allDepots.some(
              (dp) => Math.abs(endPt.x - dp.x) <= dp.w * 0.5 + 3.0 && Math.abs(endPt.z - dp.z) <= dp.d * 0.5 + 3.0
            );
            if (!nearAnyDepot) {
              const capWall = new T.Mesh(this.geo(new T.BoxGeometry(METRO_TRACK_SPACING + 4.4, 5.1, 0.6)), tileWallMat);
              capWall.position.set(METRO_TRACK_SPACING * 0.5, 2.25, i === 0 ? -segLen * 0.5 : segLen * 0.5);
              segGrp.add(capWall);
              // Heurtoirs balisés (jaune sécurité) devant chaque voie : fin de voie lisible depuis la cabine.
              for (const trackX of [0, METRO_TRACK_SPACING]) {
                const stop = new T.Mesh(this.geo(new T.BoxGeometry(1.8, 1.1, 0.5)), yellowSafetyMat);
                stop.position.set(trackX, 0.55, capWall.position.z + (i === 0 ? 0.6 : -0.6));
                segGrp.add(stop);
              }
            }
          }
        }
        this.root.add(segGrp);
      }
    };

    for (const line of Object.values(this.network.lines)) {
      renderMetroTrack(line.outbound, true);
      renderMetroTrack(line.inbound, false);
    }
    for (const dp of this.network.allDepots) {
      for (const sd of dp.sidings) renderMetroTrack(sd.track, true);
      this.buildUndergroundDepotCavern(dp, batch, lineAccentMats[dp.lineId], mats);
    }

    // ── 2. STATIONS SOUTERRAINES ÉTANCHES, MEZZANINES, BOUCHES, ESCALATORS, PSD & SIEL ──
    for (const st of this.network.allStations) {
      this.buildMetroStation(st, batch, lineAccentMats[st.lineId], mats);
    }

    // ── 3. 4 APPAREILS DE VOIE MOTORISÉS & SIGNAUX DIRECTIONNELS ──
    const plateGeo = this.geo(new T.BoxGeometry(2.4, 0.025, 4.8));
    const bladeGeo = this.geo(new T.BoxGeometry(0.06, 0.042, 3.4));
    const mastGeo = this.geo(new T.CylinderGeometry(0.055, 0.06, 3.4, 8));
    const headGeo = this.geo(new T.BoxGeometry(0.48, 0.82, 0.22));
    const barGeo = this.geo(new T.BoxGeometry(0.07, 0.28, 0.04));
    const dotGeo = this.geo(new T.CylinderGeometry(0.07, 0.07, 0.04, 12));

    for (const sw of this.network.switches) {
      const grp = new T.Group();
      grp.position.set(sw.x, sw.y, sw.z);
      grp.rotation.y = sw.yaw;

      const plate = new T.Mesh(plateGeo, darkSteelMat);
      plate.position.set(0, 0.016, 0);
      grp.add(plate);

      const mkBlade = (xOff: number) => {
        const pivot = new T.Group();
        pivot.position.set(xOff, RAIL_TOP_Y - 0.012, -1.7);
        const mesh = new T.Mesh(bladeGeo, steelRailMat);
        mesh.position.set(0, 0, 1.7);
        pivot.add(mesh);
        grp.add(pivot);
        return pivot;
      };
      const bladeLeft = mkBlade(-halfGauge);
      const bladeRight = mkBlade(halfGauge);

      const mastX = sw.divergeSign * 2.15;
      const mast = new T.Mesh(mastGeo, darkSteelMat);
      mast.position.set(mastX, 1.7, -1.3);
      const head = new T.Mesh(headGeo, darkSteelMat);
      head.position.set(mastX, 3.15, -1.3);
      grp.add(mast, head);

      const primaryLampMat = this.mat(
        new T.MeshStandardMaterial({ color: 0xe6fff5, emissive: 0x34d399, emissiveIntensity: 3.4 })
      );
      const secondaryLampMat = this.mat(
        new T.MeshStandardMaterial({ color: 0xfff3d1, emissive: 0xf59e0b, emissiveIntensity: 0.12 })
      );
      const lockLampMat = this.mat(
        new T.MeshStandardMaterial({ color: 0xffd1d1, emissive: 0xef4444, emissiveIntensity: 0.12 })
      );
      const bar1 = new T.Mesh(barGeo, primaryLampMat);
      bar1.position.set(mastX, 3.34, -1.42);
      const bar2 = new T.Mesh(barGeo, secondaryLampMat);
      bar2.position.set(mastX, 3.06, -1.42);
      bar2.rotation.z = sw.divergeSign * 0.55;
      const lockDot = new T.Mesh(dotGeo, lockLampMat);
      lockDot.position.set(mastX, 2.82, -1.42);
      lockDot.rotation.x = Math.PI / 2;
      grp.add(bar1, bar2, lockDot);

      this.root.add(grp);
      this.switchRigs.push({
        bladeLeft,
        bladeRight,
        divergeSign: sw.divergeSign,
        primaryLampMat,
        secondaryLampMat,
        lockLampMat,
      });
    }

    batch.finish(this.root);
  }

  private buildUndergroundDepotCavern(
    dp: MetroDepotSpec,
    batch: Batch,
    accentMat: T.Material,
    mats: {
      tileWallMat: T.Material;
      darkFloorMat: T.Material;
      tunnelConcreteMat: T.Material;
      darkSteelMat: T.Material;
      ledCeilingMat: T.Material;
    }
  ): void {
    const h = 5.4;
    const alongX = dp.w >= dp.d;
    const buf0 = dp.sidings[0];
    const backSignX = buf0 && buf0.bufferX < dp.x ? -1 : 1;
    const backSignZ = buf0 && buf0.bufferZ < dp.z ? -1 : 1;

    batch.box(dp.w + 4, 0.5, dp.d + 4, dp.x, dp.y - 0.25, dp.z, mats.darkFloorMat);
    batch.box(dp.w + 4, 0.55, dp.d + 4, dp.x, dp.y + h, dp.z, mats.tunnelConcreteMat);

    if (alongX) {
      for (const side of [-1, 1] as const) {
        batch.box(dp.w + 4, h, 0.5, dp.x, dp.y + h * 0.5, dp.z + side * (dp.d * 0.5 + 1.5), mats.tileWallMat);
        batch.box(dp.w - 4, 0.1, 0.45, dp.x, dp.y + h - 0.35, dp.z + side * 2.6, mats.ledCeilingMat);
      }
      batch.box(0.5, h, dp.d + 4, dp.x + backSignX * (dp.w * 0.5 + 1.5), dp.y + h * 0.5, dp.z, mats.tileWallMat);
      batch.box(dp.w - 2, 0.35, 0.18, dp.x, dp.y + 2.8, dp.z - dp.d * 0.5 - 1.2, accentMat);
    } else {
      for (const side of [-1, 1] as const) {
        batch.box(0.5, h, dp.d + 4, dp.x + side * (dp.w * 0.5 + 1.5), dp.y + h * 0.5, dp.z, mats.tileWallMat);
        batch.box(0.45, 0.1, dp.d - 4, dp.x + side * 2.6, dp.y + h - 0.35, dp.z, mats.ledCeilingMat);
      }
      batch.box(dp.w + 4, h, 0.5, dp.x, dp.y + h * 0.5, dp.z + backSignZ * (dp.d * 0.5 + 1.5), mats.tileWallMat);
      batch.box(0.18, 0.35, dp.d - 2, dp.x - dp.w * 0.5 - 1.2, dp.y + 2.8, dp.z, accentMat);
    }

    for (const sd of dp.sidings) {
      batch.box(alongX ? 0.55 : 1.8, 1.15, alongX ? 1.8 : 0.55, sd.bufferX, sd.bufferY + 0.58, sd.bufferZ, mats.darkSteelMat);
      batch.box(alongX ? 0.6 : 1.85, 0.22, alongX ? 1.85 : 0.6, sd.bufferX, sd.bufferY + 0.92, sd.bufferZ, accentMat);
    }
  }

  private buildMetroStation(
    st: MetroStationSpec,
    batch: Batch,
    accentMat: T.Material,
    mats: {
      tileWallMat: T.Material;
      graniteMat: T.Material;
      tactileMat: T.Material;
      darkFloorMat: T.Material;
      tunnelConcreteMat: T.Material;
      darkSteelMat: T.Material;
      brushedSteelMat: T.Material;
      escalatorStepMat: T.Material;
      yellowSafetyMat: T.Material;
      woodMat: T.Material;
      glassMat: T.Material;
      psdGlassMat: T.Material;
      ledCeilingMat: T.Material;
    }
  ): void {
    const isX = st.axis === 'x';
    const isDeep = st.y < -11.5;
    const hallLen = isDeep ? 62.0 : METRO_HALL_LENGTH;
    const hallSpan = (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH) * 2 + 0.8;
    const hallH = 4.65;
    const stairEndU = isDeep ? 27.6 : 20.6;
    const stairOuterLat = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + 4.37;

    // 1. Enveloppe 100 % fermée de la salle des quais + niches latérales pour débouchés d'escaliers
    batch.box(
      isX ? hallLen + 1.6 : hallSpan + 1.2,
      0.6,
      isX ? hallSpan + 1.2 : hallLen + 1.6,
      st.x,
      st.y - 0.3,
      st.z,
      mats.darkFloorMat
    );
    const longWallStartU = -hallLen * 0.5 - 0.6;
    const longWallLen = stairEndU - longWallStartU;
    const longWallMidU = (longWallStartU + stairEndU) * 0.5;
    const nicheLen = hallLen * 0.5 - stairEndU + 0.4;
    const nicheMidU = (stairEndU + hallLen * 0.5) * 0.5;
    const nicheLatSpan = stairOuterLat - (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH - 0.1);
    const nicheLatCenter = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + nicheLatSpan * 0.5 - 0.1;

    const longWallCenterLat = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + 0.18;

    for (const side of [-1, 1] as const) {
      const wx = isX ? st.x + longWallMidU : st.x + side * longWallCenterLat;
      const wz = isX ? st.z + side * longWallCenterLat : st.z + longWallMidU;
      batch.box(isX ? longWallLen : 0.36, hallH + 0.6, isX ? 0.36 : longWallLen, wx, st.y + hallH * 0.5, wz, mats.tileWallMat);
      batch.box(
        isX ? longWallLen - 0.6 : 0.14,
        0.34,
        isX ? 0.14 : longWallLen - 0.6,
        isX ? st.x + longWallMidU : st.x + side * (longWallCenterLat - 0.18),
        st.y + METRO_PLATFORM_HEIGHT + 1.85,
        isX ? st.z + side * (longWallCenterLat - 0.18) : st.z + longWallMidU,
        accentMat
      );

      // Niche extérieure de palier bas (`u ∈ [stairEndU .. +hallLen/2]`)
      const nPlatX = isX ? st.x + nicheMidU : st.x + side * nicheLatCenter;
      const nPlatZ = isX ? st.z + side * nicheLatCenter : st.z + nicheMidU;
      batch.box(isX ? nicheLen : nicheLatSpan, METRO_PLATFORM_HEIGHT, isX ? nicheLatSpan : nicheLen, nPlatX, st.y + METRO_PLATFORM_HEIGHT * 0.5, nPlatZ, mats.graniteMat);
      batch.box(isX ? nicheLen + 0.6 : nicheLatSpan + 0.6, 0.48, isX ? nicheLatSpan + 0.6 : nicheLen + 0.6, nPlatX, st.y + hallH, nPlatZ, mats.tunnelConcreteMat);
      batch.box(
        isX ? nicheLen + 0.6 : 0.46,
        hallH + 0.4,
        isX ? 0.46 : nicheLen + 0.6,
        isX ? st.x + nicheMidU : st.x + side * (stairOuterLat + 0.22),
        st.y + hallH * 0.5,
        isX ? st.z + side * (stairOuterLat + 0.22) : st.z + nicheMidU,
        mats.tileWallMat
      );
      const backLatMid = side * (hallSpan * 0.5 + (stairOuterLat - hallSpan * 0.5) * 0.5);
      const backLatSpan = stairOuterLat - hallSpan * 0.5 + 0.6;
      batch.box(
        isX ? 0.5 : backLatSpan,
        hallH + 0.4,
        isX ? backLatSpan : 0.5,
        isX ? st.x + hallLen * 0.5 + 0.25 : st.x + backLatMid,
        st.y + hallH * 0.5,
        isX ? st.z + backLatMid : st.z + hallLen * 0.5 + 0.25,
        mats.tileWallMat
      );
    }
    // Murs de bout de station (ferment les deux extrémités des quais et encadrent les 2 portails de tunnel noirs)
    for (const endSign of [-1, 1] as const) {
      if (METRO_DEPOT_STATION_ENDS[st.id] === endSign) continue;
      for (const pl of st.platforms) {
        const ex = isX ? st.x + endSign * (hallLen * 0.5 + 0.25) : pl.x;
        const ez = isX ? pl.z : st.z + endSign * (hallLen * 0.5 + 0.25);
        batch.box(
          isX ? 0.5 : METRO_PLATFORM_WIDTH + 0.9,
          hallH + 0.4,
          isX ? METRO_PLATFORM_WIDTH + 0.9 : 0.5,
          ex,
          st.y + hallH * 0.5,
          ez,
          mats.tileWallMat
        );
      }
      // Linteau noir encadrant le haut des voies de tunnel
      batch.box(
        isX ? 0.55 : METRO_PSD_OFFSET * 2 + 0.4,
        1.1,
        isX ? METRO_PSD_OFFSET * 2 + 0.4 : 0.55,
        isX ? st.x + endSign * (hallLen * 0.5 + 0.25) : st.x,
        st.y + hallH - 0.35,
        isX ? st.z : st.z + endSign * (hallLen * 0.5 + 0.25),
        mats.tunnelConcreteMat
      );
    }

    // Plafond opaque continu sur tout le hall des quais (`±7,62 m`, hors niches extérieures des escaliers)
    batch.box(
      isX ? hallLen + 0.6 : hallSpan + 1.2,
      0.48,
      isX ? hallSpan + 1.2 : hallLen + 0.6,
      st.x,
      st.y + hallH,
      st.z,
      mats.tunnelConcreteMat
    );
    // Double rampe LED sur toute la longueur de la salle (strictement au-dessus des quais, zéro conflit avec les escaliers en poche extérieure)
    for (const side of [-1, 1] as const) {
      batch.box(
        isX ? hallLen - 4 : 0.32,
        0.08,
        isX ? 0.32 : hallLen - 4,
        isX ? st.x : st.x + side * (METRO_TRACK_SPACING * 0.5 + 2.4),
        st.y + hallH - 0.28,
        isX ? st.z + side * (METRO_TRACK_SPACING * 0.5 + 2.4) : st.z,
        mats.ledCeilingMat
      );
    }

    // 2. Quais granit + podotactile + mobilier + panneaux LED SIEL + enseignes
    for (const pl of st.platforms) {
      batch.box(pl.w, METRO_PLATFORM_HEIGHT, pl.d, pl.x, pl.y + METRO_PLATFORM_HEIGHT * 0.5, pl.z, mats.graniteMat);
      const edgeShift = METRO_PLATFORM_WIDTH * 0.5 - 0.32;
      batch.box(
        isX ? hallLen - 0.6 : 0.34,
        0.02,
        isX ? 0.34 : hallLen - 0.6,
        pl.x + pl.faceX * edgeShift,
        pl.y + METRO_PLATFORM_HEIGHT + 0.012,
        pl.z + pl.faceZ * edgeShift,
        mats.tactileMat
      );

      // Corbeilles + distributeur de titres côté mur
      const backShift = -(METRO_PLATFORM_WIDTH * 0.5 - 0.48);
      for (const off of [-14.5, 4.5]) {
        const bx = pl.x + pl.faceX * backShift + (isX ? off : 0);
        const bz = pl.z + pl.faceZ * backShift + (isX ? 0 : off);
        batch.cylinder(0.2, 0.78, bx, pl.y + METRO_PLATFORM_HEIGHT + 0.39, bz, mats.darkSteelMat, 0, 0, 8);
      }

      // Enseigne lumineuse de station sur le mur de quai
      const signTex = makeCanvasTex(
        384,
        84,
        (ctx, w, h) => {
          ctx.fillStyle = '#0d141b';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = METRO_LINES[st.lineId].colorHex;
          ctx.fillRect(0, 0, 76, h);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 38px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(st.lineId, 38, h / 2 + 1);
          ctx.textAlign = 'left';
          ctx.font = 'bold 23px sans-serif';
          ctx.fillText(st.shortName.slice(0, 16), 90, 34);
          ctx.font = '14px monospace';
          ctx.fillStyle = '#a6e3ff';
          ctx.fillText(st.lines.length > 1 ? `CORR. ${st.lines.join(' · ')}` : 'MÉTRO BLACKOWL', 90, 62);
        },
        this.ownedTex
      );
      const signMat = this.mat(
        new T.MeshStandardMaterial({
          color: 0xffffff,
          ...(signTex ? { map: signTex, emissiveMap: signTex } : {}),
          emissive: 0xffffff,
          emissiveIntensity: 0.95,
        })
      );
      const wallShift = -(METRO_PLATFORM_WIDTH * 0.5 - 0.16);
      for (const off of [-8.0, 2.0]) {
        const signMesh = new T.Mesh(this.geo(new T.PlaneGeometry(3.8, 0.84)), signMat);
        signMesh.position.set(
          pl.x + pl.faceX * wallShift + (isX ? off : 0),
          pl.y + METRO_PLATFORM_HEIGHT + 2.45,
          pl.z + pl.faceZ * wallShift + (isX ? 0 : off)
        );
        signMesh.rotation.y = Math.atan2(pl.faceX, pl.faceZ);
        this.root.add(signMesh);
      }

      // Panneau LED SIEL temps réel suspendu au-dessus du quai
      this.createSielDisplay(st, pl.direction, pl.x + (isX ? -2.0 : 0), pl.y + METRO_PLATFORM_HEIGHT + 3.05, pl.z + (isX ? 0 : -2.0), isX ? Math.PI / 2 : 0, mats.darkSteelMat);
    }

    // 3. Bancs publics assisables alignés sur `st.benches`
    for (const bn of st.benches) {
      const yaw = bn.rotY;
      batch.box(2.2, 0.08, 0.5, bn.x, bn.y + 0.46, bn.z, mats.woodMat, yaw);
      batch.box(2.2, 0.34, 0.07, bn.x - Math.sin(yaw) * 0.21, bn.y + 0.72, bn.z - Math.cos(yaw) * 0.21, mats.woodMat, yaw);
      batch.box(1.9, 0.42, 0.38, bn.x, bn.y + 0.21, bn.z, mats.darkSteelMat, yaw);
    }

    // 4. Portes palières vitrées automatiques (PSD) animées sur chaque quai
    for (const psd of st.psdWalls) {
      this.buildPsdWall(psd, batch, accentMat, mats.brushedSteelMat, mats.psdGlassMat);
    }

    // 5. Salle Mezzanine intermédiaire (-4,2 m) + 2 à 4 bouches d'accès indépendantes en surface
    if (st.hasMezzanine) {
      this.buildMezzanineAndEntrances(st, batch, accentMat, mats);
    }

    // 6. Volées d'escaliers internes (Mezzanine → Quais) + escalators animés
    for (const fl of st.internalFlights) {
      this.buildStairFlightVisual(fl, batch, accentMat, mats, false);
    }

    // 7. Couloirs souterrains (correspondances & accès dépôts conducteurs)
    for (const cor of st.corridors) {
      this.buildCorridorVisual(cor, batch, accentMat, mats);
    }
  }

  private createSielDisplay(
    station: MetroStationSpec,
    direction: TramDirection,
    x: number,
    y: number,
    z: number,
    rotY: number,
    frameMat: T.Material
  ): void {
    const grp = new T.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    const housing = new T.Mesh(this.geo(new T.BoxGeometry(2.5, 0.72, 0.18)), frameMat);
    grp.add(housing);

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const tex = new T.CanvasTexture(canvas);
        tex.colorSpace = T.SRGBColorSpace;
        this.ownedTex.push(tex);
        const screenMat = this.mat(
          new T.MeshStandardMaterial({
            color: 0xffffff,
            map: tex,
            emissiveMap: tex,
            emissive: 0xffffff,
            emissiveIntensity: 1.15,
            roughness: 0.2,
          })
        );
        const front = new T.Mesh(this.geo(new T.PlaneGeometry(2.36, 0.62)), screenMat);
        front.position.z = 0.095;
        const back = new T.Mesh(this.geo(new T.PlaneGeometry(2.36, 0.62)), screenMat);
        back.position.z = -0.095;
        back.rotation.y = Math.PI;
        grp.add(front, back);
        this.sielRigs.push({ station, direction, canvas, ctx, texture: tex, lastText: '' });
      }
    }
    this.root.add(grp);
  }

  private buildPsdWall(
    psd: MetroPsdWallSpec,
    batch: Batch,
    accentMat: T.Material,
    frameMat: T.Material,
    glassMat: T.Material
  ): void {
    const isX = psd.axis === 'x';
    const psdH = 2.35;
    const doorHalf = 1.05;

    // Bandeau supérieur continu portant la couleur de ligne et le rail des vantaux
    batch.box(
      isX ? psd.length : 0.22,
      0.26,
      isX ? 0.22 : psd.length,
      psd.x,
      psd.y + psdH + 0.1,
      psd.z,
      frameMat
    );
    batch.box(
      isX ? psd.length - 0.2 : 0.25,
      0.1,
      isX ? 0.25 : psd.length - 0.2,
      psd.x,
      psd.y + psdH + 0.12,
      psd.z,
      accentMat
    );

    // Panneaux vitrés fixes entre les 6 baies
    const gaps = psd.doorCentersLocal.map((c) => [c - doorHalf, c + doorHalf] as const);
    let cursor = -psd.length * 0.5;
    for (const [g0, g1] of gaps) {
      if (g0 - cursor > 0.15) {
        const segLen = g0 - cursor;
        const segMid = (cursor + g0) * 0.5;
        const sx = isX ? psd.x + segMid : psd.x;
        const sz = isX ? psd.z : psd.z + segMid;
        batch.box(isX ? segLen : 0.08, psdH, isX ? 0.08 : segLen, sx, psd.y + psdH * 0.5, sz, glassMat);
        // Montants acier
        batch.box(0.1, psdH, 0.14, isX ? psd.x + g0 : psd.x, psd.y + psdH * 0.5, isX ? psd.z : psd.z + g0, frameMat);
        batch.box(0.1, psdH, 0.14, isX ? psd.x + g1 : psd.x, psd.y + psdH * 0.5, isX ? psd.z : psd.z + g1, frameMat);
      }
      cursor = g1;
    }
    if (psd.length * 0.5 - cursor > 0.15) {
      const segLen = psd.length * 0.5 - cursor;
      const segMid = (cursor + psd.length * 0.5) * 0.5;
      batch.box(
        isX ? segLen : 0.08,
        psdH,
        isX ? 0.08 : segLen,
        isX ? psd.x + segMid : psd.x,
        psd.y + psdH * 0.5,
        isX ? psd.z : psd.z + segMid,
        glassMat
      );
    }

    // 6 paires de vantaux coulissants animés + voyant lumineux d'ouverture
    const statusMat = this.mat(
      new T.MeshStandardMaterial({ color: 0xffd5d5, emissive: 0xef4444, emissiveIntensity: 2.2 })
    );
    const leafGeo = this.geo(new T.BoxGeometry(isX ? doorHalf - 0.04 : 0.06, psdH - 0.12, isX ? 0.06 : doorHalf - 0.04));
    const lampGeo = this.geo(new T.BoxGeometry(isX ? 0.42 : 0.18, 0.09, isX ? 0.18 : 0.42));
    const leaves: PsdWallRig['leaves'] = [];

    for (const c of psd.doorCentersLocal) {
      const left = new T.Mesh(leafGeo, glassMat);
      const right = new T.Mesh(leafGeo, glassMat);
      const halfLeaf = doorHalf * 0.5;
      left.position.set(
        isX ? psd.x + c - halfLeaf : psd.x,
        psd.y + psdH * 0.5,
        isX ? psd.z : psd.z + c - halfLeaf
      );
      right.position.set(
        isX ? psd.x + c + halfLeaf : psd.x,
        psd.y + psdH * 0.5,
        isX ? psd.z : psd.z + c + halfLeaf
      );
      const lamp = new T.Mesh(lampGeo, statusMat);
      lamp.position.set(isX ? psd.x + c : psd.x, psd.y + psdH + 0.26, isX ? psd.z : psd.z + c);
      this.root.add(left, right, lamp);
      leaves.push({ left, right, centerLocal: c });
    }

    this.psdRigs.push({ spec: psd, leaves, statusMat, openProgress: 0 });
  }

  private buildMezzanineAndEntrances(
    st: MetroStationSpec,
    batch: Batch,
    accentMat: T.Material,
    mats: {
      tileWallMat: T.Material;
      graniteMat: T.Material;
      darkFloorMat: T.Material;
      tunnelConcreteMat: T.Material;
      darkSteelMat: T.Material;
      brushedSteelMat: T.Material;
      escalatorStepMat: T.Material;
      yellowSafetyMat: T.Material;
      glassMat: T.Material;
      ledCeilingMat: T.Material;
    }
  ): void {
    const mY = st.mezzanineY;
    const hw = st.mezzanineHalfW;
    const hd = st.mezzanineHalfD;
    const mH = 3.55;

    // Sol plein + plafond opaque de la salle mezzanine (-4,2 m)
    batch.box(hw * 2 + 0.4, 0.38, hd * 2 + 0.4, st.x, mY - 0.19, st.z, mats.graniteMat);
    batch.box(hw * 2 + 1.0, 0.45, hd * 2 + 1.0, st.x, mY + mH, st.z, mats.tunnelConcreteMat);
    // Double rampe LED en mezzanine
    batch.box(hw * 1.4, 0.08, 0.35, st.x, mY + mH - 0.25, st.z - 3.2, mats.ledCeilingMat);
    batch.box(hw * 1.4, 0.08, 0.35, st.x, mY + mH - 0.25, st.z + 3.2, mats.ledCeilingMat);

    // Distributeurs automatiques de tickets dans les coins dégagés de la mezzanine (hors ouvertures)
    for (const sx of [-5.2, 5.2]) {
      batch.box(0.85, 1.95, 0.65, st.x + sx, mY + 0.98, st.z - hd + 1.1, mats.darkSteelMat);
      batch.box(0.88, 0.22, 0.68, st.x + sx, mY + 2.02, st.z - hd + 1.1, accentMat);
    }

    // Murs périmétriques de la mezzanine avec ouvertures exactes pour chaque bouche et descente quai
    const entranceOffsets = new Map(st.entrances.map((e) => [e.cardinal, e.offset] as const));
    const isX = st.axis === 'x';
    const hasEastPlatformStairs = isX;
    const hasSouthPlatformStairs = !isX || (st.isHub && st.id !== 'm1-apex');

    for (const card of ['N', 'S', 'E', 'W'] as const) {
      const isNS = card === 'N' || card === 'S';
      const sign = card === 'S' || card === 'E' ? 1 : -1;
      const halfSpan = isNS ? hw : hd;
      const openings: [number, number][] = [];
      const entOffset = entranceOffsets.get(card);
      if (entOffset !== undefined) {
        openings.push([entOffset - METRO_ENTRANCE_OPENING_HALF, entOffset + METRO_ENTRANCE_OPENING_HALF]);
      }
      if ((card === 'E' && hasEastPlatformStairs) || (card === 'S' && hasSouthPlatformStairs)) {
        // Ouverture EXACTE de la descente quai : ces bornes doivent rester identiques à
        // celles du collider de mezzanine (metro-layout.ts, addMezzWallSide) et à la volée
        // (lat ∈ [8,05 ; 11,25]). Un écart laissait un panneau de mur visible en travers de
        // l'escalier (0,30 m masqués) et un segment de mur traversable (0,40 m).
        openings.push([-11.35, -7.95], [7.95, 11.35]);
      }
      if (st.id === 'm1-apex' && card === 'S') openings.push([-2.7, 2.7]);
      if (st.id === 'm3-apex' && card === 'N') openings.push([-2.7, 2.7]);
      openings.sort((a, b) => a[0] - b[0]);
      let cur = -halfSpan;
      for (const [o0, o1] of openings) {
        if (o0 - cur > 0.25) {
          const len = o0 - cur;
          const mid = (cur + o0) * 0.5;
          batch.box(
            isNS ? len : 0.42,
            mH,
            isNS ? 0.42 : len,
            isNS ? st.x + mid : st.x + sign * (hw + 0.15),
            mY + mH * 0.5,
            isNS ? st.z + sign * (hd + 0.15) : st.z + mid,
            mats.tileWallMat
          );
        }
        cur = Math.max(cur, o1);
      }
      if (halfSpan - cur > 0.25) {
        const len = halfSpan - cur;
        const mid = (cur + halfSpan) * 0.5;
        batch.box(
          isNS ? len : 0.42,
          mH,
          isNS ? 0.42 : len,
          isNS ? st.x + mid : st.x + sign * (hw + 0.15),
          mY + mH * 0.5,
          isNS ? st.z + sign * (hd + 0.15) : st.z + mid,
          mats.tileWallMat
        );
      }
    }

    // Construction de chacune des 2 à 4 bouches d'accès indépendantes en surface
    for (const ent of st.entrances) {
      this.buildSurfaceEntrance(st, ent, batch, accentMat, mats);
    }
  }

  private buildSurfaceEntrance(
    st: MetroStationSpec,
    ent: MetroEntranceSpec,
    batch: Batch,
    accentMat: T.Material,
    mats: {
      tileWallMat: T.Material;
      graniteMat: T.Material;
      darkFloorMat: T.Material;
      tunnelConcreteMat: T.Material;
      darkSteelMat: T.Material;
      brushedSteelMat: T.Material;
      escalatorStepMat: T.Material;
      yellowSafetyMat: T.Material;
      glassMat: T.Material;
      ledCeilingMat: T.Material;
    }
  ): void {
    const pY = ent.y;
    const alongX = Math.abs(ent.dirX) > 0.5;
    const c = ent.cutout;

    // 1. Volée d'escalier doux + double escalator dans une cage 100 % fermée
    this.buildStairFlightVisual(ent.flight, batch, accentMat, mats, true);

    // 2. Édicule vitré moderne au sommet de la trémie (couvre la moitié basse + garde-corps 3 côtés laissant l'entrée ouverte)
    const canAcross = Math.min(5.4, ent.flight.width + 0.6); // édicule ajusté aux volées étroites
    const canW = alongX ? 4.6 : canAcross;
    const canD = alongX ? canAcross : 4.6;
    const canX = c.x + ent.dirX * (c.w * 0.22);
    const canZ = c.z + ent.dirZ * (c.d * 0.22);
    batch.box(canW, 0.16, canD, canX, pY + 3.15, canZ, mats.darkSteelMat);
    batch.box(canW - 0.3, 0.08, canD - 0.3, canX, pY + 3.25, canZ, mats.glassMat);
    batch.box(canW + 0.12, 0.2, canD + 0.12, canX, pY + 3.0, canZ, accentMat);
    for (const ox of [-canW * 0.44, canW * 0.44]) {
      for (const oz of [-canD * 0.44, canD * 0.44]) {
        batch.box(0.14, 3.05, 0.14, canX + ox, pY + 1.52, canZ + oz, mats.darkSteelMat);
      }
    }

    // Garde-corps latéraux + fond de trémie (3 côtés fermés, côté arrivée piétonne totalement ouvert !)
    const rx = -ent.dirZ;
    const rz = ent.dirX;
    const railLen = alongX ? c.w : c.d;
    const railLat = ent.flight.width * 0.5 + 0.12; // 2,52 m pour la volée standard de 4,8 m
    for (const side of [-1, 1] as const) {
      batch.box(
        alongX ? railLen : 0.14,
        1.05,
        alongX ? 0.14 : railLen,
        c.x + rx * side * railLat,
        pY + 0.52,
        c.z + rz * side * railLat,
        mats.darkSteelMat
      );
      batch.box(
        alongX ? railLen - 0.1 : 0.05,
        0.85,
        alongX ? 0.05 : railLen - 0.1,
        c.x + rx * side * railLat,
        pY + 0.48,
        c.z + rz * side * railLat,
        mats.glassMat
      );
    }
    // Garde-corps arrière côté descente (empêche de tomber dans la trémie par le côté mezzanine)
    const backX = c.x + ent.dirX * (railLen * 0.5);
    const backZ = c.z + ent.dirZ * (railLen * 0.5);
    batch.box(alongX ? 0.14 : railLat * 2 + 0.06, 1.08, alongX ? railLat * 2 + 0.06 : 0.14, backX, pY + 0.54, backZ, mats.darkSteelMat);

    // 3. Totem lumineux « M » à l'entrée de la bouche
    const totemTex = makeCanvasTex(
      128,
      192,
      (ctx, w, h) => {
        ctx.fillStyle = '#0e151d';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = METRO_LINES[st.lineId].colorHex;
        ctx.beginPath();
        ctx.arc(w / 2, 58, 42, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 48px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('M', w / 2, 60);
        ctx.font = 'bold 26px sans-serif';
        ctx.fillStyle = '#ffd166';
        ctx.fillText(st.lines.join('·'), w / 2, 128);
        ctx.font = 'bold 14px monospace';
        ctx.fillStyle = '#e6f0f5';
        ctx.fillText(st.shortName.slice(0, 11), w / 2, 166);
      },
      this.ownedTex
    );
    const totemMat = this.mat(
      new T.MeshStandardMaterial({
        color: 0xffffff,
        ...(totemTex ? { map: totemTex, emissiveMap: totemTex } : {}),
        emissive: 0xffffff,
        emissiveIntensity: 1.05,
      })
    );
    const tx = ent.x + rx * (railLat + 0.33);
    const tz = ent.z + rz * (railLat + 0.33);
    batch.cylinder(0.08, 4.1, tx, pY + 2.05, tz, mats.darkSteelMat, 0, 0, 8);
    const totemHead = new T.Mesh(this.geo(new T.BoxGeometry(0.9, 1.32, 0.16)), totemMat);
    totemHead.position.set(tx, pY + 3.75, tz);
    totemHead.rotation.y = Math.atan2(-ent.dirX, -ent.dirZ);
    this.root.add(totemHead);
  }

  private buildStairFlightVisual(
    fl: MetroStairFlightSpec,
    batch: Batch,
    accentMat: T.Material,
    mats: {
      tileWallMat: T.Material;
      graniteMat: T.Material;
      darkFloorMat: T.Material;
      tunnelConcreteMat: T.Material;
      darkSteelMat: T.Material;
      brushedSteelMat: T.Material;
      escalatorStepMat: T.Material;
      yellowSafetyMat: T.Material;
      ledCeilingMat: T.Material;
    },
    sealedToSurface: boolean
  ): void {
    const dx = fl.botX - fl.topX;
    const dy = fl.botY - fl.topY;
    const dz = fl.botZ - fl.topZ;
    const hLen = Math.hypot(dx, dz);
    const alongX = Math.abs(fl.dirX) > 0.5;
    const rx = -fl.dirZ;
    const rz = fl.dirX;
    const midX = (fl.topX + fl.botX) * 0.5;
    const midZ = (fl.topZ + fl.botZ) * 0.5;
    const minY = Math.min(fl.topY, fl.botY);
    const maxY = Math.max(fl.topY, fl.botY);

    // 1. Cage d'escalier 100 % fermée (parois latérales carrelées bornées au garde-corps en surface + dalle de fond)
    const wallMinY = minY - 0.35;
    const wallMaxY = sealedToSurface ? maxY + 1.05 : maxY + 3.2;
    const wallH = wallMaxY - wallMinY;
    const wallCenterY = wallMinY + wallH * 0.5;
    const sideOff = fl.width * 0.5 + 0.24;
    for (const side of [-1, 1] as const) {
      batch.box(
        alongX ? hLen : 0.48,
        wallH,
        alongX ? 0.48 : hLen,
        midX + rx * side * sideOff,
        wallCenterY,
        midZ + rz * side * sideOff,
        mats.tileWallMat
      );
    }
    // Dalle de fond opaque sous toute la volée
    const slopeLen = Math.hypot(hLen, dy) + 0.25;
    const slopePitch = Math.atan2(dy, hLen);
    const yaw = Math.atan2(fl.dirX, fl.dirZ);
    const underGrp = new T.Group();
    underGrp.position.set(midX, (fl.topY + fl.botY) * 0.5 - 0.42, midZ);
    underGrp.rotation.order = 'YXZ';
    underGrp.rotation.set(-slopePitch, yaw, 0);
    const underSlab = new T.Mesh(this.geo(new T.BoxGeometry(fl.width + 0.9, 0.45, slopeLen)), mats.darkFloorMat);
    underGrp.add(underSlab);
    // Pour les escaliers internes, ajoute un plafond incliné lumineux à +3,4 m au-dessus des marches
    if (!sealedToSurface) {
      const ceilSlab = new T.Mesh(this.geo(new T.BoxGeometry(fl.width + 0.9, 0.32, slopeLen)), mats.tunnelConcreteMat);
      ceilSlab.position.y = 3.55;
      const ledStrip = new T.Mesh(this.geo(new T.BoxGeometry(0.24, 0.06, slopeLen - 1.0)), mats.ledCeilingMat);
      ledStrip.position.y = 3.36;
      underGrp.add(ceilSlab, ledStrip);
    }
    this.root.add(underGrp);

    // 2. Côté gauche : marches granit fixes avec nez antidérapant
    const fixedW = fl.hasEscalators ? fl.width * 0.48 : fl.width;
    const fixedLat = fl.hasEscalators ? -fl.width * 0.26 : 0;
    const run = hLen / fl.steps;
    for (let k = 0; k <= fl.steps; k++) {
      const t = k / fl.steps;
      const sx = fl.topX + dx * t + rx * fixedLat;
      const sy = fl.topY + dy * t;
      const sz = fl.topZ + dz * t + rz * fixedLat;
      batch.box(
        alongX ? run + 0.06 : fixedW,
        0.24,
        alongX ? fixedW : run + 0.06,
        sx,
        sy - 0.12,
        sz,
        mats.graniteMat
      );
    }

    // 3. Côté droit : double escalator mécanique animé (voie descendante + voie montante)
    if (fl.hasEscalators) {
      const laneW = fl.width * 0.22;
      const downLat = fl.width * 0.13;
      const upLat = fl.width * 0.37;

      // Balustrades inox + mains courantes strictement contenues entre peignes haut et bas (jamais saillantes au-dessus du sol)
      const balLen = Math.max(2.0, slopeLen - 0.65);
      const railH = sealedToSurface ? 0.68 : 0.84;
      const balGrp = new T.Group();
      balGrp.position.set(midX, (fl.topY + fl.botY) * 0.5 - (sealedToSurface ? 0.06 : 0), midZ);
      balGrp.rotation.order = 'YXZ';
      balGrp.rotation.set(-slopePitch, yaw, 0);
      for (const bLat of [0.0, fl.width * 0.25, fl.width * 0.49]) {
        const rail = new T.Mesh(this.geo(new T.BoxGeometry(0.11, railH, balLen)), mats.brushedSteelMat);
        rail.position.set(-bLat, railH * 0.5, 0);
        const hand = new T.Mesh(this.geo(new T.BoxGeometry(0.14, 0.08, balLen + 0.12)), mats.darkSteelMat);
        hand.position.set(-bLat, railH + 0.02, 0);
        balGrp.add(rail, hand);
      }
      // Flèche lumineuse couleur ligne indiquant les escalators
      const trim = new T.Mesh(this.geo(new T.BoxGeometry(0.06, 0.08, balLen - 0.2)), accentMat);
      trim.position.set(0, 0.14, 0);
      balGrp.add(trim);
      this.root.add(balGrp);

      // Peignes jaunes de sécurité en haut et en bas
      for (const endT of [0.01, 0.99]) {
        const ex = fl.topX + dx * endT + rx * (fl.width * 0.25);
        const ey = fl.topY + dy * endT;
        const ez = fl.topZ + dz * endT + rz * (fl.width * 0.25);
        batch.box(
          alongX ? 0.32 : fl.width * 0.48,
          0.04,
          alongX ? fl.width * 0.48 : 0.32,
          ex,
          ey + 0.01,
          ez,
          mats.yellowSafetyMat
        );
      }

      // Marches animées pour les 2 escalators (descente + montée)
      const stepCount = Math.min(26, Math.max(12, Math.round(fl.steps * 0.72)));
      const stepGeo = this.geo(new T.BoxGeometry(alongX ? run * 1.05 : laneW, 0.16, alongX ? laneW : run * 1.05));
      const downSteps: EscalatorAnimRig['downSteps'] = [];
      const upSteps: EscalatorAnimRig['upSteps'] = [];
      for (let k = 0; k < stepCount; k++) {
        const phase = k / stepCount;
        const mDown = new T.Mesh(stepGeo, mats.escalatorStepMat);
        const mUp = new T.Mesh(stepGeo, mats.escalatorStepMat);
        mDown.position.set(fl.topX + dx * phase + rx * downLat, fl.topY + dy * phase - 0.08, fl.topZ + dz * phase + rz * downLat);
        mUp.position.set(fl.topX + dx * phase + rx * upLat, fl.topY + dy * phase - 0.08, fl.topZ + dz * phase + rz * upLat);
        this.root.add(mDown, mUp);
        downSteps.push({ mesh: mDown, phaseOffset: phase });
        upSteps.push({ mesh: mUp, phaseOffset: phase });
      }
      this.escalatorRigs.push({ flight: fl, downSteps, upSteps });
    }
  }

  private buildCorridorVisual(
    cor: MetroCorridorSpec,
    batch: Batch,
    accentMat: T.Material,
    mats: {
      tileWallMat: T.Material;
      graniteMat: T.Material;
      tunnelConcreteMat: T.Material;
      ledCeilingMat: T.Material;
    }
  ): void {
    const lenX = Math.abs(cor.x1 - cor.x0);
    const lenZ = Math.abs(cor.z1 - cor.z0);
    const cx = (cor.x0 + cor.x1) * 0.5;
    const cz = (cor.z0 + cor.z1) * 0.5;
    const alongX = lenX >= lenZ;
    const len = Math.max(lenX, lenZ) + 2.0;

    batch.box(alongX ? len : cor.width, 0.36, alongX ? cor.width : len, cx, cor.floorY - 0.18, cz, mats.graniteMat);
    batch.box(alongX ? len : cor.width + 0.8, 0.38, alongX ? cor.width + 0.8 : len, cx, cor.floorY + cor.height, cz, mats.tunnelConcreteMat);
    batch.box(alongX ? len - 2 : 0.28, 0.08, alongX ? 0.28 : len - 2, cx, cor.floorY + cor.height - 0.22, cz, mats.ledCeilingMat);

    const isDepotCorr = cor.id.startsWith('corr-depot-');
    for (const side of [-1, 1] as const) {
      if (isDepotCorr && side === (cor.openSide ?? -1)) continue;
      batch.box(
        alongX ? len : 0.42,
        cor.height,
        alongX ? 0.42 : len,
        alongX ? cx : cx + side * (cor.width * 0.5 + 0.2),
        cor.floorY + cor.height * 0.5,
        alongX ? cz + side * (cor.width * 0.5 + 0.2) : cz,
        mats.tileWallMat
      );
      batch.box(
        alongX ? len - 0.4 : 0.12,
        0.26,
        alongX ? 0.12 : len - 0.4,
        alongX ? cx : cx + side * (cor.width * 0.5 - 0.04),
        cor.floorY + 1.8,
        alongX ? cz + side * (cor.width * 0.5 - 0.04) : cz,
        accentMat
      );
    }
  }

  /**
   * Met à jour les lames d'aiguillages, les escalators animés, les portes palières PSD,
   * les tableaux LED SIEL temps réel et le pool de 4 lumières souterraines.
   */
  update(
    states: readonly RailSwitchRuntimeState[],
    playerPos: { x: number; y: number; z: number },
    dt = 0.016,
    psdOpenMap?: ReadonlyMap<string, number>,
    getEtaSeconds?: (stationId: string, direction: TramDirection) => number | null
  ): void {
    // 1. Lames d'aiguillages motorisés
    for (let i = 0; i < this.switchRigs.length; i++) {
      const rig = this.switchRigs[i];
      const st = states[i];
      if (!st) continue;
      const angle = st.bladeLerp * 0.085 * rig.divergeSign;
      rig.bladeLeft.rotation.y = angle;
      rig.bladeRight.rotation.y = angle;
      rig.primaryLampMat.emissiveIntensity = st.positionRole === 'primary' ? 3.6 : 0.12;
      rig.secondaryLampMat.emissiveIntensity = st.positionRole === 'secondary' ? 3.8 : 0.12;
      rig.lockLampMat.emissiveIntensity = st.lockedByUnitId !== null ? 4.4 : 0.1;
    }

    // 2. Animation continue des escalators (uniquement à proximité < 55 m du joueur)
    this.escalatorClock += dt * 0.14;
    for (const rig of this.escalatorRigs) {
      const fl = rig.flight;
      if (Math.hypot((fl.topX + fl.botX) * 0.5 - playerPos.x, (fl.topZ + fl.botZ) * 0.5 - playerPos.z) > 55) continue;
      const dx = fl.botX - fl.topX;
      const dy = fl.botY - fl.topY;
      const dz = fl.botZ - fl.topZ;
      const rx = -fl.dirZ;
      const rz = fl.dirX;
      const downLat = fl.width * 0.13;
      const upLat = fl.width * 0.37;
      for (const s of rig.downSteps) {
        const t = (s.phaseOffset + this.escalatorClock) % 1;
        s.mesh.position.set(fl.topX + dx * t + rx * downLat, fl.topY + dy * t - 0.08, fl.topZ + dz * t + rz * downLat);
      }
      for (const s of rig.upSteps) {
        const t = (s.phaseOffset - (this.escalatorClock % 1) + 1) % 1;
        s.mesh.position.set(fl.topX + dx * t + rx * upLat, fl.topY + dy * t - 0.08, fl.topZ + dz * t + rz * upLat);
      }
    }

    // 3. Portes palières vitrées automatiques (PSD) synchronisées avec les rames à quai
    for (const rig of this.psdRigs) {
      const key = `${rig.spec.stationId}:${rig.spec.direction}`;
      const target = psdOpenMap?.get(key) ?? 0;
      rig.openProgress += (target - rig.openProgress) * Math.min(1, dt * 8);
      const isX = rig.spec.axis === 'x';
      const doorHalf = 1.05;
      const slide = rig.openProgress * (doorHalf - 0.08);
      for (const lf of rig.leaves) {
        const lOff = lf.centerLocal - doorHalf * 0.5 - slide;
        const rOff = lf.centerLocal + doorHalf * 0.5 + slide;
        if (isX) {
          lf.left.position.x = rig.spec.x + lOff;
          lf.right.position.x = rig.spec.x + rOff;
        } else {
          lf.left.position.z = rig.spec.z + lOff;
          lf.right.position.z = rig.spec.z + rOff;
        }
      }
      const isOpen = rig.openProgress > 0.35;
      rig.statusMat.emissive.setHex(isOpen ? 0x22c55e : 0xef4444);
      rig.statusMat.emissiveIntensity = isOpen ? 3.2 : 1.4;
    }

    // 4. Mise à jour des panneaux LED SIEL (toutes les 0,6 s pour les stations proches)
    this.sielTimer -= dt;
    if (this.sielTimer <= 0 && getEtaSeconds) {
      this.sielTimer = 0.6;
      for (const rig of this.sielRigs) {
        if (Math.hypot(rig.station.x - playerPos.x, rig.station.z - playerPos.z) > 65) continue;
        const eta = getEtaSeconds(rig.station.id, rig.direction);
        const etaTxt = eta === null ? '--' : eta <= 3 ? 'À QUAI' : eta < 60 ? `${eta} s` : `${Math.ceil(eta / 60)} min`;
        if (etaTxt === rig.lastText) continue;
        rig.lastText = etaTxt;
        const meta = METRO_LINES[rig.station.lineId];
        const dest = rig.direction === 'outbound' ? meta.outboundLabel : meta.inboundLabel;
        const { ctx, canvas } = rig;
        ctx.fillStyle = '#070c12';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = meta.colorHex;
        ctx.fillRect(0, 0, 56, canvas.height);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rig.station.lineId, 28, canvas.height * 0.5);
        ctx.textAlign = 'left';
        ctx.font = 'bold 17px monospace';
        ctx.fillStyle = '#e2f1ff';
        ctx.fillText(dest.slice(0, 18), 68, 28);
        ctx.font = 'bold 26px monospace';
        ctx.fillStyle = etaTxt === 'À QUAI' ? '#4ade80' : '#fbbf24';
        ctx.fillText(`PROCHAIN : ${etaTxt}`, 68, 66);
        rig.texture.needsUpdate = true;
      }
    }

    // 5. Pool mobile de 4 lumières souterraines focalisées sur la station la plus proche
    let nearest: MetroStationSpec | null = null;
    let bestD = Infinity;
    for (const st of this.network.allStations) {
      const d = Math.hypot(st.x - playerPos.x, st.z - playerPos.z);
      if (d < bestD) {
        bestD = d;
        nearest = st;
      }
    }
    if (nearest && bestD < 58 && playerPos.y < 1.2) {
      const isX = nearest.axis === 'x';
      this.stationLights[0].position.set(nearest.x + (isX ? -10 : 0), nearest.y + 4.1, nearest.z + (isX ? 0 : -10));
      this.stationLights[1].position.set(nearest.x + (isX ? 10 : 0), nearest.y + 4.1, nearest.z + (isX ? 0 : 10));
      this.stationLights[2].position.set(nearest.x, METRO_MEZZANINE_Y + 3.0, nearest.z);
      this.stationLights[3].position.set(playerPos.x, playerPos.y + 2.4, playerPos.z);
      this.stationLights[0].intensity = 2.8;
      this.stationLights[1].intensity = 2.6;
      this.stationLights[2].intensity = 2.4;
      this.stationLights[3].intensity = playerPos.y < -0.5 ? 1.8 : 0;
    } else {
      for (const l of this.stationLights) l.intensity = 0;
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof T.Mesh) o.geometry.dispose();
    });
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    for (const t of this.ownedTex) t.dispose();
  }
}
