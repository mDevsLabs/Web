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
 * qu'elle a créé. Sans ce jeton, `unmountBlackline()` trouvait `mounted=null`,
 * retournait, puis le montage asynchrone créait un Game et le conservait hors
 * de la page.
 */
let mountGeneration = 0;

/**
 * Démonte le jeu monté et libère la mémoire du moteur.
 *
 * Appelée par l'hôte mAI au démontage de la page, et par l'application
 * autonome avant un remontage. Sans elle, la boucle de rendu continue de
 * tourner dans le vide et le contexte WebGL n'est jamais relâché.
 */
export function unmountBlackline(): void {
  // Invalide tout montage en vol AVANT de libérer l'instance courante.
  mountGeneration += 1;
  const instance = mounted;
  mounted = null;
  disposeArsenalViewer();
  if (!instance) {
    clearRoot();
    return;
  }
  try {
    instance.dispose();
  } catch (error) {
    console.error('BLACKLINE unmount failed', error);
  }
  clearRoot();
}

/**
 * Options de montage.
 *
 * Les trois rôles sont distincts, et les confondre est un bug silencieux :
 *
 *   - le CONTENEUR reçoit le canvas et l'interface du jeu ;
 *   - la RACINE porte les classes et les variables CSS du jeu ;
 *   - l'OVERLAY reçoit les superpositions transitoires (orientation).
 *
 * `settings` permet à l'hôte de fournir des réglages déjà enregistrés (la
 * base fait foi) : le jeu les fusionne avec sa sauvegarde locale, qui reste le
 * repli hors ligne.
 */
export type MountOptions = {
  /** Conteneur du jeu (canvas + interface). Par défaut : `<body>`. */
  container?: HTMLElement;
  /** Élément recevant les superpositions du jeu. Par défaut : la racine. */
  overlay?: HTMLElement;
  /** Racine du jeu. Par défaut : `<html>`. */
  root?: HTMLElement;
  /** Réglages imposés par l'hôte (base de données). Ils PRIMENT sur le local. */
  settings?: Record<string, unknown>;
};

/**
 * Construit le DOM du jeu dans le conteneur.
 *
 * L'application autonome le fournit dans son `index.html` (le canvas et
 * l'interface y sont les deux enfants de `<body>`) ; l'hôte mAI ne connaît pas
 * la structure interne du jeu et ne doit pas la connaître : le point
 * d'entrée la CONSTRUIT. Un seul endroit décrit ce que le jeu attend de son
 * conteneur.
 */
function preparerConteneur(conteneur: HTMLElement): {
  app: HTMLElement;
  canvas: HTMLCanvasElement;
} {
  let canvas = conteneur.querySelector<HTMLCanvasElement>('#game-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'game-canvas';
    canvas.setAttribute('aria-label', 'Arène 3D BLACKLINE');
    conteneur.appendChild(canvas);
  }

  let app = conteneur.querySelector<HTMLElement>('#app');
  if (!app) {
    app = document.createElement('div');
    app.id = 'app';
    conteneur.appendChild(app);
  }

  // L'écran de chargement : il est retiré à la fin du préchargement. Il est
  // un ENFANT DU CONTENEUR (un frère de l'interface), comme dans le
  // `index.html` de l'application autonome : il doit couvrir le jeu entier,
  // interface comprise.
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

/**
 * Monte le jeu et renvoie son interface.
 *
 * La promesse se résout quand le moteur est prêt (ou quand l'échec a été
 * signalé) : l'hôte peut alors masquer son propre écran de chargement.
 */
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
  // `avatarUrl` re-validée par `normalizeSettings` ; on borne la longueur ici.
  if (typeof cible.avatarUrl === 'string') cible.avatarUrl = cible.avatarUrl.slice(0, 2048);
  if (typeof cible.callsign === 'string') cible.callsign = cible.callsign.slice(0, 18);
  return cible;
}

