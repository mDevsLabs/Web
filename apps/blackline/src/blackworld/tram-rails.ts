/**
 * ============================================================================
 * INFRASTRUCTURE 3D DU TRAMWAY T1 — RAILS, CATÉNAIRES, GARES, ARRÊTS & FEUX
 * ============================================================================
 *
 * Construit de manière batchée (performances stables 60–140 FPS) :
 *  - Double voie ferrée à écartement exact 1,435 m, rails à gorge en acier brossé
 *    (sommet exact RAIL_TOP_Y = 0,045 m) et plateforme dédiée (gazonnée dans Sylva) ;
 *  - Poteaux, potences, isolateurs, câble porteur et fil de contact caténaire (5,15 m) ;
 *  - 10 stations d'arrêt de 24,0 m (= longueur d'une rame) avec abris vitrés, bancs,
 *    distributeurs, totems lumineux, bandes podotactiles jaunes et rampes PMR ;
 *  - 2 grandes Gares Terminus couvertes (Sylva-Nord & Port-Aigue Sud) avec verrières,
 *    horloges, quais, voies de dépôt, traverses et butoirs hydrauliques ;
 *  - 16 croisements routiers équipés de feux R24 clignotants rouges/ambre et de
 *    signaux ferroviaires tramway R17 animés en temps réel, plus les panneaux TIV.
 */

import * as T from 'three';
import { Batch, material } from '../render/primitives.ts';
import { transitSurface } from './transit-surfaces.ts';
import {
  CATENARY_Y,
  PLATFORM_HEIGHT,
  PLATFORM_LENGTH,
  projectPointOnTrack,
  RAIL_TOP_Y,
  TRACK_GAUGE,
  TRACK_SPACING,
  TRAM_LINES,
  type TramLineId,
  type TramNetworkData,
  type TramTrack,
} from './tram-layout.ts';
import type { TramSignalAspect } from './tram-physics.ts';
import type { SwitchRuntimeState } from './tram-switches.ts';

export interface CatenaryPolePlacement {
  px: number;
  pz: number;
  armX: number;
  armZ: number;
  armSpan: number;
  ins1X: number;
  ins1Z: number;
  ins2X: number;
  ins2Z: number;
  yaw: number;
}

/**
 * Calcule des emplacements de poteaux caténaires strictement à l'EXTÉRIEUR des deux voies,
 * avec vérification géométrique contre l'ensemble des rails T1/T2, dépôts, stations,
 * carrefours et aiguillages (aucun poteau ne peut transpercer une rame).
 */
export function computeCatenaryPolePlacements(network: TramNetworkData): CatenaryPolePlacement[] {
  const allTracks: TramTrack[] = [
    network.lines.T1.outbound,
    network.lines.T1.inbound,
    network.lines.T2.outbound,
    network.lines.T2.inbound,
    ...network.allDepots.flatMap((dp) => dp.sidings.map((sd) => sd.track)),
  ];
  const minTrackClearance = 2.25; // Demi-largeur rame (1,19 m) + rayon poteau (0,11 m) + marge 0,95 m
  const placements: CatenaryPolePlacement[] = [];

  const isPositionClear = (px: number, pz: number): boolean => {
    for (const cr of network.allCrossings) {
      if (Math.hypot(cr.x - px, cr.z - pz) < 16.5) return false;
    }
    for (const sw of network.switches) {
      if (Math.hypot(sw.x - px, sw.z - pz) < 15.0) return false;
    }
    for (const st of network.allStops) {
      if (Math.hypot(st.x - px, st.z - pz) < PLATFORM_LENGTH * 0.65) return false;
    }
    for (const dp of network.allDepots) {
      if (Math.abs(px - dp.x) <= dp.w / 2 + 4.5 && Math.abs(pz - dp.z) <= dp.d / 2 + 4.5) {
        return false;
      }
    }
    for (const tr of allTracks) {
      if (projectPointOnTrack(tr, px, pz).dist < minTrackClearance) return false;
    }
    for (const existing of placements) {
      if (Math.hypot(existing.px - px, existing.pz - pz) < 14.0) return false;
    }
    return true;
  };

  for (const line of Object.values(network.lines)) {
    const track = line.outbound;
    const pts = track.points;
    let catenaryDist = 0;

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.05) continue;

      catenaryDist += segLen;
      if (catenaryDist < 34) continue;
      catenaryDist = 0;

      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      // Le tronc commun z = 0 est déjà équipé par la ligne T1 : éviter le doublon sur T2
      if (line.id === 'T2' && Math.abs(mz) < 8 && mx >= -255 && mx <= 255) continue;

      const yaw = Math.atan2(dx, dz);
      const fx = dx / segLen;
      const fz = dz / segLen;
      const rx = -fz;
      const rz = fx;

      // La voie outbound est à +TRACK_SPACING/2, la voie inbound à -TRACK_SPACING/2 (soit -TRACK_SPACING en repère outbound).
      // Les deux côtés EXTÉRIEURS réels du corridor double voie sont donc +2.55 m (côté outbound) et -(TRACK_SPACING + 2.55) m (côté inbound).
      const exteriorRightOff = 2.55;
      const exteriorLeftOff = -(TRACK_SPACING + 2.55);
      const armSpan = TRACK_SPACING + 2.95;

      const candidates = [
        { poleOff: exteriorRightOff, armCenter: exteriorRightOff - armSpan * 0.5 },
        { poleOff: exteriorLeftOff, armCenter: exteriorLeftOff + armSpan * 0.5 },
      ];

      for (const cand of candidates) {
        const px = mx + rx * cand.poleOff;
        const pz = mz + rz * cand.poleOff;
        if (isPositionClear(px, pz)) {
          placements.push({
            px,
            pz,
            armX: mx + rx * cand.armCenter,
            armZ: mz + rz * cand.armCenter,
            armSpan,
            ins1X: mx,
            ins1Z: mz,
            ins2X: mx - rx * TRACK_SPACING,
            ins2Z: mz - rz * TRACK_SPACING,
            yaw,
          });
          break;
        }
      }
    }
  }

  return placements;
}

