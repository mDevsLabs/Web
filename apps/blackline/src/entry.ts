// Point d'entrée du jeu : le montage partagé par l'application autonome et par
// l'hôte mAI.
//
// POURQUOI UN POINT D'ENTRÉE UNIQUE
//
// Deux consommateurs, deux contextes :
//
// - `src/main.ts` : l'application autonome (Electron, Capacitor, `index.html`
//   du dépôt). Elle possède le document, et le jeu est monté dans son `#app`.
//
// - L'hôte mAI (`app/(chat)/blackline`) : la page fournit un conteneur
//   `.blackline-root` et charge ce module.
//
// Le montage lui-même — moteur, écran de chargement, garde d'orientation,
// gestion de l'erreur WebGL — est IDENTIQUE dans les deux cas. Seule la
// racine change. Extraire ce code ici évite d'avoir deux montages qui
// divergent : le bug « l'un marche, l'autre non » serait quasi certain.
//
// LE MOTEUR RESTE PARESSEUX
//
// `import('./game.ts')` est dynamique, et le reste : le chunk `game` (84 Ko)
// et `three-core` (522 Ko) ne sont demandés qu'au montage. C'est une exigence
// de `scripts/check-bundle.mjs` (« the engine is loaded before the interface »
// doit être FAUX) : le menu doit s'afficher avant que le moteur arrive.

import { isTouchDevice } from './input.ts';
import { installLandscapeGuard } from './landscape.ts';
import { loadingProgress, nextPaint } from './preload.ts';
import type { BootMetrics } from './game/perf-telemetry.ts';
import { clearRoot, setRoot, toggleRootClass } from './root.ts';
import { disposeArsenalViewer } from './ui/weapon-viewer.ts';
import { loadProfile, loadSettings, flushProfileSave, saveSettings, normalizeSettings, installStorageFlushListeners } from './storage.ts';
import type { Settings } from './types.ts';
import { preloadMenuPages } from './ui/page-loader.ts';
import { UI } from './ui.ts';
import { blackworldLogo } from './ui/brand-logos.ts';

/**
 * Instance montée courante, et sa fonction de libération.
 *
 * Le moteur n'est chargé qu'au montage, et il ne peut pas être « déchargé »
 * par le JavaScript : ce qui peut l'être, en revanche, c'est la mémoire
 * qu'il occupe — tampon GPU, textures, contexte WebGL. C'est le rôle de
 * cette référence : elle permet à l'hôte de demander la libération quand il
 * quitte la page.
 *
 * `dispose` est structurel et non typé : `Game` est importé dynamiquement,
 * son type n'est donc pas disponible ici sans charger le moteur.
 */
let mounted: { dispose: () => void } | null = null;

/**
 * Identifiant du cycle de montage. `unmountBlackline` l'incrémente : une
 * promesse de montage encore en vol (nextPaint, import dynamique, préchargement
 * GPU) voit alors qu'elle n'est plus courante et libère immédiatement ce
 * qu'elle a créé.
 */
let mountGeneration = 0;

/** Nettoyage du montage en vol (BL-23) : accessible immédiatement par `unmountBlackline`. */
let inFlightCleanup: (() => void) | null = null;

/**
 * Démonte le jeu monté et libère la mémoire du moteur.
 *
 * Contrat d'instance unique (BL-24) : une seule instance active à la fois.
 * Un second `mountBlackline()` démonte proprement la précédente avant de
 * créer le nouveau contexte WebGL.
 */
export function unmountBlackline(): void {
  mountGeneration += 1;
  // BL-04 : vide de façon synchrone toute sauvegarde en attente AVANT le démontage.
  flushProfileSave();

  const pendingCleanup = inFlightCleanup;
  inFlightCleanup = null;
  const instance = mounted;
  mounted = null;

  // BL-18 : chaque étape est protégée par try/finally pour garantir la libération complète.
  try {
    try {
      pendingCleanup?.();
    } catch (error) {
      console.error('BLACKLINE pending cleanup failed', error);
    }
    try {
      disposeArsenalViewer();
    } catch (error) {
      console.error('BLACKLINE arsenal viewer dispose failed', error);
    }
    if (instance) {
      try {
        instance.dispose();
      } catch (error) {
        console.error('BLACKLINE unmount failed', error);
      }
    }
  } finally {
    // BL-27 : retire les métriques de boot de `window` et nettoie la racine.
    if (typeof window !== 'undefined') {
      delete (window as Window & { __BLACKLINE_BOOT_METRICS__?: BootMetrics }).__BLACKLINE_BOOT_METRICS__;
    }
    clearRoot();
  }
}

