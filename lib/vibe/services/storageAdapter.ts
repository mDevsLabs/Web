/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — MULTI-PLATFORM STORAGE ADAPTER (src/services/storageAdapter.ts)
 * Gestion unifiée du stockage persistant : Web (localStorage) + Mobile (Capacitor)
 * ============================================================================
 */

/**
 * Purge des secrets d'authentification hérités du stockage de l'appareil.
 *
 * Vibe a longtemps persisté le JWT de session de l'hôte dans `localStorage`
 * (`vibe_jwt_token`). Le cookie httpOnly est désormais la SEULE source
 * d'identité ; toute valeur résiduelle est un jeton de 7 jours lisible par le
 * moindre script de la page. Le retrait est idempotent et ne touche qu'à cette
 * clé : les préférences d'interface restent en place.
 */
export function purgeLegacyAuthStorage(): void {
  AppStorage.removeItem("vibe_jwt_token");
}

export class AppStorage {
  private static readonly memoryCache = new Map<string, string>();
  private static storageListenerAttached = false;

  // BUG-20 : synchronise le cache mémoire entre onglets via l'événement `storage`.
  private static ensureStorageListener(): void {
    if (
      AppStorage.storageListenerAttached ||
      typeof window === "undefined" ||
      typeof window.addEventListener !== "function"
    ) {
      return;
    }
    AppStorage.storageListenerAttached = true;
    window.addEventListener("storage", (event) => {
      if (event.key === null) {
        AppStorage.memoryCache.clear();
      } else if (event.newValue === null) {
        AppStorage.memoryCache.delete(event.key);
      } else {
        AppStorage.memoryCache.set(event.key, event.newValue);
      }
    });
  }

  /**
   * Récupère une valeur de manière synchrone depuis le cache mémoire / localStorage.
   */
  static getItem(key: string): string | null {
    AppStorage.ensureStorageListener();
    if (AppStorage.memoryCache.has(key)) {
      return AppStorage.memoryCache.get(key) || null;
    }

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const val = window.localStorage.getItem(key);
        if (val !== null) {
          AppStorage.memoryCache.set(key, val);
          return val;
        }
      }
    } catch (err) {
      console.warn("[AppStorage] Lecture localStorage impossible:", key, err);
    }

    return null;
  }

  /**
   * Enregistre une valeur dans le cache mémoire et persiste dans le stockage disponible.
   */
  static setItem(key: string, value: string): boolean {
    AppStorage.ensureStorageListener();
    AppStorage.memoryCache.set(key, value);
    let persisted = false;

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(key, value);
        persisted = true;
      }
    } catch (err) {
      // BUG-20 : ne jamais avaler silencieusement une erreur de quota localStorage.
      console.warn(
        "[AppStorage] Écriture localStorage échouée (quota dépassé ou indisponible):",
        key,
        err
      );
    }

    // Persistance asynchrone optionnelle : `@capacitor/preferences` n'est pas
    // embarqué dans `apps/mobile/package.json` à ce commit ; seul localStorage
    // est garanti actif tant que le plugin natif n'est pas installé (C-23).
    const cap = typeof window !== "undefined" && (window as any).Capacitor;
    if (cap?.Plugins?.Preferences) {
      cap.Plugins.Preferences.set({ key, value }).catch((err: unknown) => {
        console.warn("[AppStorage] Persistance Preferences échouée:", key, err);
      });
    }
    return persisted;
  }

  /**
   * Supprime une clé du stockage.
   */
  static removeItem(key: string): void {
    AppStorage.ensureStorageListener();
    AppStorage.memoryCache.delete(key);

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch (err) {
      console.warn(
        "[AppStorage] Suppression localStorage impossible:",
        key,
        err
      );
    }

    const cap = typeof window !== "undefined" && (window as any).Capacitor;
    if (cap?.Plugins?.Preferences) {
      cap.Plugins.Preferences.remove({ key }).catch((err: unknown) => {
        console.warn("[AppStorage] Suppression Preferences échouée:", key, err);
      });
    }
  }

  /**
   * Récupère et désérialise un objet JSON avec valeur par défaut sécurisée.
   */
  static getJSON<T>(key: string, fallback: T): T {
    const raw = AppStorage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  /**
   * Sérialise et enregistre un objet JSON.
   */
  static setJSON(key: string, value: unknown): void {
    try {
      AppStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn("[AppStorage] Erreur sérialisation JSON pour", key, e);
    }
  }
}