export interface CrossingSignalState {
  active: boolean;
  outboundAspect: TramSignalAspect;
  inboundAspect: TramSignalAspect;
}

interface CrossingRig {
  redLeftMats: T.MeshStandardMaterial[];
  redRightMats: T.MeshStandardMaterial[];
  r17OutStop: T.MeshStandardMaterial;
  r17OutCaution: T.MeshStandardMaterial;
  r17OutProceed: T.MeshStandardMaterial;
  r17InStop: T.MeshStandardMaterial;
  r17InCaution: T.MeshStandardMaterial;
  r17InProceed: T.MeshStandardMaterial;
}

interface SwitchRig {
  bladeLeft: T.Group;
  bladeRight: T.Group;
  divergeSign: 1 | -1;
  straightLampMat: T.MeshStandardMaterial;
  divergeLampMat: T.MeshStandardMaterial;
  lockLampMat: T.MeshStandardMaterial;
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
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
  return tex;
}

export class TramInfrastructure {
  readonly root = new T.Group();
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private readonly ownedTex: T.Texture[] = [];
  private readonly crossingRigs: CrossingRig[] = [];
  private readonly switchRigs: SwitchRig[] = [];
  private readonly stationLampMats: T.MeshStandardMaterial[] = [];
  private flashClock = 0;

  constructor(private readonly network: TramNetworkData) {
    this.root.name = 'tram-infrastructure';
    this.buildAll();
  }

  private addMat<M extends T.Material>(m: M): M {
    this.ownedMats.push(m);
    return m;
  }

  private addGeo<G extends T.BufferGeometry>(g: G): G {
    this.ownedGeos.push(g);
    return g;
  }