export type MountOptions = {
  /** Conteneur du jeu (canvas + interface). Obligatoire hors mode autonome. */
  container?: HTMLElement;
  /** Élément recevant les superpositions du jeu. Par défaut : la racine. */
  overlay?: HTMLElement;
  /** Racine du jeu (classes/variables CSS). Obligatoire hors mode autonome. */
  root?: HTMLElement;
  /** Réglages imposés par l'hôte (base de données). Ils PRIMENT sur le local. */
  settings?: Record<string, unknown>;
  /** Mode économie batterie signalé par l'hôte (remplace l'observation de `<html>`). */
  batterySaver?: boolean;
  /** Active les journaux de boot détaillés en console (BL-89). */
  debug?: boolean;
};

function isStandaloneMode(): boolean {
  return typeof document !== 'undefined' && document.body?.dataset?.blacklineStandalone === 'true';
}

function isDebugEnabled(options: MountOptions): boolean {
  if (options.debug === true) return true;
  if (typeof window === 'undefined') return false;
  try {
    if (window.location?.search?.includes('blackline_debug=1')) return true;
    return localStorage.getItem('blackline-debug') === '1';
  } catch {
    return false;
  }
}

function preparerConteneur(conteneur: HTMLElement): {
  app: HTMLElement;
  canvas: HTMLCanvasElement;
} {
  let canvas = conteneur.querySelector<HTMLCanvasElement>('#game-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'game-canvas';
    // BL-88 : rôle img explicite avec description courte sur le canvas 3D.
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Scène 3D interactive BLACKWORLD et BLACKLINE');
    conteneur.appendChild(canvas);
  }

  let app = conteneur.querySelector<HTMLElement>('#app');
  if (!app) {
    app = document.createElement('div');
    app.id = 'app';
    conteneur.appendChild(app);
  }

  if (!conteneur.querySelector('#boot')) {
    const boot = document.createElement('div');
    boot.id = 'boot';
    boot.innerHTML =
      `<div class="boot-emblem">${blackworldLogo('boot')}</div><p>BLACKWORLD</p>` +
      '<div class="boot-bar" role="progressbar" aria-label="Préchargement du jeu" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:0%"></i></div>' +
      '<output>0 %</output>';
    conteneur.appendChild(boot);
  }

  return { app, canvas };
}

const CLES_PROTO_INTERDITES = new Set(['__proto__', 'constructor', 'prototype']);

/** Fusionne un patch hôte sur les réglages sans toucher au prototype. */
function mergeHoteSettings(base: Settings, patch: unknown): Record<string, unknown> {
  const cible: Record<string, unknown> = { ...base };
  if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
    for (const cle of Object.keys(patch as Record<string, unknown>)) {
      if (CLES_PROTO_INTERDITES.has(cle)) continue;
      const valeur = (patch as Record<string, unknown>)[cle];
      if (valeur === undefined) continue;
      cible[cle] = valeur;
    }
  }
  if (typeof cible.avatarUrl === 'string') cible.avatarUrl = cible.avatarUrl.slice(0, 2048);
  if (typeof cible.callsign === 'string') cible.callsign = cible.callsign.slice(0, 18);
  return cible;
}

function isWebglError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /webgl|context|shader|gpu/i.test(msg);
}

