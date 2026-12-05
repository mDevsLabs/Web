import { wallet } from '../../../lib/game/shop-catalog.js';
import { ACHIEVEMENTS } from '../../quests/achievements.ts';
import { getQuestCatalogSync } from '../../quests/quest-catalog.ts';
import { quetesActives, type QueteActiveBW } from '../../quests/quest-types.ts';
import type { Profile } from '../../types.ts';
import { icon } from '../icons.ts';

function questCard(q: QueteActiveBW) {
  const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.objectif)) * 100));
  return `<article class="bw-quest-card ${q.completed ? 'ready' : ''} ${q.claimed ? 'claimed' : ''}">
    <div class="bw-quest-head">
      <span class="bw-quest-tag">${q.portee === 'daily' ? 'QUOTIDIENNE' : 'HEBDOMADAIRE'} · ${q.id.toUpperCase()}</span>
      <span class="bw-quest-reward">+${q.recompenseBw} BW · +${q.recompenseXp} XP</span>
    </div>
    <h3>${q.titre}</h3>
    <p>${q.description}</p>
    <div class="bw-quest-bar">
      <i><b style="width:${pct}%"></b></i>
      <span>${q.progress} / ${q.objectif}</span>
    </div>
    <div class="bw-quest-actions">
      ${
        q.claimed
          ? `<span class="bw-quest-done">RÉCLAMÉE ✓</span>`
          : q.completed
            ? `<button type="button" class="primary-button" data-claim-quest="${q.cle}">RÉCLAMER +${q.recompenseBw} BW ${icon('arrow')}</button>`
            : `<span class="bw-quest-pending">EN COURS · ${pct} %</span>`
      }
    </div>
  </article>`;
}

export function questsMarkup(profile: Profile) {
  const catalog = getQuestCatalogSync();
  const { daily, weekly, jour, semaine } = quetesActives(catalog, profile);
  const unlockedMap = profile.achievements ?? {};
  const unlockedCount = ACHIEVEMENTS.filter((a) => Boolean(unlockedMap[a.id])).length;

  return `<section class="sub-screen quests-screen">
    <div class="eyebrow"><span class="line"></span> CONTRATS ROTATIFS &amp; SUCCÈS</div>
    <div class="store-heading">
      <div>
        <h1 class="page-title">QUÊTES &amp; SUCCÈS<span>.</span></h1>
        <p class="page-intro">5 missions quotidiennes et 5 missions hebdomadaires renouvelées régulièrement, plus ${ACHIEVEMENTS.length} succès permanents.</p>
      </div>
      <div class="credit-card">
        <small>VOTRE SOLDE</small>
        <b>${wallet(profile).toLocaleString('fr-FR')} <em>BW</em></b>
        <span>Jour ${jour} · Semaine ${semaine}</span>
      </div>
    </div>

    <div class="section-row">
      <h2><span>01</span> QUÊTES QUOTIDIENNES (5 TIRÉES SUR 200)</h2>
      <span class="quiet">RENOUVELLEMENT CHAQUE JOUR À 00:00 (PARIS)</span>
    </div>
    <div class="bw-quest-grid">
      ${daily.map(questCard).join('')}
    </div>

    <div class="section-row">
      <h2><span>02</span> QUÊTES HEBDOMADAIRES (5 TIRÉES SUR 200)</h2>
      <span class="quiet">RENOUVELLEMENT CHAQUE LUNDI (SEMAINE ${semaine})</span>
    </div>
    <div class="bw-quest-grid">
      ${weekly.map(questCard).join('')}
    </div>

    <div class="section-row">
      <h2><span>03</span> SUCCÈS PERMANENTS (${unlockedCount} / ${ACHIEVEMENTS.length})</h2>
      <span class="quiet">PRIMES UNIQUES EN BW &amp; XP</span>
    </div>
    <div class="bw-achievements-grid">
      ${ACHIEVEMENTS.map((a) => {
        const done = Boolean(unlockedMap[a.id]);
        return `<article class="bw-ach-card ${done ? 'unlocked' : ''}">
          <div class="bw-ach-head">
            <span class="tiny-overline">${a.categorie.toUpperCase()}</span>
            <strong>${done ? 'DÉBLOQUÉ ✓' : `+${a.recompenseBw} BW`}</strong>
          </div>
          <h3>${a.titre}</h3>
          <p>${a.description}</p>
        </article>`;
      }).join('')}
    </div>
  </section>`;
}
