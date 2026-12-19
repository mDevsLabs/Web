"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  getUsage,
  getCloudStorage,
  downgradeToFree as apiDowngradeToFree,
  login as apiLogin,
  register as apiRegister,
  verifyCode as apiVerifyCode,
  verifyLogin as apiVerifyLogin,
  verifyRegister as apiVerifyRegister,
  updateProfile as apiUpdateProfile,
  uploadAvatar as apiUploadAvatar,
  MaiApiError,
  type MaiUsage,
  type MaiCloudStorageUsage,
} from "@/lib/mai-api";
import type { BillingProfileInput } from "@/lib/pricing-checkout";
import {
  clearSession,
  getSessionUser,
  purgeLegacyAuthStorage,
  type MaiSessionUser,
} from "@/lib/auth-storage";

// Le jeton de session ne quitte jamais le serveur : il vit dans le cookie
// httpOnly `mai_session_token`. Ce provider ne détient que des métadonnées
// non sensibles et déclenche les appels via le relais BFF.

export type AuthUser = {
  id?: string | number;
  email: string;
  username: string;
  phone?: string;
  tier: string;
  avatarUrl?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  usage: MaiUsage | null;
  cloudStorage: MaiCloudStorageUsage | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (emailOrId: string, password: string) => Promise<any>;
  verifyLogin: (email: string, code: string) => Promise<void>;
  register: (
    email: string,
    username: string,
    password: string
  ) => Promise<any>;
  verifyRegister: (
    email: string,
    username: string,
    password: string,
    code: string
  ) => Promise<void>;
  logout: () => void;
  refreshUsage: () => Promise<MaiUsage | null>;
  refreshCloudStorage: () => Promise<MaiCloudStorageUsage | null>;
  switchToFreePlan: () => Promise<string>;
  verifyUpgradeCode: (
    code: string,
    options?: { billing?: BillingProfileInput; paymentMethod?: "code" }
  ) => Promise<string>;
  updateProfile: (params: {
    username?: string;
    email?: string;
    phone?: string;
    password?: string;
    currentPassword?: string;
    newsletter?: boolean;
    notify_limits?: boolean;
  }) => Promise<void>;
  uploadAvatar: (file: File) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function sessionToUser(session: MaiSessionUser): AuthUser {
  return {
    avatarUrl: session.avatarUrl,
    email: session.email ?? "",
    id: session.id,
    tier: session.tier || "Free",
    username: session.username ?? "",
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [usage, setUsage] = useState<MaiUsage | null>(null);
  const [cloudStorage, setCloudStorage] =
    useState<MaiCloudStorageUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  const applyUsage = useCallback((data: MaiUsage) => {
    setUsage(data);
    setUser({
      avatarUrl: data.avatarUrl,
      email: data.email,
      phone: data.phone,
      tier: data.tier,
      username: data.username,
    });
    setAuthenticated(true);
  }, []);

  const dropSession = useCallback(() => {
    setAuthenticated(false);
    setUser(null);
    setUsage(null);
    setCloudStorage(null);
  }, []);

  const refreshCloudStorage =
    useCallback(async (): Promise<MaiCloudStorageUsage | null> => {
      try {
        const storageData = await getCloudStorage();
        setCloudStorage(storageData);
        return storageData;
      } catch {
        return null;
      }
    }, []);

  const refreshUsage = useCallback(async (): Promise<MaiUsage | null> => {
    try {
      const [data, storageData] = await Promise.all([
        getUsage(),
        getCloudStorage().catch(() => null),
      ]);
      applyUsage(data);
      if (storageData) setCloudStorage(storageData);
      return data;
    } catch (error) {
      // Une coupure réseau conserve la session ; seul un refus
      // d'authentification la retire (et efface le cookie côté serveur).
      if (error instanceof MaiApiError && [401, 403].includes(error.status)) {
        dropSession();
        void clearSession();
      }
      return null;
    }
  }, [applyUsage, dropSession]);

  useEffect(() => {
    // À chaque visite : les anciennes clés lisibles (localStorage + cookies
    // `mai_user`/`mai_token`) sont effacées.
    purgeLegacyAuthStorage();

    let cancelled = false;

    async function hydrate() {
      const session = await getSessionUser();
      if (cancelled) return;
      if (!session) {
        setLoading(false);
        return;
      }

      setAuthenticated(true);
      setUser(sessionToUser(session));

      try {
        const [data, storageData] = await Promise.all([
          getUsage(),
          getCloudStorage().catch(() => null),
        ]);
        if (cancelled) return;
        applyUsage(data);
        if (storageData) setCloudStorage(storageData);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof MaiApiError && [401, 403].includes(error.status)) {
          dropSession();
          void clearSession();
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [applyUsage, dropSession]);

  const login = useCallback(
    async (emailOrId: string, password: string) => {
      return await apiLogin({
        email: emailOrId,
        identifier: emailOrId,
        password,
      });
    },
    []
  );

  const verifyLogin = useCallback(
    async (email: string, code: string) => {
      const res = await apiVerifyLogin({ code, email });
      if (!res.success) {
        throw new Error("Connexion impossible : code invalide ou expiré.");
      }
      // Le relais a déjà posé le cookie httpOnly à partir du jeton reçu.
      setAuthenticated(true);
      await refreshUsage();
    },
    [refreshUsage]
  );

  const register = useCallback(
    async (email: string, username: string, password: string) => {
      return await apiRegister({ email, password, username });
    },
    []
  );

  const verifyRegister = useCallback(
    async (email: string, username: string, password: string, code: string) => {
      const res = await apiVerifyRegister({
        code,
        email,
        password,
        username,
      });
      if (!res.success) {
        throw new Error("Inscription impossible : code invalide ou expiré.");
      }
      setAuthenticated(true);
      await refreshUsage();
      // ── Onboarding principal : forcer tuto après 1ère inscription (localStorage only) ──
      try {
        const { initMainIfMissing } = await import("@/lib/onboarding-storage");
        initMainIfMissing();
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("mai:onboarding:open", {
              detail: { flow: "main" },
            } as unknown as Event)
          );
        }
      } catch {}
    },
    [refreshUsage]
  );

  const logout = useCallback(() => {
    // Le serveur efface le cookie ; l'état local est purgé quoi qu'il arrive.
    void clearSession();
    dropSession();
  }, [dropSession]);

  const verifyUpgradeCode = useCallback(
    async (
      code: string,
      options?: { billing?: BillingProfileInput; paymentMethod?: "code" }
    ) => {
      const res = await apiVerifyCode(code, options);
      if (!res.success) {
        throw new Error(res.error || "Code d'upgrade invalide.");
      }
      await refreshUsage();
      return res.tier || "Free";
    },
    [refreshUsage]
  );

  const switchToFreePlan = useCallback(async () => {
    const res = await apiDowngradeToFree();
    if (!res.success) {
      throw new Error(res.error || "Impossible de revenir au forfait Free.");
    }
    await refreshUsage();
    return res.tier || "Free";
  }, [refreshUsage]);

  const updateProfile = useCallback(
    async (params: {
      username?: string;
      email?: string;
      phone?: string;
      password?: string;
      currentPassword?: string;
      newsletter?: boolean;
      notify_limits?: boolean;
    }) => {
      const res = await apiUpdateProfile(params);
      if (res.error) throw new Error(res.error);
      await refreshUsage();
    },
    [refreshUsage]
  );

  const uploadAvatar = useCallback(
    async (file: File) => {
      const res = await apiUploadAvatar(file);
      if (res.error) throw new Error(res.error);
      await refreshUsage();
    },
    [refreshUsage]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      cloudStorage,
      isAuthenticated: authenticated && !!user,
      loading,
      login,
      logout,
      refreshCloudStorage,
      refreshUsage,
      register,
      switchToFreePlan,
      updateProfile,
      uploadAvatar,
      usage,
      user,
      verifyLogin,
      verifyRegister,
      verifyUpgradeCode,
    }),
    [
      user,
      usage,
      cloudStorage,
      loading,
      authenticated,
      login,
      verifyLogin,
      register,
      verifyRegister,
      logout,
      refreshUsage,
      refreshCloudStorage,
      verifyUpgradeCode,
      updateProfile,
      uploadAvatar,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth doit être utilisé dans un AuthProvider.");
  }
  return ctx;
}
