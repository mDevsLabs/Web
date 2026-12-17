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


export interface MetroSwitchRig {
  bladeLeft: T.Group;
  bladeRight: T.Group;
  divergeSign: 1 | -1;
  primaryLampMat: T.MeshStandardMaterial;
  secondaryLampMat: T.MeshStandardMaterial;
  lockLampMat: T.MeshStandardMaterial;
}
export interface PsdWallRig {
  spec: MetroPsdWallSpec;
  leaves: { left: T.Mesh; right: T.Mesh; centerLocal: number }[];
  statusMat: T.MeshStandardMaterial;
  openProgress: number;
}
export interface EscalatorAnimRig {
  flight: MetroStairFlightSpec;
  downSteps: { mesh: T.Mesh; phaseOffset: number }[];
  upSteps: { mesh: T.Mesh; phaseOffset: number }[];
}
export interface SielDisplayRig {
  station: MetroStationSpec;
  direction: TramDirection;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: T.CanvasTexture;
  lastText: string;
}
export interface MetroTunnelFloorRect {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
}
export interface MetroBuilderCtx {
  root: T.Group;
  colliders: Box[];
  tunnelFloors: MetroTunnelFloorRect[];
  ownedGeos: T.BufferGeometry[];
  ownedMats: T.Material[];
  ownedTex: T.Texture[];
  psdRigs: PsdWallRig[];
  escalatorRigs: EscalatorAnimRig[];
  sielRigs: SielDisplayRig[];
  geo: <G extends T.BufferGeometry>(g: G) => G;
  mat: <M extends T.Material>(m: M) => M;
}

export function makeCanvasTex(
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

export function buildMetroStation(
    self: MetroBuilderCtx,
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
        self.ownedTex
      );
      const signMat = self.mat(
        new T.MeshStandardMaterial({
          color: 0xffffff,
          ...(signTex ? { map: signTex, emissiveMap: signTex } : {}),
          emissive: 0xffffff,
          emissiveIntensity: 0.95,
        })
      );
      const wallShift = -(METRO_PLATFORM_WIDTH * 0.5 - 0.16);
      for (const off of [-8.0, 2.0]) {
        const signMesh = new T.Mesh(self.geo(new T.PlaneGeometry(3.8, 0.84)), signMat);
        signMesh.position.set(
          pl.x + pl.faceX * wallShift + (isX ? off : 0),
          pl.y + METRO_PLATFORM_HEIGHT + 2.45,
          pl.z + pl.faceZ * wallShift + (isX ? 0 : off)
        );
        signMesh.rotation.y = Math.atan2(pl.faceX, pl.faceZ);
        self.root.add(signMesh);
      }

      // Panneau LED SIEL temps réel suspendu au-dessus du quai
      createSielDisplay(self, st, pl.direction, pl.x + (isX ? -2.0 : 0), pl.y + METRO_PLATFORM_HEIGHT + 3.05, pl.z + (isX ? 0 : -2.0), isX ? Math.PI / 2 : 0, mats.darkSteelMat);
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
      buildPsdWall(self, psd, batch, accentMat, mats.brushedSteelMat, mats.psdGlassMat);
    }

    // 5. Salle Mezzanine intermédiaire (-4,2 m) + 2 à 4 bouches d'accès indépendantes en surface
    if (st.hasMezzanine) {
      buildMezzanineAndEntrances(self, st, batch, accentMat, mats);
    }

    // 6. Volées d'escaliers internes (Mezzanine → Quais) + escalators animés
    for (const fl of st.internalFlights) {
      buildStairFlightVisual(self, fl, batch, accentMat, mats, false);
    }

    // 7. Couloirs souterrains (correspondances & accès dépôts conducteurs)
    for (const cor of st.corridors) {
      buildCorridorVisual(self, cor, batch, accentMat, mats);
    }
  }

export function createSielDisplay(
    self: MetroBuilderCtx,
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
    const housing = new T.Mesh(self.geo(new T.BoxGeometry(2.5, 0.72, 0.18)), frameMat);
    grp.add(housing);

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const tex = new T.CanvasTexture(canvas);
        tex.colorSpace = T.SRGBColorSpace;
        self.ownedTex.push(tex);
        const screenMat = self.mat(
          new T.MeshStandardMaterial({
            color: 0xffffff,
            map: tex,
            emissiveMap: tex,
            emissive: 0xffffff,
            emissiveIntensity: 1.15,
            roughness: 0.2,
          })
        );
        const front = new T.Mesh(self.geo(new T.PlaneGeometry(2.36, 0.62)), screenMat);
        front.position.z = 0.095;
        const back = new T.Mesh(self.geo(new T.PlaneGeometry(2.36, 0.62)), screenMat);
        back.position.z = -0.095;
        back.rotation.y = Math.PI;
        grp.add(front, back);
        self.sielRigs.push({ station, direction, canvas, ctx, texture: tex, lastText: '' });
      }
    }
    self.root.add(grp);
  }

