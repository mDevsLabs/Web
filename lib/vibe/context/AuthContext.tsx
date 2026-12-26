/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — AUTH CONTEXT (src/context/AuthContext.tsx)
 * User session & Quotas provider
 * ============================================================================
 *
 * Le client Vibe ne détient PLUS de jeton. L'hôte lit son cookie httpOnly et le
 * relais BFF (`/api/vibe/**`) pose lui-même `Authorization`. Le contexte ne
 * conserve donc qu'un ÉTAT D'INTERFACE : qui est connecté, quel profil, quels
 * quotas — hydraté par le layout serveur (`initialSession`) ou, en repli, par
 * `GET /v1/me` à travers le relais.
 *
 * Conséquence : `isAuthenticated` ne dépend plus d'un jeton lisible. Un
 * `localStorage` vidé ne déconnecte pas, et un ancien `vibe_jwt_token` est purgé
 * au montage (`purgeLegacyAuthStorage`).
 */

import type React from "react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { logoutAction } from "@/app/(auth)/actions";
import { ApiService } from "@/lib/vibe/services/api";
import { RealtimeService } from "@/lib/vibe/services/realtimeService";
import { purgeLegacyAuthStorage } from "@/lib/vibe/services/storageAdapter";
import type {
  MAIQuotas,
  Profile,
  User,
  VibeSessionHydration,
} from "@/lib/vibe/types/vibe";

