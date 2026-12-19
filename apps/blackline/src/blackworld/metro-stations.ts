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

import {
  buildCorridorVisual,
  buildMezzanineAndEntrances,
  buildMetroStation,
  buildPsdWall,
  buildStairFlightVisual,
  buildSurfaceEntrance,
  makeCanvasTex,
  type EscalatorAnimRig,
  type MetroBuilderCtx,
  type MetroSwitchRig,
  type MetroTunnelFloorRect,
  type PsdWallRig,
  type SielDisplayRig,
} from './metro-station-builders.ts';
export type { MetroTunnelFloorRect };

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

  private builderCtx(): MetroBuilderCtx {
    return {
      root: this.root,
      colliders: this.colliders,
      tunnelFloors: this.tunnelFloors,
      ownedGeos: this.ownedGeos,
      ownedMats: this.ownedMats,
      ownedTex: this.ownedTex,
      psdRigs: this.psdRigs,
      escalatorRigs: this.escalatorRigs,
      sielRigs: this.sielRigs,
      geo: (g) => this.geo(g),
      mat: (m) => this.mat(m),
    };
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
      buildMetroStation(this.builderCtx(), st, batch, lineAccentMats[st.lineId], mats);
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