export function buildPsdWall(
    self: MetroBuilderCtx,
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
    const statusMat = self.mat(
      new T.MeshStandardMaterial({ color: 0xffd5d5, emissive: 0xef4444, emissiveIntensity: 2.2 })
    );
    const leafGeo = self.geo(new T.BoxGeometry(isX ? doorHalf - 0.04 : 0.06, psdH - 0.12, isX ? 0.06 : doorHalf - 0.04));
    const lampGeo = self.geo(new T.BoxGeometry(isX ? 0.42 : 0.18, 0.09, isX ? 0.18 : 0.42));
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
      self.root.add(left, right, lamp);
      leaves.push({ left, right, centerLocal: c });
    }

    self.psdRigs.push({ spec: psd, leaves, statusMat, openProgress: 0 });
  }

export function buildMezzanineAndEntrances(
    self: MetroBuilderCtx,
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
      buildSurfaceEntrance(self, st, ent, batch, accentMat, mats);
    }
  }

export function buildSurfaceEntrance(
    self: MetroBuilderCtx,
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
    buildStairFlightVisual(self, ent.flight, batch, accentMat, mats, true);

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
      self.ownedTex
    );
    const totemMat = self.mat(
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
    const totemHead = new T.Mesh(self.geo(new T.BoxGeometry(0.9, 1.32, 0.16)), totemMat);
    totemHead.position.set(tx, pY + 3.75, tz);
    totemHead.rotation.y = Math.atan2(-ent.dirX, -ent.dirZ);
    self.root.add(totemHead);
  }

export function buildStairFlightVisual(
    self: MetroBuilderCtx,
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
    const underSlab = new T.Mesh(self.geo(new T.BoxGeometry(fl.width + 0.9, 0.45, slopeLen)), mats.darkFloorMat);
    underGrp.add(underSlab);
    // Pour les escaliers internes, ajoute un plafond incliné lumineux à +3,4 m au-dessus des marches
    if (!sealedToSurface) {
      const ceilSlab = new T.Mesh(self.geo(new T.BoxGeometry(fl.width + 0.9, 0.32, slopeLen)), mats.tunnelConcreteMat);
      ceilSlab.position.y = 3.55;
      const ledStrip = new T.Mesh(self.geo(new T.BoxGeometry(0.24, 0.06, slopeLen - 1.0)), mats.ledCeilingMat);
      ledStrip.position.y = 3.36;
      underGrp.add(ceilSlab, ledStrip);
    }
    self.root.add(underGrp);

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
        const rail = new T.Mesh(self.geo(new T.BoxGeometry(0.11, railH, balLen)), mats.brushedSteelMat);
        rail.position.set(-bLat, railH * 0.5, 0);
        const hand = new T.Mesh(self.geo(new T.BoxGeometry(0.14, 0.08, balLen + 0.12)), mats.darkSteelMat);
        hand.position.set(-bLat, railH + 0.02, 0);
        balGrp.add(rail, hand);
      }
      // Flèche lumineuse couleur ligne indiquant les escalators
      const trim = new T.Mesh(self.geo(new T.BoxGeometry(0.06, 0.08, balLen - 0.2)), accentMat);
      trim.position.set(0, 0.14, 0);
      balGrp.add(trim);
      self.root.add(balGrp);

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
      const stepGeo = self.geo(new T.BoxGeometry(alongX ? run * 1.05 : laneW, 0.16, alongX ? laneW : run * 1.05));
      const downSteps: EscalatorAnimRig['downSteps'] = [];
      const upSteps: EscalatorAnimRig['upSteps'] = [];
      for (let k = 0; k < stepCount; k++) {
        const phase = k / stepCount;
        const mDown = new T.Mesh(stepGeo, mats.escalatorStepMat);
        const mUp = new T.Mesh(stepGeo, mats.escalatorStepMat);
        mDown.position.set(fl.topX + dx * phase + rx * downLat, fl.topY + dy * phase - 0.08, fl.topZ + dz * phase + rz * downLat);
        mUp.position.set(fl.topX + dx * phase + rx * upLat, fl.topY + dy * phase - 0.08, fl.topZ + dz * phase + rz * upLat);
        self.root.add(mDown, mUp);
        downSteps.push({ mesh: mDown, phaseOffset: phase });
        upSteps.push({ mesh: mUp, phaseOffset: phase });
      }
      self.escalatorRigs.push({ flight: fl, downSteps, upSteps });
    }
  }

export function buildCorridorVisual(
    self: MetroBuilderCtx,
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
