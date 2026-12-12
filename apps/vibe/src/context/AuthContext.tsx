/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — AUTH CONTEXT (src/context/AuthContext.tsx)
 * User session, JWT lifecycle & Quotas provider
 * ============================================================================
 */

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import type { User, Profile, MAIQuotas } from '../types/vibe';
import { ApiService } from '../services/api';
import { RealtimeService } from '../services/realtimeService';
import { purgeLegacyAuthStorage } from '../services/storageAdapter';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  isAuthenticated: boolean;
  isLoadingSession: boolean;
  quotas: MAIQuotas | null;
  completeSession: () => Promise<void>;
  logout: () => void;
  refreshQuotas: () => Promise<void>;
  updateUserAvatar: (avatarUrl: string) => Promise<void>;
  updateUser: (partial: Partial<User>) => void;
  refreshProfile: () => Promise<void>;
  showOnboarding: boolean;
  dismissOnboarding: () => void;
  restartOnboarding: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [quotas, setQuotas] = useState<MAIQuotas | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const epochRef = useRef(0);

  /** Après session établie : ouvre l'onboarding si jamais terminé (getSettings séparé). */
  const checkOnboarding = async (epoch: number) => {
    try {
      const res = await ApiService.getSettings();
      if (epochRef.current !== epoch) return;
      if (res?.settings && res.settings.onboarding_completed === false) {
        setShowOnboarding(true);
      }
    } catch {}
  };

  const dismissOnboarding = () => setShowOnboarding(false);

  /** Rejoue l'intro 3 étapes sans toucher au flag serveur (refermable à tout moment). */
  const restartOnboarding = () => setShowOnboarding(true);

  /**
   * Frontière de session : ferme SSE et purge l'état local sans jeton en `localStorage`.
   */
  const clearLocalSession = () => {
    epochRef.current += 1;
    RealtimeService.reset();
    void ApiService.revokeSession();
    ApiService.removeToken();
    setUser(null);
    setProfile(null);
    setQuotas(null);
    setShowOnboarding(false);
    setIsLoadingSession(false);
  };

  const fetchSession = async () => {
    const epoch = epochRef.current;
    try {
      const data = await ApiService.getCurrentUser();
      // Une réponse de l'ancienne session ne doit pas réécrire l'UI après un logout.
      if (epochRef.current !== epoch) return;
      setUser(data.user);
      setProfile(data.profile);
      setQuotas(data.quotas);
      checkOnboarding(epoch);
    } catch (err: any) {
      // On ne déconnecte que sur une vraie invalidation (401) de la session courante.
      // Une erreur réseau ou un 500 ponctuel ne doit pas détruire la session.
      if (err?.status === 401 && epochRef.current === epoch) {
        console.warn('[AuthContext] Session expirée ou non autorisée:', err.message);
        clearLocalSession();
      } else {
        console.warn('[AuthContext] Erreur transitoire de session (session conservée):', err?.message);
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
      // Passer par /me (JWT) évite tout problème de username périmé après renommage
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
      throw new Error(err.message || 'Erreur lors de la mise à jour de l’avatar.');
    }
  };

  const completeSession = async () => {
    epochRef.current += 1;
    setIsLoadingSession(true);
    await fetchSession();
  };

  const logout = () => {
    clearLocalSession();
  };

  useEffect(() => {
    purgeLegacyAuthStorage();
    fetchSession().catch(() => {});
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isAuthenticated: !!user,
        isLoadingSession,
        quotas,
        completeSession,
        logout,
        refreshQuotas,
        updateUserAvatar,
        updateUser,
        refreshProfile,
        showOnboarding,
        dismissOnboarding,
        restartOnboarding,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
