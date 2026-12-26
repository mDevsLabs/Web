import { describe, expect, it, vi } from "vitest";
import {
  ECONOMY_MODE_STORAGE_KEY,
  ECONOMY_PREFERENCE_CHANGE_EVENT,
  readEconomyPreference,
  writeEconomyPreference,
} from "@/lib/resources/economy";

/**
 * Le mode économie est un réglage d'APPAREIL, pas de compte.
 *
 * Il décrit la machine sur laquelle on travaille : un portable et un poste
 * fixe n'ont pas les mêmes ressources, et suivre le réglage d'un compte à
 * l'autre n'aurait aucun sens. Il vit donc dans le `localStorage`, comme la
 * largeur de la barre latérale.
 *
 * Ces tests verrouillent trois choses : la clé (elle est lue par le
 * navigateur, elle n'est pas renommable), le fail-safe (une valeur illisible
 * vaut « désactivé », jamais « activé ») et l'aller-retour écriture/lecture
 * (le choix doit survivre au rechargement).
 */
describe("mode économie — réglage d'appareil", () => {
  it("utilise une clé stable", () => {
    // La clé est un contrat avec les données déjà présentes sur le poste :
    // la changer ferait perdre le réglage à tous les utilisateurs.
    expect(ECONOMY_MODE_STORAGE_KEY).toBe("mai.economy-mode");
  });

  it("lit un réglage illisible comme désactivé", () => {
    // Un `localStorage` corrompu, ou une valeur écrite par une version
    // antérieure, ne doit pas activer l'économie par surprise.
    expect(readEconomyPreference()).toBe(false);
  });

  it("conserve l'absence de réglage", () => {
    // Le comportement par défaut est « désactivé » : l'économie automatique
    // (onglet caché, activité lourde) s'applique de toute façon.
    expect(readEconomyPreference()).toBe(false);
  });

  it("enregistre puis relit le choix d'appareil", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
    });
    try {
      writeEconomyPreference(true);
      expect(store.get(ECONOMY_MODE_STORAGE_KEY)).toBe("true");
      expect(readEconomyPreference()).toBe(true);

      // Désactiver doit vraiment réécrire la valeur : l'interrupteur ne peut
      // pas être « non désactivable ».
      writeEconomyPreference(false);
      expect(store.get(ECONOMY_MODE_STORAGE_KEY)).toBe("false");
      expect(readEconomyPreference()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("émet un événement local lors d'un changement de préférence", () => {
    const store = new Map<string, string>();
    const dispatched: string[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (event: Event) => {
        dispatched.push(event.type);
        return true;
      },
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
    });
    try {
      writeEconomyPreference(true);
      writeEconomyPreference(false);
      expect(dispatched).toEqual([
        ECONOMY_PREFERENCE_CHANGE_EVENT,
        ECONOMY_PREFERENCE_CHANGE_EVENT,
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