export async function mountBlackline(
  options: MountOptions = {}
): Promise<UI | null> {
  // BL-21 : hors mode autonome, `container` et `root` sont obligatoires pour ne
  // jamais polluer `document.body` ou `document.documentElement` de l'hôte.
  const standalone = isStandaloneMode();
  if (!standalone && (!options.container || !options.root)) {
    throw new Error(
      'BLACKLINE : options.container et options.root sont obligatoires hors mode autonome (ne jamais monter sur document.body / <html>).'
    );
  }

  const conteneur = options.container ?? document.body;
  const rootEl = options.root ?? document.documentElement;
  if (!conteneur || !rootEl) {
    throw new Error('BLACKLINE : aucun conteneur ou racine de montage disponible.');
  }

  // BL-04 / BL-19 / BL-24 : vide les sauvegardes en attente et libère toute instance
  // précédente AVANT de préparer le nouveau montage (instance unique garantie).
  flushProfileSave();
  if (inFlightCleanup) {
    try { inFlightCleanup(); } catch { /* best-effort */ }
    inFlightCleanup = null;
  }
  if (mounted) {
    const prev = mounted;
    mounted = null;
    try { disposeArsenalViewer(); } catch { /* best-effort */ }
    try { prev.dispose(); } catch (error) { console.error('BLACKLINE previous instance dispose failed', error); }
  }

  const generation = ++mountGeneration;
  const isCurrent = () => generation === mountGeneration;
  const debugBoot = isDebugEnabled(options);

  installStorageFlushListeners();

  const { app, canvas } = preparerConteneur(conteneur);
  setRoot(rootEl, options.overlay);

  const mobile = isTouchDevice();
  toggleRootClass('touch-device', mobile);

  const settings = loadSettings(mobile);
  if (options.settings) {
    const fusionnees = normalizeSettings(mergeHoteSettings(settings, options.settings), mobile);
    for (const cle of Object.keys(fusionnees)) {
      if (CLES_PROTO_INTERDITES.has(cle)) continue;
      (settings as unknown as Record<string, unknown>)[cle] = (fusionnees as unknown as Record<string, unknown>)[cle];
    }
  }
  if (options.batterySaver === true) {
    settings.batterySaver = true;
  }

  // BL-04 : `flushProfileSave()` a déjà tourné en tête de montage, le profil relu est frais.
  const profile = loadProfile();
  const ui = new UI(app, settings, profile, mobile);
  ui.engineReady = false;
  ui.menu();

  // BL-08 : bandeau d'erreur de stockage persistant unique dans les deux modes (intégré & autonome).
  const setStorageBanner = (active: boolean) => {
    let bannerEl = app.querySelector<HTMLElement>('#storage-error-banner');
    if (!active) {
      bannerEl?.remove();
      return;
    }
    if (!bannerEl) {
      bannerEl = document.createElement('div');
      bannerEl.id = 'storage-error-banner';
      bannerEl.className = 'notice visible';
      bannerEl.setAttribute('role', 'alert');
      bannerEl.textContent =
        'Espace de stockage indisponible : votre progression risque de ne pas être enregistrée. Exportez votre sauvegarde JSON depuis le Guide.';
      app.appendChild(bannerEl);
    }
  };
  const onStorageError = () => {
    if (isCurrent()) setStorageBanner(true);
  };
  const onStorageRecovered = () => {
    if (isCurrent()) setStorageBanner(false);
  };
  window.addEventListener('blackline:storage-error', onStorageError);
  window.addEventListener('blackline:storage-recovered', onStorageRecovered);

  const onProfileUpdated = ((event: CustomEvent<{ avatarUrl?: string | null; callsign?: string }>) => {
    if (!isCurrent()) return;
    const detail = event.detail;
    if (!detail || typeof detail !== 'object') return;
    if (typeof detail.callsign === 'string' && detail.callsign.trim()) {
      settings.callsign = detail.callsign.trim().slice(0, 18);
      if (ui.game) {
        ui.game.player.name = settings.callsign;
      }
    }
    if (detail.avatarUrl !== undefined) {
      // BL-06 : revalide et borne `avatarUrl` (2048 car., schéma sûr) via `normalizeSettings`.
      const normalized = normalizeSettings({ ...settings, avatarUrl: detail.avatarUrl ?? '' }, mobile);
      if (normalized.avatarUrl) {
        settings.avatarUrl = normalized.avatarUrl;
      } else {
        delete settings.avatarUrl;
      }
    }
    saveSettings(settings);
    const prof = app.querySelector<HTMLElement>('.profile');
    if (prof) {
      prof.innerHTML = ui.profileMarkup();
    }
  }) as EventListener;
  window.addEventListener('blackline:profile-updated', onProfileUpdated);

  // BL-21 : plus aucun MutationObserver sur `document.documentElement` ; économie batterie
  // transmise via `options.batterySaver` ou l'événement `blackline:host-economy`.
  const baseBatterySaver = settings.batterySaver;
  const syncHostEconomy = (active: boolean) => {
    if (!isCurrent()) return;
    const nextSaver = Boolean(baseBatterySaver || active);
    if (settings.batterySaver === nextSaver) return;
    settings.batterySaver = nextSaver;
    ui.game?.applySettings(settings);
  };
  const onHostEconomy = ((event: CustomEvent<{ economy?: boolean }>) => {
    syncHostEconomy(Boolean(event.detail?.economy));
  }) as EventListener;
  window.addEventListener('blackline:host-economy', onHostEconomy);

  // BL-07 : rechargement / avertissement en cas d'écriture concurrente par un autre onglet.
  const onExternalStorageChange = ((event: CustomEvent<{ key?: string }>) => {
    if (!isCurrent()) return;
    if (event.detail?.key === 'blackline-profile-v1') {
      const fresh = loadProfile();
      Object.assign(ui.profile, fresh);
      if (ui.game) ui.game.syncEquipment(ui.profile);
      if (ui.state === 'menu') ui.menu(true);
      ui.notice('Profil mis à jour depuis un autre onglet.');
    }
  }) as EventListener;
  window.addEventListener('blackline:external-storage-change', onExternalStorageChange);

  const updateOrientation = installLandscapeGuard(mobile, app, () => ui.game);
  let bootRemoveTimer: ReturnType<typeof window.setTimeout> | undefined;
  let listenersCleaned = false;
  const cleanupListeners = () => {
    if (listenersCleaned) return;
    listenersCleaned = true;
    if (bootRemoveTimer !== undefined) {
      window.clearTimeout(bootRemoveTimer);
      bootRemoveTimer = undefined;
    }
    window.removeEventListener('blackline:storage-error', onStorageError);
    window.removeEventListener('blackline:storage-recovered', onStorageRecovered);
    window.removeEventListener('blackline:profile-updated', onProfileUpdated);
    window.removeEventListener('blackline:host-economy', onHostEconomy);
    window.removeEventListener('blackline:external-storage-change', onExternalStorageChange);
    updateOrientation.dispose();
  };
  inFlightCleanup = cleanupListeners;

  const bootStartedAt = performance.now();
  const bootStages: { value: number; label: string; atMs: number }[] = [];
  if (typeof window !== 'undefined') {
    (window as Window & { __BLACKLINE_BOOT_METRICS__?: BootMetrics }).__BLACKLINE_BOOT_METRICS__ = {
      startedAt: bootStartedAt,
    };
  }
  const recordBootMetric = (key: keyof BootMetrics, ms: number) => {
    if (typeof window === 'undefined') return;
    const store = (window as Window & { __BLACKLINE_BOOT_METRICS__?: BootMetrics }).__BLACKLINE_BOOT_METRICS__;
    if (store) store[key] = Math.round(ms * 10) / 10;
  };
  const status = loadingProgress((value, label) => {
    if (!isCurrent()) return;
    bootStages.push({ value, label, atMs: Math.round((performance.now() - bootStartedAt) * 10) / 10 });
    const boot = conteneur.querySelector<HTMLElement>('#boot');
    if (!boot) return;
    const text = boot.querySelector('#boot-status');
    if (text) text.textContent = label;
    boot.querySelector('i')?.style.setProperty('width', value + '%');
    boot
      .querySelector('[role="progressbar"]')
      ?.setAttribute('aria-valuenow', String(value));
    const number = boot.querySelector('output');
    if (number) number.textContent = value + ' %';
  });

  let localGame: { dispose: () => void } | null = null;
  try {
    status(5, 'CHARGEMENT DU MOTEUR 3D');
    await nextPaint();
    if (!isCurrent()) {
      cleanupListeners();
      return null;
    }
    const tImport = performance.now();
    const [{ Game }, { preloadCriticalAssets, preloadDeferredAssets }] = await Promise.all([
      import('./game.ts'),
      import('./asset-preload.ts'),
    ]);
    recordBootMetric('importEngineMs', performance.now() - tImport);
    if (!isCurrent()) {
      cleanupListeners();
      return null;
    }
    status(20, 'PRÉPARATION DES TEXTURES CRITIQUES');
    const lowEnd = settings.quality === 'performance' || (settings.quality === 'auto' && mobile);
    const tPreload = performance.now();
    await preloadCriticalAssets(profile, (fraction, label) =>
      status(20 + fraction * 30, label),
      lowEnd
    );
    recordBootMetric('preloadAssetsMs', performance.now() - tPreload);
    await nextPaint();
    if (!isCurrent()) {
      cleanupListeners();
      return null;
    }
    const tConstruct = performance.now();
    const game = new Game(
      canvas,
      settings,
      {
        end: (r) => ui.end(r),
        event: (type, data) => ui.event(type, data),
        hud: (data) => ui.hud(data),
        performance: (fps, resolution, stats) => ui.performance(fps, resolution, stats),
        state: (s) => ui.stateChanged(s),
      },
      mobile,
      conteneur
    );
    localGame = game;
    recordBootMetric('gameConstructMs', performance.now() - tConstruct);

    const disposeInstance = () => {
      try {
        try { disposeArsenalViewer(); } catch { /* best-effort */ }
        try { game.dispose(); } catch { /* best-effort */ }
        ui.game = null;
        try { ui.dispose(); } catch { /* best-effort */ }
      } finally {
        cleanupListeners();
      }
    };
    // BL-19 : enregistre `mounted` immédiatement après la construction pour qu'un
    // échec ultérieur ou un démontage concurrent puisse toujours libérer le moteur.
    mounted = { dispose: disposeInstance };
    inFlightCleanup = null;

    if (!isCurrent()) {
      mounted = null;
      disposeInstance();
      return null;
    }

    ui.setGame(game);
    game.applySettings(settings);
    updateOrientation.update();

    status(55, 'PRÉCHAUFFAGE ARME & OPÉRATEUR');
    const tWarmup = performance.now();
    try {
      await game.warmupCritical((progress, label) => status(55 + progress * 40, label));
    } catch {
      ui.notice(
        'Préparation graphique partielle : les éléments restants seront chargés pendant le jeu.'
      );
    }
    recordBootMetric('warmupCriticalMs', performance.now() - tWarmup);
    if (!isCurrent()) {
      return null;
    }
    ui.engineReady = true;
    recordBootMetric('menuClickableMs', performance.now() - bootStartedAt);
    status(100, 'PRÊT POUR L’OPÉRATION');
    ui.menu();
    conteneur.querySelector('#boot')?.classList.add('done');
    // BL-23 : garde le timer de suppression de `#boot` par génération.
    bootRemoveTimer = window.setTimeout(() => {
      bootRemoveTimer = undefined;
      if (isCurrent()) conteneur.querySelector('#boot')?.remove();
    }, 400);

    // BL-63 : plus de préchargement idle de `quests-catalog` / `blackworld-data` au menu.
    void preloadMenuPages(() => ui.state === 'menu' && isCurrent(), settings.batterySaver);

    const tDeferred = performance.now();
    void (async () => {
      try {
        const deferredTextures = await preloadDeferredAssets(profile, lowEnd, isCurrent);
        if (!isCurrent()) return;
        const { calibrationMs } = await game.warmupDeferred(isCurrent, deferredTextures);
        recordBootMetric('calibrationMs', calibrationMs);
        recordBootMetric('warmupDeferredMs', performance.now() - tDeferred);
        if (debugBoot && typeof window !== 'undefined') {
          const store = (window as Window & { __BLACKLINE_BOOT_METRICS__?: BootMetrics }).__BLACKLINE_BOOT_METRICS__;
          console.info('[BLACKLINE:boot]', { ...store, stages: bootStages });
        }
      } catch {
        // Warmup différé best-effort : le menu et le jeu restent disponibles.
      }
    })();
    return ui;
  } catch (error) {
    if (localGame) {
      if (mounted) {
        const inst = mounted;
        mounted = null;
        try { inst.dispose(); } catch { /* best-effort */ }
      } else {
        try { localGame.dispose(); } catch { /* best-effort */ }
      }
      localGame = null;
    }
    inFlightCleanup = null;
    cleanupListeners();
    conteneur.querySelector('#boot')?.remove();
    console.error('BLACKLINE initialization failed', error);
    if (isCurrent()) clearRoot();
    ui.engineReady = false;
    ui.notice(
      isWebglError(error)
        ? 'WebGL 2 est nécessaire. Activez l’accélération graphique de votre navigateur puis rechargez le jeu.'
        : 'Impossible de démarrer le moteur 3D. Réessayez ou rechargez la page.'
    );
    canvas.style.background = '#1c2823';
    return null;
  }
}

