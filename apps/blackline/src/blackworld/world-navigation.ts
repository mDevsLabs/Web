/**
 * Navigation hiérarchique pour le monde ouvert Blackowl (1 000 × 1 000 m).
 * Graphe macro orthogonal (trottoirs, passages piétons, places, devantures)
 * avec vérification de ligne de vue optionnelle et inclusion du nœud d'entrée
 * pour empêcher les PNJ de couper en diagonale à travers les bâtiments.
 */

import { distance, visible } from '../math.ts';
import type { Prop, Vec2 } from '../types.ts';
import type { MacroNavNode } from './city-generator.ts';
import { crossesPlayerHousePerimeter } from './player-house-layout.ts';

export function segmentClear(a: Vec2, b: Vec2, props?: Prop[]): boolean {
  if (crossesPlayerHousePerimeter(a.x, a.z, b.x, b.z)) return false;
  if (!props) return true;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return true;
  // Vérifie 3 hauteurs (jardinières/buissons bas, buste, couronnes basses de sapins)
  // ainsi qu'un couloir cylindrique ±0,34 m afin que les PNJ ne rasent jamais la végétation ou les poteaux.
  const nx = (-dz / len) * 0.34;
  const nz = (dx / len) * 0.34;
  for (const h of [0.55, 1.12, 1.52]) {
    if (!visible({ x: a.x, y: h, z: a.z }, { x: b.x, y: h, z: b.z }, props)) return false;
  }
  for (const side of [-1, 1] as const) {
    const ox = nx * side;
    const oz = nz * side;
    if (!visible({ x: a.x + ox, y: 0.95, z: a.z + oz }, { x: b.x + ox, y: 0.95, z: b.z + oz }, props)) return false;
    if (!visible({ x: a.x + ox, y: 1.48, z: a.z + oz }, { x: b.x + ox, y: 1.48, z: b.z + oz }, props)) return false;
  }
  return true;
}

export class WorldNavigation {
  constructor(readonly nodes: readonly MacroNavNode[]) {}

  nearestNode(p: Vec2, props?: Prop[]): number {
    let bestVisible = -1;
    let bestVisibleD = Infinity;
    let bestAny = -1;
    let bestAnyD = Infinity;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const dx = n.x - p.x;
      const dz = n.z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestAnyD) {
        bestAnyD = dSq;
        bestAny = i;
      }
      if (props && dSq < bestVisibleD && dSq < 130 * 130) {
        if (segmentClear(p, n, props)) {
          bestVisibleD = dSq;
          bestVisible = i;
        }
      }
    }
    return bestVisible >= 0 ? bestVisible : bestAny;
  }

  /**
   * Calcule un itinéraire macro A* entre deux points de Blackowl.
   * Si `props` est fourni, vérifie la ligne de vue directe avant tout raccourci
   * et inclut le nœud de départ si le chemin direct vers le second point est bloqué.
   */
  path(from: Vec2, to: Vec2, props?: Prop[]): Vec2[] {
    const directDist = distance(from, to);
    if (directDist < 22 && segmentClear(from, to, props)) {
      return [{ x: to.x, z: to.z }];
    }

    const start = this.nearestNode(from, props);
    const goal = this.nearestNode(to, props);
    if (start < 0 || goal < 0) return [{ x: to.x, z: to.z }];
    if (start === goal) {
      const sn = this.nodes[start];
      if (props && directDist > 4 && !segmentClear(from, to, props)) {
        return [{ x: sn.x, z: sn.z }, { x: to.x, z: to.z }];
      }
      return [{ x: to.x, z: to.z }];
    }

    const n = this.nodes.length;
    const g = new Float32Array(n).fill(Infinity);
    const f = new Float32Array(n).fill(Infinity);
    const parent = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const open: number[] = [start];
    const goalNode = this.nodes[goal];

    g[start] = 0;
    f[start] = distance(this.nodes[start], goalNode);

    let found = false;
    while (open.length) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (f[open[i]] < f[open[bestIdx]]) bestIdx = i;
      }
      const current = open[bestIdx];
      open.splice(bestIdx, 1);
      if (closed[current]) continue;
      closed[current] = 1;
      if (current === goal) {
        found = true;
        break;
      }
      const curNode = this.nodes[current];
      for (const nb of curNode.neighbors) {
        if (closed[nb]) continue;
        let step = distance(curNode, this.nodes[nb]);
        // Pondération de risque : une arête dont la ligne de vue est masquée (végétation,
        // muret, véhicule) coûte plus cher, sans être interdite — A* préfère un trajet
        // dégagé mais emprunte l'arête masquée en dernier recours.
        if (props && !segmentClear(curNode, this.nodes[nb], props)) step += 6;
        const tentative = g[current] + step;
        if (tentative < g[nb]) {
          g[nb] = tentative;
          f[nb] = tentative + distance(this.nodes[nb], goalNode);
          parent[nb] = current;
          open.push(nb);
        }
      }
    }

    if (!found) return [{ x: to.x, z: to.z }];

    const chain: Vec2[] = [];
    let cur = goal;
    let safety = 0;
    while (cur >= 0 && safety++ < n) {
      chain.push({ x: this.nodes[cur].x, z: this.nodes[cur].z });
      if (cur === start) break;
      cur = parent[cur];
    }
    chain.reverse();

    // Si le joueur/PNJ voit déjà directement le 2e point (ou est collé au 1er), on saute le 1er
    // pour éviter un demi-tour inutile ; sinon on le garde pour contourner proprement les murs.
    if (chain.length >= 2) {
      const dFirst = distance(from, chain[0]);
      const canSkipFirst =
        (dFirst < 2.8 && segmentClear(from, chain[1], props)) ||
        (props ? segmentClear(from, chain[1], props) : dFirst < 8);
      if (canSkipFirst) chain.shift();
    }

    // Ajoute la destination exacte si elle n'est pas confondue avec le dernier nœud
    const last = chain[chain.length - 1];
    if (!last || distance(last, to) > 0.5) {
      chain.push({ x: to.x, z: to.z });
    }
    return chain;
  }
}