  private buildAll(): void {
    const batch = new Batch();
    const steelRailMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0xc2ccd4, metalness: 0.9, roughness: 0.22 })
    );
    const grooveMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x181d21, metalness: 0.35, roughness: 0.85 })
    );
    const bedConcreteMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x5c646a, metalness: 0.08, roughness: 0.88 })
    );
    const bedGrassMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x456e43, metalness: 0.04, roughness: 0.92 })
    );
    const sleeperMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x4d433a, metalness: 0.06, roughness: 0.9 })
    );
    const poleMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x2c353c, metalness: 0.65, roughness: 0.38 })
    );
    const wireMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x1c2226, metalness: 0.72, roughness: 0.35 })
    );
    const insulatorMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x628091, metalness: 0.15, roughness: 0.3 })
    );
    const platformDeckMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x9fa8ad, metalness: 0.08, roughness: 0.78 })
    );
    const platformCurbMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x444c52, metalness: 0.15, roughness: 0.75 })
    );
    // Batch « tile » : 1 unité UV = 3 m, donc 12 répétitions = plots tous les 0,25 m
    const tactileMap = transitSurface('tactile', this.ownedTex);
    tactileMap?.repeat.set(12, 12);
    const tactileYellowMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0xe9c355, roughness: 0.89, ...(tactileMap ? { map: tactileMap } : {}) })
    );
    const redAccentMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0xd9353c, metalness: 0.25, roughness: 0.38 })
    );
    const amberAccentMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.25, roughness: 0.38 })
    );
    const accentForLine = (lineId: TramLineId) => (lineId === 'T2' ? amberAccentMat : redAccentMat);
    const glassMat = this.addMat(
      new T.MeshPhysicalMaterial({
        color: 0x8cc3d9,
        roughness: 0.08,
        metalness: 0.12,
        transparent: true,
        opacity: 0.34,
        clearcoat: 1,
        depthWrite: false,
      })
    );
    const woodMat = material(0x8a6140, 0.05, 0.82);
    const whitePaintMat = material(0xebf0ec, 0.05, 0.75);
    const crossingYellowMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0xe6b52c, roughness: 0.75, metalness: 0.06 })
    );
    const stationLedMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0xfff5dc, emissive: 0xffe6b3, emissiveIntensity: 1.5 })
    );
    this.stationLampMats.push(stationLedMat);

    // ── 1. VOIES FERRÉES (DOUBLE VOIE PRINCIPALE + 4 VOIES DE DÉPÔT) ──
    const halfGauge = TRACK_GAUGE / 2;
    const renderTrack = (track: TramTrack, withSleepers: boolean, withCatenary: boolean) => {
      const pts = track.points;
      let catenaryDist = 0;
      let sleeperDist = 0;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.05) continue;

        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const yaw = Math.atan2(dx, dz);
        const fx = dx / segLen;
        const fz = dz / segLen;
        const rx = -fz;
        const rz = fx;
        const overlapLen = segLen + 0.08;

        // Plateforme tramway encastrée (gazonnée dans le quartier Sylva pour le réalisme)
        const isSylvaGrass = !withSleepers && mx < -80 && mz < -330;
        batch.box(
          2.16,
          0.022,
          overlapLen,
          mx,
          0.004,
          mz,
          isSylvaGrass ? bedGrassMat : bedConcreteMat,
          yaw
        );

        // Deux files de rails à gorge en acier (sommet exact RAIL_TOP_Y = 0.045 m)
        for (const side of [-1, 1] as const) {
          const rOff = side * halfGauge;
          const gOff = side * (halfGauge - 0.048);
          batch.box(0.068, 0.036, overlapLen, mx + rx * rOff, RAIL_TOP_Y - 0.018, mz + rz * rOff, steelRailMat, yaw);
          batch.box(0.044, 0.030, overlapLen, mx + rx * gOff, RAIL_TOP_Y - 0.021, mz + rz * gOff, grooveMat, yaw);
        }

        // Traverses ferroviaires dans les gares / aiguillages de dépôt
        if (withSleepers) {
          sleeperDist += segLen;
          if (sleeperDist >= 0.95) {
            sleeperDist = 0;
            batch.box(2.15, 0.024, 0.22, mx, 0.018, mz, sleeperMat, yaw);
          }
        }

        // Fil de contact caténaire (y = CATENARY_Y = 5.15 m) + câble porteur
        if (withCatenary) {
          batch.box(0.026, 0.026, overlapLen, mx, CATENARY_Y, mz, wireMat, yaw);
          batch.box(0.02, 0.02, overlapLen, mx, CATENARY_Y + 0.52, mz, wireMat, yaw);

          catenaryDist += segLen;
          if (catenaryDist >= 34) {
            catenaryDist = 0;
            // Pendule vertical entre câble porteur et fil de contact
            batch.box(0.014, 0.52, 0.014, mx, CATENARY_Y + 0.26, mz, wireMat, yaw);
          }
        }
      }
    };

    // Double voie principale pour Ligne T1 et Ligne T2 Express + 8 voies de remisage en gares
    for (const line of Object.values(this.network.lines)) {
      renderTrack(line.outbound, false, true);
      renderTrack(line.inbound, false, true);
    }
    for (const dp of this.network.allDepots) {
      for (const sd of dp.sidings) {
        renderTrack(sd.track, true, true);
      }
    }

    // Poteaux caténaires validés strictement à l'extérieur des gabarits ferroviaires T1 & T2
    for (const pole of computeCatenaryPolePlacements(this.network)) {
      batch.cylinder(0.11, 6.2, pole.px, 3.1, pole.pz, poleMat, 0, 0, 8, 0.085);
      batch.box(pole.armSpan, 0.08, 0.08, pole.armX, CATENARY_Y + 0.56, pole.armZ, poleMat, pole.yaw);
      batch.box(0.06, 0.45, 0.06, pole.ins1X, CATENARY_Y + 0.34, pole.ins1Z, insulatorMat, pole.yaw);
      batch.box(0.06, 0.45, 0.06, pole.ins2X, CATENARY_Y + 0.34, pole.ins2Z, insulatorMat, pole.yaw);
    }

    // ── 2. 20 ARRÊTS DE TRAMWAY T1 & T2 (QUAIS DE 24,0 M = LONGUEUR EXACTE D'UNE RAME) ──
    for (const st of this.network.allStops) {
      const lineAccentMat = accentForLine(st.lineId);
      for (const pl of st.platforms) {
        const isX = st.axis === 'x';
        const yaw = isX ? 0 : Math.PI / 2;

        // Quai surélevé (top = PLATFORM_HEIGHT = 0.34 m) + bordure foncée
        batch.box(pl.w, PLATFORM_HEIGHT, pl.d, pl.x, PLATFORM_HEIGHT / 2, pl.z, platformDeckMat);
        batch.box(pl.w + 0.06, 0.10, pl.d + 0.06, pl.x, 0.05, pl.z, platformCurbMat);

        // Rampes d'accès PMR aux deux extrémités (pente douce marchable)
        const halfLen = PLATFORM_LENGTH / 2;
        for (const endSign of [-1, 1] as const) {
          const rx = isX ? pl.x + endSign * (halfLen + 0.9) : pl.x;
          const rz = isX ? pl.z : pl.z + endSign * (halfLen + 0.9);
          batch.box(
            isX ? 1.85 : pl.w,
            PLATFORM_HEIGHT * 0.5,
            isX ? pl.d : 1.85,
            rx,
            PLATFORM_HEIGHT * 0.25,
            rz,
            platformDeckMat
          );
        }

        // Bande podotactile jaune de sécurité côté rail
        const edgeShift = (st.platformWidth / 2 - 0.22);
        const edgeX = pl.x + pl.faceX * edgeShift;
        const edgeZ = pl.z + pl.faceZ * edgeShift;
        batch.box(
          isX ? PLATFORM_LENGTH - 0.4 : 0.24,
          0.012,
          isX ? 0.24 : PLATFORM_LENGTH - 0.4,
          edgeX,
          PLATFORM_HEIGHT + 0.008,
          edgeZ,
          tactileYellowMat, 0, 0, true
        );

        // Abri voyageurs moderne (sauf dans les 2 gares déjà couvertes par la grande verrière)
        const backShift = -(st.platformWidth / 2 - 0.22);
        const backX = pl.x + pl.faceX * backShift;
        const backZ = pl.z + pl.faceZ * backShift;
        if (!st.isTerminus) {
          const canopyLen = 13.5;
          const canopyH = 2.75;
          // 4 piliers acier + auvent vitré + bandeau rouge T1 + éclairage LED
          for (const off of [-5.8, -1.9, 1.9, 5.8]) {
            const px = backX + (isX ? off : 0);
            const pz = backZ + (isX ? 0 : off);
            batch.box(0.11, canopyH, 0.11, px, PLATFORM_HEIGHT + canopyH / 2, pz, poleMat);
          }
          // Fond vitré coupe-vent
          batch.box(
            isX ? canopyLen - 1.2 : 0.06,
            2.15,
            isX ? 0.06 : canopyLen - 1.2,
            backX,
            PLATFORM_HEIGHT + 1.25,
            backZ,
            glassMat
          );
          // Toit de l'abri
          batch.box(
            isX ? canopyLen : st.platformWidth - 0.15,
            0.12,
            isX ? st.platformWidth - 0.15 : canopyLen,
            pl.x,
            PLATFORM_HEIGHT + canopyH,
            pl.z,
            poleMat
          );
          batch.box(
            isX ? canopyLen + 0.06 : 0.08,
            0.16,
            isX ? 0.08 : canopyLen + 0.06,
            pl.x + pl.faceX * (st.platformWidth / 2 - 0.1),
            PLATFORM_HEIGHT + canopyH + 0.02,
            pl.z + pl.faceZ * (st.platformWidth / 2 - 0.1),
            lineAccentMat
          );
          // Bandeau LED lumineux sous l'auvent
          batch.box(
            isX ? canopyLen - 1.5 : 0.16,
            0.04,
            isX ? 0.16 : canopyLen - 1.5,
            pl.x,
            PLATFORM_HEIGHT + canopyH - 0.08,
            pl.z,
            stationLedMat
          );
        }

        // 2 bancs de quai + poubelle + distributeur de tickets + totem d'information T1
        const benchOffShift = -(st.platformWidth / 2 - 0.56);
        for (const off of [-3.4, 3.4]) {
          const bx = pl.x + pl.faceX * benchOffShift + (isX ? off : 0);
          const bz = pl.z + pl.faceZ * benchOffShift + (isX ? 0 : off);
          batch.box(isX ? 2.1 : 0.48, 0.07, isX ? 0.48 : 2.1, bx, PLATFORM_HEIGHT + 0.46, bz, woodMat);
          batch.box(isX ? 1.85 : 0.36, 0.42, isX ? 0.36 : 1.85, bx, PLATFORM_HEIGHT + 0.21, bz, poleMat);
        }

        // Distributeur automatique de titres (borne bleu/rouge en bout de quai)
        const tx = pl.x + pl.faceX * benchOffShift + (isX ? -8.6 : 0);
        const tz = pl.z + pl.faceZ * benchOffShift + (isX ? 0 : -8.6);
        batch.box(isX ? 0.85 : 0.55, 1.92, isX ? 0.55 : 0.85, tx, PLATFORM_HEIGHT + 0.96, tz, poleMat);
        batch.box(
          isX ? 0.72 : 0.06,
          0.42,
          isX ? 0.06 : 0.72,
          tx + pl.faceX * 0.28,
          PLATFORM_HEIGHT + 1.38,
          tz + pl.faceZ * 0.28,
          stationLedMat
        );
        batch.box(isX ? 0.88 : 0.58, 0.18, isX ? 0.58 : 0.88, tx, PLATFORM_HEIGHT + 1.98, tz, lineAccentMat);

        // Totem lumineux d'arrêt avec nom de station lisible (Canvas texture)
        const totX = pl.x + pl.faceX * benchOffShift + (isX ? 8.8 : 0);
        const totZ = pl.z + pl.faceZ * benchOffShift + (isX ? 0 : 8.8);
        batch.box(0.24, 3.1, 0.24, totX, PLATFORM_HEIGHT + 1.55, totZ, poleMat);
        batch.box(0.28, 0.34, 0.28, totX, PLATFORM_HEIGHT + 3.05, totZ, lineAccentMat);
        this.addStationBoard(st.lineId, st.shortName, totX, PLATFORM_HEIGHT + 2.38, totZ, yaw);
      }
    }

    // ── 3. LES 4 GRANDES GARES TERMINUS T1 & T2 (HALLES COUVERTES + BUTOIRS + PANNEAUX) ──
    for (const dp of this.network.allDepots) {
      const dpAccentMat = accentForLine(dp.lineId);
      const hallW = dp.w;
      const hallD = dp.d;
      const roofH = 6.9;

      // Dalle de gare et trottoirs de service
      batch.box(hallW, 0.03, hallD, dp.x, 0.008, dp.z, platformCurbMat);

      // Portiques métalliques en arche tous les 12 m
      const halfW = hallW / 2 - 2;
      for (let ox = -halfW; ox <= halfW + 0.5; ox += 12) {
        const px = dp.x + ox;
        for (const side of [-1, 1] as const) {
          const pz = dp.z + side * (hallD / 2 - 0.35);
          batch.box(0.42, roofH, 0.42, px, roofH / 2, pz, poleMat);
        }
        // Poutre transversale supérieure + ferme triangulée
        batch.box(0.36, 0.45, hallD, px, roofH, dp.z, poleMat);
        batch.box(0.22, 0.32, hallD * 0.65, px, roofH + 0.55, dp.z, poleMat);
      }

      // Grande verrière transparente + bandeaux latéraux aux couleurs de la ligne + néons de halle
      batch.box(hallW, 0.14, hallD - 1.2, dp.x, roofH + 0.45, dp.z, glassMat);
      for (const side of [-1, 1] as const) {
        batch.box(hallW + 0.2, 0.46, 0.24, dp.x, roofH + 0.1, dp.z + side * (hallD / 2), dpAccentMat);
        batch.box(hallW - 6, 0.08, 0.22, dp.x, roofH - 0.32, dp.z + side * 4.1, stationLedMat);
      }

      // Fronton d'entrée de gare (enseigne géante côté ligne principale)
      const faceSign = dp.x < 0 ? 1 : -1;
      const frontX = dp.x + faceSign * (hallW / 2);
      batch.box(0.35, 1.35, hallD + 0.4, frontX, roofH + 0.2, dp.z, poleMat);
      this.addDepotBanner(dp.lineId, dp.name, frontX + faceSign * 0.24, roofH + 0.2, dp.z, faceSign > 0 ? Math.PI / 2 : -Math.PI / 2);

      // Butoirs ferroviaires hydrauliques au bout de chaque voie de dépôt
      for (const sd of dp.sidings) {
        batch.box(0.45, 0.95, 1.75, sd.bufferX, 0.5, sd.bufferZ, dpAccentMat);
        batch.box(0.55, 0.22, 1.82, sd.bufferX, 0.88, sd.bufferZ, whitePaintMat);
        batch.box(0.85, 0.22, 1.4, sd.bufferX - faceSign * 0.35, 0.15, sd.bufferZ, poleMat);
      }
    }

    // ── 4. CROISEMENTS ROUTIERS T1 & T2 : MARQUAGES AU SOL, FEUX R24 CLIGNOTANTS & SIGNAUX R17 ──
    for (const cr of this.network.allCrossings) {
      const isX = cr.tramAxis === 'x';
      const spanTram = cr.crossRoadHalfW * 2 + 1.2;
      const spanCross = cr.tramRoadHalfW * 2;

      // Marquage jaune de zone tramway prioritaire sur le bitume
      for (const side of [-1, 1] as const) {
        const off = side * 3.15;
        batch.box(
          isX ? spanTram : 0.22,
          0.005,
          isX ? 0.22 : spanTram,
          isX ? cr.x : cr.x + off,
          0.004,
          isX ? cr.z + off : cr.z,
          crossingYellowMat
        );
      }
      // Lignes d'arrêt blanches pour les voitures avant les rails
      for (const side of [-1, 1] as const) {
        const stopOff = side * (cr.tramRoadHalfW + 0.9);
        batch.box(
          isX ? cr.crossRoadHalfW * 1.85 : 0.48,
          0.005,
          isX ? 0.48 : cr.crossRoadHalfW * 1.85,
          isX ? cr.x : cr.x + stopOff,
          0.004,
          isX ? cr.z + stopOff : cr.z,
          whitePaintMat
        );
      }

      // Mâts R24 clignotants rouges/ambre + Croix de Saint-André face aux voitures
      const redLeftMats: T.MeshStandardMaterial[] = [];
      const redRightMats: T.MeshStandardMaterial[] = [];
      for (const side of [-1, 1] as const) {
        const mx = isX ? cr.x + side * (cr.crossRoadHalfW + 1.1) : cr.x + side * (cr.tramRoadHalfW + 1.4);
        const mz = isX ? cr.z + side * (cr.tramRoadHalfW + 1.4) : cr.z + side * (cr.crossRoadHalfW + 1.1);
        batch.cylinder(0.08, 4.1, mx, 2.05, mz, poleMat, 0, 0, 8);
        // Croix de Saint-André rouge et blanche
        const crossRot = isX ? 0 : Math.PI / 2;
        batch.box(0.95, 0.14, 0.06, mx, 3.55, mz, whitePaintMat, crossRot, Math.PI / 4);
        batch.box(0.95, 0.14, 0.06, mx, 3.55, mz, redAccentMat, crossRot, -Math.PI / 4);
        // Caisson double feu R24
        batch.box(0.92, 0.42, 0.24, mx, 2.85, mz, poleMat, crossRot);

        const rL = this.addMat(new T.MeshStandardMaterial({ color: 0xff2f24, emissive: 0xff2218, emissiveIntensity: 0.12 }));
        const rR = this.addMat(new T.MeshStandardMaterial({ color: 0xffa624, emissive: 0xff8c14, emissiveIntensity: 0.12 }));
        redLeftMats.push(rL);
        redRightMats.push(rR);

        const lampGeo = this.addGeo(new T.CylinderGeometry(0.13, 0.13, 0.28, 12));
        lampGeo.rotateX(Math.PI / 2);
        const mL = new T.Mesh(lampGeo, rL);
        const mR = new T.Mesh(lampGeo, rR);
        const dx = isX ? 0.24 : 0;
        const dz = isX ? 0 : 0.24;
        mL.position.set(mx - dx, 2.85, mz - dz);
        mR.position.set(mx + dx, 2.85, mz + dz);
        mL.rotation.y = crossRot;
        mR.rotation.y = crossRot;
        this.root.add(mL, mR);
      }

      // Signaux ferroviaires R17 pour les deux sens de circulation du tramway
      const buildR17 = (ox: number, oz: number, rotY: number) => {
        batch.cylinder(0.065, 3.6, ox, 1.8, oz, poleMat, 0, 0, 8);
        batch.box(0.42, 0.92, 0.22, ox, 3.25, oz, poleMat, rotY);

        const stopM = this.addMat(new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.15 }));
        const cautM = this.addMat(new T.MeshStandardMaterial({ color: 0xffb838, emissive: 0xffa020, emissiveIntensity: 0.15 }));
        const procM = this.addMat(new T.MeshStandardMaterial({ color: 0xe8fff6, emissive: 0x62f5c0, emissiveIntensity: 2.8 }));

        const gH = this.addGeo(new T.BoxGeometry(0.28, 0.07, 0.05));
        const gC = this.addGeo(new T.CylinderGeometry(0.08, 0.08, 0.05, 10));
        gC.rotateX(Math.PI / 2);
        const gV = this.addGeo(new T.BoxGeometry(0.07, 0.28, 0.05));

        const grp = new T.Group();
        grp.position.set(ox, 3.25, oz);
        grp.rotation.y = rotY;
        const mStop = new T.Mesh(gH, stopM);
        mStop.position.set(0, 0.28, 0.12);
        const mCaut = new T.Mesh(gC, cautM);
        mCaut.position.set(0, 0, 0.12);
        const mProc = new T.Mesh(gV, procM);
        mProc.position.set(0, -0.26, 0.12);
        grp.add(mStop, mCaut, mProc);
        this.root.add(grp);
        return { stopM, cautM, procM };
      };

      const r17Out = buildR17(
        isX ? cr.x - cr.crossRoadHalfW - 2.6 : cr.x - 2.75,
        isX ? cr.z + 2.75 : cr.z - cr.crossRoadHalfW - 2.6,
        isX ? -Math.PI / 2 : Math.PI
      );
      const r17In = buildR17(
        isX ? cr.x + cr.crossRoadHalfW + 2.6 : cr.x + 2.75,
        isX ? cr.z - 2.75 : cr.z + cr.crossRoadHalfW + 2.6,
        isX ? Math.PI / 2 : 0
      );

      this.crossingRigs.push({
        redLeftMats,
        redRightMats,
        r17OutStop: r17Out.stopM,
        r17OutCaution: r17Out.cautM,
        r17OutProceed: r17Out.procM,
        r17InStop: r17In.stopM,
        r17InCaution: r17In.cautM,
        r17InProceed: r17In.procM,
      });
    }

    // ── 5. PANNEAUX FERROVIAIRES TIV DE LIMITATION DE VITESSE (50 / 30 / 25 / 20 / 15) ──
    const tivCache = new Map<number, T.MeshStandardMaterial>();
    const tivGeo = this.addGeo(new T.BoxGeometry(0.56, 0.56, 0.05));
    for (const sign of this.network.allSpeedSigns) {
      batch.cylinder(0.038, 2.55, sign.x, 1.275, sign.z, poleMat, 0, 0, 6);
      let mat = tivCache.get(sign.limitKmh);
      if (!mat) {
        const tex = makeCanvasTexture(128, 128, (ctx, w, h) => {
          ctx.fillStyle = '#15191d';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = sign.limitKmh <= 20 ? '#e63946' : '#f4f6f4';
          ctx.lineWidth = 10;
          ctx.strokeRect(8, 8, w - 16, h - 16);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 64px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(sign.limitKmh), w / 2, h / 2 + 4);
        });
        if (tex) this.ownedTex.push(tex);
        mat = this.addMat(
          new T.MeshStandardMaterial({
            color: 0xffffff,
            map: tex ?? undefined,
            emissive: 0xffffff,
            emissiveMap: tex ?? undefined,
            emissiveIntensity: 0.45,
            roughness: 0.4,
          })
        );
        tivCache.set(sign.limitKmh, mat);
      }
      const mesh = new T.Mesh(tivGeo, mat);
      mesh.position.set(sign.x, 2.45, sign.z);
      mesh.rotation.y = sign.yaw + Math.PI;
      this.root.add(mesh);
    }

    // ── 6. APPAREILS DE VOIE MOTORISÉS & SIGNAUX D'AIGUILLAGE T1/T2 ──
    const switchPlateGeo = this.addGeo(new T.BoxGeometry(2.1, 0.02, 4.4));
    const switchBladeGeo = this.addGeo(new T.BoxGeometry(0.055, 0.036, 3.2));
    const switchBoxGeo = this.addGeo(new T.BoxGeometry(0.54, 0.34, 0.72));
    const switchMastGeo = this.addGeo(new T.CylinderGeometry(0.05, 0.055, 3.3, 8));
    const switchHeadGeo = this.addGeo(new T.BoxGeometry(0.46, 0.78, 0.2));
    const barStraightGeo = this.addGeo(new T.BoxGeometry(0.065, 0.28, 0.04));
    const barDivergeGeo = this.addGeo(new T.BoxGeometry(0.065, 0.28, 0.04));
    const lockDotGeo = this.addGeo(new T.CylinderGeometry(0.065, 0.065, 0.04, 12));

    const switchPlateMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x3b444c, metalness: 0.75, roughness: 0.42 })
    );
    const switchBoxMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0xd9a11e, metalness: 0.35, roughness: 0.45 })
    );
    const switchHeadMat = this.addMat(
      new T.MeshStandardMaterial({ color: 0x151a1f, metalness: 0.5, roughness: 0.45 })
    );

    for (const sw of this.network.switches) {
      const grp = new T.Group();
      grp.position.set(sw.x, 0, sw.z);
      grp.rotation.y = sw.yaw;

      // Plaque d'acier d'appareil de voie + boîtier moteur jaune/noir
      const plate = new T.Mesh(switchPlateGeo, switchPlateMat);
      plate.position.set(0, 0.015, 0);
      grp.add(plate);

      const motorBox = new T.Mesh(switchBoxGeo, switchBoxMat);
      motorBox.position.set(sw.divergeSign * 1.48, 0.17, 0);
      grp.add(motorBox);

      // Deux lames mobiles en acier articulées autour de leur talon (z = -1.6 m)
      const makeBlade = (xOff: number) => {
        const pivot = new T.Group();
        pivot.position.set(xOff, RAIL_TOP_Y - 0.014, -1.6);
        const blade = new T.Mesh(switchBladeGeo, steelRailMat);
        blade.position.set(0, 0, 1.6);
        pivot.add(blade);
        grp.add(pivot);
        return pivot;
      };
      const bladeLeft = makeBlade(-halfGauge);
      const bladeRight = makeBlade(halfGauge);

      // Mât de signalisation directionnelle d'aiguillage (↑ T1 / ↗ T2 / ● VERROUILLÉ)
      const mastX = sw.divergeSign * 2.05;
      const mast = new T.Mesh(switchMastGeo, poleMat);
      mast.position.set(mastX, 1.65, -1.2);
      grp.add(mast);

      const head = new T.Mesh(switchHeadGeo, switchHeadMat);
      head.position.set(mastX, 3.05, -1.2);
      grp.add(head);

      const straightLampMat = this.addMat(
        new T.MeshStandardMaterial({
          color: 0xe6fff5,
          emissive: 0x34d399,
          emissiveIntensity: 3.2,
          roughness: 0.25,
        })
      );
      const divergeLampMat = this.addMat(
        new T.MeshStandardMaterial({
          color: 0xfff3d1,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.1,
          roughness: 0.25,
        })
      );
      const lockLampMat = this.addMat(
        new T.MeshStandardMaterial({
          color: 0xffd1d1,
          emissive: 0xef4444,
          emissiveIntensity: 0.1,
          roughness: 0.25,
        })
      );

      // Indicateurs orientés vers la rame arrivante (-Z local)
      const straightBar = new T.Mesh(barStraightGeo, straightLampMat);
      straightBar.position.set(mastX, 3.22, -1.31);
      const divergeBar = new T.Mesh(barDivergeGeo, divergeLampMat);
      divergeBar.position.set(mastX, 2.95, -1.31);
      divergeBar.rotation.z = sw.divergeSign * 0.55;
      const lockDot = new T.Mesh(lockDotGeo, lockLampMat);
      lockDot.position.set(mastX, 2.74, -1.31);
      lockDot.rotation.x = Math.PI / 2;

      grp.add(straightBar, divergeBar, lockDot);
      this.root.add(grp);

      this.switchRigs.push({
        bladeLeft,
        bladeRight,
        divergeSign: sw.divergeSign,
        straightLampMat,
        divergeLampMat,
        lockLampMat,
      });
    }

    batch.finish(this.root);
  }

  private addStationBoard(lineId: TramLineId, name: string, x: number, y: number, z: number, rotY: number): void {
    const color = TRAM_LINES[lineId].colorHex;
    const tex = makeCanvasTexture(256, 96, (ctx, w, h) => {
      ctx.fillStyle = '#12191e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 52, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lineId, 26, h / 2);
      ctx.textAlign = 'left';
      ctx.font = 'bold 21px sans-serif';
      ctx.fillStyle = '#f2f7f5';
      ctx.fillText(name.slice(0, 15), 62, 36);
      ctx.font = '14px monospace';
      ctx.fillStyle = '#ffd166';
      ctx.fillText(lineId === 'T2' ? 'EXPRESS · 2 SENS' : 'TRAMWAY · 2 SENS', 62, 68);
    });
    if (tex) this.ownedTex.push(tex);
    const mat = this.addMat(
      new T.MeshStandardMaterial({
        color: 0xffffff,
        ...(tex ? { map: tex, emissiveMap: tex } : {}),
        emissive: 0xffffff,
        emissiveIntensity: 0.65,
        roughness: 0.35,
      })
    );
    const geo = this.addGeo(new T.BoxGeometry(1.45, 0.56, 0.14));
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.root.add(mesh);
  }

  private addDepotBanner(lineId: TramLineId, title: string, x: number, y: number, z: number, rotY: number): void {
    const color = TRAM_LINES[lineId].colorHex;
    const tex = makeCanvasTexture(512, 96, (ctx, w, h) => {
      ctx.fillStyle = '#10181d';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 88, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 48px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lineId, 44, h / 2);
      ctx.textAlign = 'left';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(title, 108, 38);
      ctx.font = '18px monospace';
      ctx.fillStyle = '#79e8d2';
      ctx.fillText('TERMINUS & DÉPÔT · RAMES PILOTABLES', 108, 72);
    });
    if (tex) this.ownedTex.push(tex);
    const mat = this.addMat(
      new T.MeshStandardMaterial({
        color: 0xffffff,
        map: tex ?? undefined,
        emissive: 0xffffff,
        emissiveMap: tex ?? undefined,
        emissiveIntensity: 0.85,
        roughness: 0.3,
      })
    );
    const geo = this.addGeo(new T.PlaneGeometry(11.6, 1.15));
    const front = new T.Mesh(geo, mat);
    front.position.set(x, y, z);
    front.rotation.y = rotY;
    const back = new T.Mesh(geo, mat);
    back.position.set(x, y, z);
    back.rotation.y = rotY + Math.PI;
    this.root.add(front, back);
  }

  /** Met à jour les feux clignotants R24, signaux R17 et l'éclairage nocturne des quais. */
  updateSignals(dt: number, states: readonly CrossingSignalState[], eveningFactor: number): void {
    this.flashClock += dt;
    const altFlash = Math.sin(this.flashClock * 9.5) > 0;
    const lampIntensity = 1.2 + eveningFactor * 2.6;
    for (const m of this.stationLampMats) m.emissiveIntensity = lampIntensity;

    for (let i = 0; i < this.crossingRigs.length; i++) {
      const rig = this.crossingRigs[i];
      const st = states[i];
      const active = st?.active ?? false;
      for (const m of rig.redLeftMats) {
        m.emissiveIntensity = active ? (altFlash ? 5.2 : 0.35) : 0.08;
      }
      for (const m of rig.redRightMats) {
        m.emissiveIntensity = active ? (altFlash ? 0.35 : 5.2) : 0.08;
      }
      const outA = st?.outboundAspect ?? 'proceed';
      rig.r17OutStop.emissiveIntensity = outA === 'stop' ? 3.8 : 0.08;
      rig.r17OutCaution.emissiveIntensity = outA === 'caution' ? 3.6 : 0.08;
      rig.r17OutProceed.emissiveIntensity = outA === 'proceed' ? 3.2 : 0.08;

      const inA = st?.inboundAspect ?? 'proceed';
      rig.r17InStop.emissiveIntensity = inA === 'stop' ? 3.8 : 0.08;
      rig.r17InCaution.emissiveIntensity = inA === 'caution' ? 3.6 : 0.08;
      rig.r17InProceed.emissiveIntensity = inA === 'proceed' ? 3.2 : 0.08;
    }
  }

  /** Anime en temps réel les lames mobiles et les feux directionnels des 4 aiguillages T1/T2. */
  updateSwitches(states: readonly SwitchRuntimeState[]): void {
    for (let i = 0; i < this.switchRigs.length; i++) {
      const rig = this.switchRigs[i];
      const st = states[i];
      if (!st) continue;
      const angle = st.bladeLerp * 0.085 * rig.divergeSign;
      rig.bladeLeft.rotation.y = angle;
      rig.bladeRight.rotation.y = angle;
      rig.straightLampMat.emissiveIntensity = st.position === 'T1' ? 3.4 : 0.12;
      rig.divergeLampMat.emissiveIntensity = st.position === 'T2' ? 3.8 : 0.12;
      rig.lockLampMat.emissiveIntensity = st.lockedByUnitId !== null ? 4.2 : 0.08;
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