/**
 * Branche les événements globaux de l'application autonome.
 *
 * L'hôte mAI ne s'en sert pas : il gère lui-même la suspension en arrière-plan
 * et la touche « retour ».
 */
export function bindNativeEvents(ui: UI): () => void {
  const onStorageError = () =>
    ui.notice(
      'Espace de stockage indisponible. Exportez votre sauvegarde depuis Sauvegarde avant de fermer le jeu.'
    );
  const onNativeNotice = ((event: CustomEvent) =>
    ui.notice(String(event.detail))) as EventListener;
  const onBackground = () => {
    ui.game?.pause();
    flushProfileSave();
  };
  const onBack = () => {
    if (ui.game?.state === 'playing' || ui.game?.state === 'dead')
      ui.game.pause();
    else if (ui.game?.state === 'paused') ui.game.resume();
  };
  window.addEventListener('blackline:storage-error', onStorageError);
  window.addEventListener('blackline:native-notice', onNativeNotice);
  window.addEventListener('blackline:background', onBackground);
  window.addEventListener('blackline:back', onBack);
  // Renvoie le désinstalleur : un second appel (ou le démontage) ne doit pas
  // laisser d'écouteurs orphelins sur le `window` de l'hôte.
  return () => {
    window.removeEventListener('blackline:storage-error', onStorageError);
    window.removeEventListener('blackline:native-notice', onNativeNotice);
    window.removeEventListener('blackline:background', onBackground);
    window.removeEventListener('blackline:back', onBack);
  };
}