export async function mountBlackline(
  options: MountOptions = {}
): Promise<UI | null> {
  const generation = ++mountGeneration;
  const isCurrent = () => generation === mountGeneration;
  // DEUX ÉLÉMENTS, DEUX RÔLES
  //
  // Le CONTENEUR reçoit le canvas et l'interface du jeu. La RACINE reçoit les
  // classes et les variables CSS du jeu.
  //
  // Dans l'application autonome, ce sont deux éléments différents : le
  // conteneur est `<body>` (le canvas et l'interface y sont ses enfants) et
  // la racine est `<html>` (le document est possédé par le jeu, et la feuille
  // de style d'origine s'y applique). Dans l'hôte mAI, c'est le MÊME
  // élément : le conteneur `.blackline-root`.
  const conteneur = options.container ?? document.body;
  if (!conteneur) {
    throw new Error("BLACKLINE : aucun conteneur de montage.");
  }
  // Les écouteurs de vidage de sauvegarde sont posés au montage (et une seule
  // fois), plus au chargement du module.
  installStorageFlushListeners();

  const { app, canvas } = preparerConteneur(conteneur);

  // La racine reçoit les classes du jeu. Dans l'application autonome, c'est
  // `<html>` (le document est possédé par le jeu) ; dans l'hôte mAI, c'est le
  // conteneur `.blackline-root`.
  const root = options.root ?? document.documentElement;
  setRoot(root, options.overlay);

  const mobile = isTouchDevice();
  toggleRootClass("touch-device", mobile);

  const settings = loadSettings(mobile);
  // Les réglages de l'hôte PRIMENT : la base de données fait foi, le
  // `localStorage` n'est qu'un cache local. Un réglage absent de la base
  // conserve sa valeur locale.
  if (options.settings) {
    // Fusion sûre des réglages de l'hôte (« la base de données fait foi ») :
    //  • `Object.assign` est interdit : un `__proto__` dans `options.settings`
    //    polluerait le prototype. On utilise le spread (own-props uniquement)
    //    PUIS `normalizeSettings`, qui ne retient que des clés connues.
    //  • `__proto__` / `constructor` / `prototype` sont rejetés.
    //  • clés `undefined` ignorées (un réglage absent conserve sa valeur locale).
    //  • `avatarUrl` est re-validée (`https?:`, `/`, `data:image/` non-SVG, pas
    //    `javascript:`, bornée). `callsign` est re-tronquée à 18.
    const fusionnees = normalizeSettings(mergeHoteSettings(settings, options.settings), mobile);
    // Copie clé par clé vers l'objet mutable du jeu ; clés inconnues/dangereuses rejetées.
    for (const cle of Object.keys(fusionnees)) {
      if (CLES_PROTO_INTERDITES.has(cle)) continue;
      (settings as unknown as Record<string, unknown>)[cle] = (fusionnees as unknown as Record<string, unknown>)[cle];
    }
  }
  const profile = loadProfile();
  const ui = new UI(app, settings, profile, mobile);
  ui.engineReady = false;
  ui.menu();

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
      if (typeof detail.avatarUrl === 'string' && detail.avatarUrl.trim()) {
        settings.avatarUrl = detail.avatarUrl.trim();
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
  let domObserver: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    domObserver = new MutationObserver(() => {
      syncHostEconomy(document.documentElement.dataset.batterySaver === 'true');
    });
    domObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-battery-saver'],
    });
  }

  const updateOrientation = installLandscapeGuard(mobile, app, () => ui.game);
  const cleanupListeners = () => {
    window.removeEventListener('blackline:profile-updated', onProfileUpdated);
    window.removeEventListener('blackline:host-economy', onHostEconomy);
    domObserver?.disconnect();
    updateOrientation.dispose();
  };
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
    // L'écran de chargement est un frère de l'interface, pas un enfant :
    // il est cherché dans le CONTENEUR.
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
    // Appareil peu puissant : palier Performance explicite, ou Auto sur mobile.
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
    // Garantie stricte : toute instance précédente (et son forceContextLoss())
    // est entièrement libérée AVANT d'ouvrir un nouveau contexte sur le canvas.
    mounted?.dispose();
    mounted = null;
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
      mobile
    );
    recordBootMetric('gameConstructMs', performance.now() - tConstruct);
    // La page a pu être quittée pendant l'import ou le préchargement : le
    // moteur tout juste créé doit être libéré, jamais conservé.
    if (!isCurrent()) {
      try {
        game.dispose();
      } catch {
        // Libération best-effort.
      }
      ui.game = null;
      cleanupListeners();
      return null;
    }
    ui.setGame(game);
    game.applySettings(settings);
    updateOrientation.update();
    mounted = {
      dispose: () => {
        disposeArsenalViewer();
        game.dispose();
        ui.game = null;
        ui.dispose();
        cleanupListeners();
      },
    };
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
    window.setTimeout(
      () => conteneur.querySelector('#boot')?.remove(),
      400
    );
    void preloadMenuPages(() => ui.state === 'menu');
    const tDeferred = performance.now();
    void (async () => {
      try {
        const deferredTextures = await preloadDeferredAssets(profile, lowEnd, isCurrent);
        if (!isCurrent()) return;
        const { calibrationMs } = await game.warmupDeferred(isCurrent, deferredTextures);
        recordBootMetric('calibrationMs', calibrationMs);
        recordBootMetric('warmupDeferredMs', performance.now() - tDeferred);
        if (typeof window !== 'undefined') {
          const store = (window as Window & { __BLACKLINE_BOOT_METRICS__?: BootMetrics }).__BLACKLINE_BOOT_METRICS__;
          console.info('[BLACKLINE:boot]', { ...store, stages: bootStages });
        }
      } catch {
        // Warmup différé best-effort : le menu et le jeu restent disponibles.
      }
    })();
    return ui;
  } catch (error) {
    cleanupListeners();
    conteneur.querySelector('#boot')?.remove();
    console.error('BLACKLINE initialization failed', error);
    if (isCurrent()) clearRoot();
    ui.engineReady = false;
    ui.notice(
      'WebGL 2 est nécessaire. Activez l’accélération graphique de votre navigateur puis rechargez le jeu.'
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