interface AuthContextType {
  dismissOnboarding: () => void;
  isAuthenticated: boolean;
  isLoadingSession: boolean;
  logout: (options?: { fullSignOut?: boolean }) => Promise<void>;
  profile: Profile | null;
  quotas: MAIQuotas | null;
  refreshProfile: () => Promise<void>;
  refreshQuotas: () => Promise<void>;
  restartOnboarding: () => void;
  showOnboarding: boolean;
  updateUser: (partial: Partial<User>) => void;
  updateUserAvatar: (avatarUrl: string) => Promise<void>;
  user: User | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{
  children: React.ReactNode;
  /**
   * Session lue en base par le layout `/vibe` (voir lib/vibe/server). Quand
   * `me` est présent, le premier écran n'a plus besoin de `GET /v1/me` ni de
   * `GET /v1/settings` : les appels API ne restent que le chemin de repli et
   * de rafraîchissement.
   */
  initialSession?: VibeSessionHydration | null;
  /** Le cookie de session existe côté serveur (aucun jeton transmis). */
  hasSession?: boolean;
}> = ({ children, hasSession, initialSession }) => {
  const seedMe = initialSession?.me ?? null;
  const seedSettings = initialSession?.settings ?? null;
  // `true` dès que le serveur a vu une session valide, même si un compartiment
  // d'hydratation a échoué : le repli API a alors un sens.
  const hasServerSessionRef = useRef(
    hasSession === true || Boolean(initialSession)
  );
  const [user, setUser] = useState<User | null>(() => seedMe?.user ?? null);
  const [profile, setProfile] = useState<Profile | null>(
    () => seedMe?.profile ?? null
  );
  const [quotas, setQuotas] = useState<MAIQuotas | null>(
    () => seedMe?.quotas ?? null
  );
  const [isLoadingSession, setIsLoadingSession] = useState(
    () => !seedMe && (hasSession === true || Boolean(initialSession))
  );
  // Un nouvel utilisateur n'a aucune ligne `user_settings` : la comparaison
  // historique `=== false` lui cachait l'onboarding (undefined ≠ false). Le
  // seul état qui le ferme, c'est `true`.
  const [showOnboarding, setShowOnboarding] = useState(
    () => Boolean(seedMe) && seedSettings?.onboarding_completed !== true
  );
  const hydratedRef = useRef(Boolean(seedMe));
  const settingsKnownRef = useRef(Boolean(seedSettings));
  // Identifie la session courante : une réponse d'une session déjà fermée ne
  // doit pas réécrire l'UI.
  const epochRef = useRef(0);

  /** Après session établie : ouvre l'onboarding si jamais terminé (getSettings séparé). */
  const checkOnboarding = async (epoch: number) => {
    try {
      const res = await ApiService.getSettings();
      if (epochRef.current !== epoch) return;
      settingsKnownRef.current = true;
      if (res?.settings && res.settings.onboarding_completed !== true) {
        setShowOnboarding(true);
      }
    } catch {}
  };

  const dismissOnboarding = () => setShowOnboarding(false);

  /** Rejoue l'intro 3 étapes sans toucher au flag serveur (refermable à tout moment). */
  const restartOnboarding = () => setShowOnboarding(true);

  /**
   * Frontière de session : ferme SSE puis purge les données offline via
   * ApiService.removeToken(). Aucun jeton n'est stocké côté client.
   */
  const clearLocalSession = () => {
    epochRef.current += 1;
    hasServerSessionRef.current = false;
    RealtimeService.reset();
    ApiService.removeToken();
    setUser(null);
    setProfile(null);
    setQuotas(null);
    setShowOnboarding(false);
    setIsLoadingSession(false);
    hydratedRef.current = false;
    settingsKnownRef.current = false;
  };

  const fetchSession = async (force = false) => {
    if (!force && hydratedRef.current) {
      // Le premier écran vient du serveur : `GET /v1/me` serait exactement la
      // requête qu'on supprime. Il ne reste à vérifier que l'onboarding si le
      // seed de réglages manque.
      if (!settingsKnownRef.current) {
        void checkOnboarding(epochRef.current);
      }
      setIsLoadingSession(false);
      return;
    }

    if (!force && !hasServerSessionRef.current) {
      // Pas de session constatée côté serveur : inutile de réveiller l'API
      // pour récolter un 401.
      setIsLoadingSession(false);
      return;
    }

    const epoch = epochRef.current;
    try {
      const data = await ApiService.getCurrentUser();
      // Une réponse de l'ancienne session ne doit pas réécrire l'UI après un logout.
      if (epochRef.current !== epoch) return;
      setUser(data.user);
      setProfile(data.profile);
      setQuotas(data.quotas);
      hydratedRef.current = true;
      hasServerSessionRef.current = true;
      checkOnboarding(epoch);
    } catch (err: any) {
      // On ne déconnecte que sur une vraie invalidation (401) de la session courante.
      // Une erreur réseau ou un 500 ponctuel ne doit pas détruire la session.
      if (err?.status === 401 && epochRef.current === epoch) {
        console.warn(
          "[AuthContext] Session expirée ou non autorisée:",
          err.message
        );
        clearLocalSession();
      } else {
        console.warn(
          "[AuthContext] Erreur transitoire de session (session conservée):",
          err?.message
        );
      }
      throw err;
    } finally {
      setIsLoadingSession(false);
    }
  };

  const refreshQuotas = async () => {
    try {
      const q = await ApiService.getMAIQuotas();
      setQuotas(q);
    } catch {}
  };

  const updateUser = (partial: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...partial } : prev));
  };

  const refreshProfile = async () => {
    try {
      // Passer par /me (relais cookie) évite tout problème de username périmé
      // après renommage
      const data = await ApiService.getCurrentUser();
      setUser(data.user);
      setProfile(data.profile);
      setQuotas(data.quotas);
    } catch {}
  };

  const updateUserAvatar = async (avatarUrl: string) => {
    try {
      await ApiService.updateAvatar(avatarUrl);
      setUser((prev) => (prev ? { ...prev, avatar_url: avatarUrl } : null));
      setProfile((prev) => (prev ? { ...prev, avatarUrl } : null));
    } catch (err: any) {
      throw new Error(
        err.message || "Erreur lors de la mise à jour de l’avatar."
      );
    }
  };

  const logout = async (options?: { fullSignOut?: boolean }) => {
    const fullSignOut = options?.fullSignOut ?? true;
    clearLocalSession();
    if (!fullSignOut) {
      return;
    }
    try {
      await logoutAction();
    } catch {
      // On redirige vers /login même si la révocation cookie échoue côté réseau.
    }
    if (typeof window !== "undefined") {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
      window.location.assign(`${basePath}/login`);
    }
  };

  // Bootstrap de session : purge l'ancien JWT de l'appareil puis charge la
  // session. Un seul chargement au montage, par contrat.
  // biome-ignore lint/correctness/useExhaustiveDependencies: chargement de session au montage, par contrat.
  useEffect(() => {
    purgeLegacyAuthStorage();
    fetchSession().catch(() => {});
  }, []);

  return (
    <AuthContext.Provider
      value={{
        dismissOnboarding,
        isAuthenticated: !!user,
        isLoadingSession,
        logout,
        profile,
        quotas,
        refreshProfile,
        refreshQuotas,
        restartOnboarding,
        showOnboarding,
        updateUser,
        updateUserAvatar,
        user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth doit être utilisé dans un AuthProvider");
  }
  return context;
};
