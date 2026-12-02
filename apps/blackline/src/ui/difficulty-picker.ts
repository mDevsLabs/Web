/**
 * Sélecteur de difficulté BlackWorld (Facile / Normal / Difficile), partagé par
 * l'accueil et le menu pause : le choix est sauvegardé dans le profil et appliqué
 * immédiatement à la partie en cours, sans la recharger.
 */

import {
  BLACKWORLD_DIFFICULTIES,
  BLACKWORLD_DIFFICULTY_PROFILES,
  type BlackWorldDifficulty,
  normalizeBlackWorldDifficulty,
  scaleShopPrice,
} from '../blackworld/difficulty.ts';
import { SHOP_ITEMS } from '../../lib/game/shop-catalog.js';
import { normalizeBlackWorldSave, queueProfileSave } from '../storage.ts';
import type { UI } from '../ui.ts';

export function difficultyPickerMarkup(current: unknown, compact = false): string {
  const active = normalizeBlackWorldDifficulty(current);
  const buttons = BLACKWORLD_DIFFICULTIES.map((id) => {
    const p = BLACKWORLD_DIFFICULTY_PROFILES[id];
    const on = id === active;
    return `<button type="button" role="radio" aria-checked="${on}" class="bw-difficulty-option${on ? ' active' : ''}" data-bw-difficulty="${id}" title="${p.description}">${p.label.toUpperCase()}</button>`;
  }).join('');
  const hint = compact ? '' : `<small class="bw-difficulty-hint">${BLACKWORLD_DIFFICULTY_PROFILES[active].description}</small>`;
  return `<div class="bw-difficulty${compact ? ' compact' : ''}"><span class="tiny-overline">DIFFICULTÉ</span><div class="bw-difficulty-options" role="radiogroup" aria-label="Difficulté BlackWorld">${buttons}</div>${hint}</div>`;
}

/** Branche les boutons du sélecteur contenus dans `root` ; met à jour l'affichage sans rerendu complet. */
export function bindDifficultyPicker(root: ParentNode, onChange: (difficulty: BlackWorldDifficulty) => void): void {
  const options = root.querySelectorAll<HTMLButtonElement>('[data-bw-difficulty]');
  for (const button of options) {
    button.onclick = () => {
      const next = normalizeBlackWorldDifficulty(button.dataset.bwDifficulty);
      for (const b of options) {
        const on = b.dataset.bwDifficulty === next;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', String(on));
      }
      const hint = button.closest('.bw-difficulty')?.querySelector('.bw-difficulty-hint');
      if (hint) hint.textContent = BLACKWORLD_DIFFICULTY_PROFILES[next].description;
      onChange(next);
    };
  }
}

/** Sauvegarde le choix dans le profil et l'applique tout de suite à la partie en cours. */
export function applyBlackWorldDifficulty(ui: UI, difficulty: BlackWorldDifficulty): void {
  const bw = (ui.profile.blackworld = normalizeBlackWorldSave(ui.profile.blackworld, ui.profile.collection));
  if (bw.difficulty === difficulty) return;
  bw.difficulty = difficulty;
  queueProfileSave(ui.profile);
  ui.game?.setBlackWorldDifficulty(difficulty);
  ui.game?.audio.ui();
}

/** Prix boutique d'un article selon la difficulté choisie (undefined si article inconnu). */
export function shopPriceFor(itemId: string, difficulty: unknown): number | undefined {
  const item = SHOP_ITEMS.find((s) => s.id === itemId);
  return item ? scaleShopPrice(item.price, difficulty) : undefined;
}
