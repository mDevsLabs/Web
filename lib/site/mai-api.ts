/**
 * Client HTTP des appels d'authentification et de compte du Site.
 *
 * DEPUIS L'ISSUE #10 : ces appels passent par le relais BFF
 * (`/api/site/backend/**`, route `app/(chat)/api/site/backend/[...path]`), qui
 * lit le cookie httpOnly `mai_session_token` et pose lui-même l'en-tête
 * `Authorization`. Le jeton de session ne transite plus par le renderer :
 * aucune fonction de ce module ne prend ni ne renvoie de jeton.
 */

export const SITE_BACKEND_BASE = "/api/site/backend";

export type MaiAuthResponse = {
  success: boolean;
  status?: string; // "verification_required"
  email?: string;
  tier?: string;
  error?: string;
};

export type MaiUsage = {
  tier: string;
  email: string;
  username: string;
  phone?: string;
  avatarUrl?: string;
  newsletter?: boolean;
  notify_limits?: boolean;
  tokensUsed: number;
  limit: number;
  weekStart: string;
  resetAt: string;
};

export type MaiCloudStorageUsage = {
  bytes_limit: number;
  bytes_used: number;
  files_count: number;
  over_limit: boolean;
  percent_used: number;
  tier: string;
};

import { SITE_API_ROUTES } from "./api-routes";
import {
  CLOUD_STORAGE_LIMITS,
  // Ces deux tables sont ré-exportées plus bas ET utilisées dans ce module :
  // un `export … from` ne crée aucune liaison locale, d'où cet import.
  TIER_SPEECH_LIMITS,
  TIER_TOKEN_LIMITS,
} from "./tiers";

// Ré-export depuis la source unique lib/tiers.ts (évite divergence frontend/backend)
export {
  CLOUD_STORAGE_LIMITS,
  formatStorageBytes,
  getTierDailyImageLimit,
  getTierSpeechLimit,
  getTierStorageLimit,
  STORAGE_LIMITS_BYTES,
  TIER_DAILY_IMAGE_LIMITS,
  TIER_LIMITS,
  TIER_SPEECH_LIMITS,
  TIER_TOKEN_LIMITS,
} from "./tiers";

export type MaiVerifyCodeResponse = {
  success: boolean;
  tier?: string;
  error?: string;
};

export class MaiApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "MaiApiError";
    this.status = status;
  }
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function errorMessage(data: Record<string, unknown>, fallback: string): string {
  if (typeof data.error === "string" && data.error.trim()) return data.error;
  if (typeof data.message === "string" && data.message.trim()) {
    return data.message;
  }
  return fallback;
}

async function requestUrl<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const { headers: extraHeaders, ...rest } = options;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(extraHeaders as Record<string, string> | undefined),
  };

  const res = await fetch(url, {
    ...rest,
    credentials: "same-origin",
    headers,
  });

  const data = await parseJsonSafe(res);

  if (!res.ok) {
    throw new MaiApiError(
      errorMessage(data, `Erreur HTTP ${res.status}`),
      res.status
    );
  }

  return data as T;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  return requestUrl<T>(`${SITE_BACKEND_BASE}${path}`, options);
}

export async function register(params: {
  email: string;
  username: string;
  password: string;
}): Promise<MaiAuthResponse> {
  return request<MaiAuthResponse>("/register", {
    body: JSON.stringify(params),
    method: "POST",
  });
}

export async function verifyRegister(params: {
  email: string;
  username: string;
  password: string;
  code: string;
}): Promise<MaiAuthResponse> {
  return request<MaiAuthResponse>("/verify-register", {
    body: JSON.stringify(params),
    method: "POST",
  });
}

export async function login(params: {
  identifier?: string;
  email?: string;
  password: string;
}): Promise<MaiAuthResponse> {
  return request<MaiAuthResponse>("/login", {
    body: JSON.stringify(params),
    method: "POST",
  });
}

export async function verifyLogin(params: {
  email: string;
  code: string;
}): Promise<MaiAuthResponse> {
  return request<MaiAuthResponse>("/verify-login", {
    body: JSON.stringify(params),
    method: "POST",
  });
}

export async function resendVerificationCode(params: {
  email: string;
  action: "register" | "login";
}): Promise<{ success: boolean; error?: string }> {
  return request<{ success: boolean; error?: string }>("/resend-code", {
    body: JSON.stringify(params),
    method: "POST",
  });
}

/** Déconnexion : le relais efface le cookie httpOnly côté serveur. */
export async function logout(): Promise<{ success: boolean }> {
  return request<{ success: boolean }>("/logout", { method: "POST" });
}

/**
 * Consommation réelle du compte, agrégée par l'hôte sur Neon.
 *
 * Elle ne passe plus par le relais legacy `/usage` : depuis le passage de
 * l'authentification sur Neon, cet appel échouait et la section « Utilisation
 * de l'IA » restait sur « Impossible de charger le quota ».
 */
export type SiteAccountUsage = {
  ai: {
    limit: number;
    resetAt?: string | null;
    tier?: string;
    tokensUsed: number;
  };
  generatedAt?: string;
  speech: {
    limit: number;
    requestsCount: number;
    resetAt?: string | null;
    tier?: string;
    tokensUsed: number;
  } | null;
  user: {
    avatarUrl?: string | null;
    email: string;
    id?: string | number | null;
    phone?: string | null;
    tier: string;
    username: string;
  };
  weekStart: string;
};

export async function fetchAccountUsage(): Promise<SiteAccountUsage> {
  return requestUrl<SiteAccountUsage>(SITE_API_ROUTES.accountUsage);
}

export async function getUsage(): Promise<MaiUsage> {
  const data = await fetchAccountUsage();
  const tier = data.user?.tier || data.ai?.tier || "Free";
  const rawLimit = Number(data.ai?.limit ?? 0);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? rawLimit
      : (TIER_TOKEN_LIMITS[tier] ?? TIER_TOKEN_LIMITS.Free);

  return {
    avatarUrl: data.user?.avatarUrl ?? undefined,
    email: data.user?.email ?? "",
    limit,
    phone: data.user?.phone ?? undefined,
    resetAt: data.ai?.resetAt ?? "",
    tier,
    tokensUsed: Number(data.ai?.tokensUsed ?? 0),
    username: data.user?.username ?? "",
    weekStart: data.weekStart ?? "",
  };
}

export async function getCloudStorage(): Promise<MaiCloudStorageUsage> {
  const data = await request<MaiCloudStorageUsage>("/cloud/storage", {
    method: "GET",
  });

  // Limites canoniques depuis lib/tiers.ts (Free 10GiB, Plus 20GiB, Pro 40GiB, Max 60GiB)
  const tier = data.tier || "Free";
  const limit = CLOUD_STORAGE_LIMITS[tier] || CLOUD_STORAGE_LIMITS["Free"];
  const bytesUsed = Number(data.bytes_used || 0);
  const percentUsed =
    limit > 0
      ? Math.min(100, Math.round((bytesUsed / limit) * 10_000) / 100)
      : 0;

  return {
    ...data,
    bytes_limit: limit,
    bytes_used: bytesUsed,
    files_count: Number(data.files_count || 0),
    over_limit: bytesUsed >= limit,
    percent_used: percentUsed,
    tier,
  };
}

export async function verifyCode(code: string): Promise<MaiVerifyCodeResponse> {
  return requestUrl<MaiVerifyCodeResponse>(SITE_API_ROUTES.accountPlan, {
    body: JSON.stringify({ action: "redeem_code", code }),
    method: "POST",
  });
}

export async function downgradeToFree(): Promise<MaiVerifyCodeResponse> {
  return requestUrl<MaiVerifyCodeResponse>(SITE_API_ROUTES.accountPlan, {
    body: JSON.stringify({ action: "downgrade_free" }),
    method: "POST",
  });
}

export async function updateProfile(params: {
  username?: string;
  email?: string;
  phone?: string;
  password?: string;
  currentPassword?: string;
  newsletter?: boolean;
  notify_limits?: boolean;
}): Promise<{
  success: boolean;
  username?: string;
  tier?: string;
  email?: string;
  phone?: string;
  newsletter?: boolean;
  notify_limits?: boolean;
  error?: string;
}> {
  return request("/update-profile", {
    body: JSON.stringify(params),
    method: "POST",
  });
}

export async function uploadAvatar(
  file: File
): Promise<{ success: boolean; avatarUrl?: string; error?: string }> {
  const formData = new FormData();
  formData.append("avatar", file);

  const res = await fetch(`${SITE_BACKEND_BASE}/upload-avatar`, {
    body: formData,
    credentials: "same-origin",
    method: "POST",
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new MaiApiError(
      errorMessage(data, `Erreur HTTP ${res.status}`),
      res.status
    );
  }
  return data as { success: boolean; avatarUrl?: string; error?: string };
}

export type MaiAudioUsage = {
  plan: string;
  requestsCount: number;
  resetAt: string;
  tokensUsed: number;
  userId: string;
  weekStart: string;
  weeklyLimit: number;
};

/**
 * Usage audio : même source que l'IA (Neon), donc plus de faux « 0 % » quand
 * l'ancien relais `/v1/audio/usage` ne répond plus.
 */
export async function getAudioUsage(): Promise<MaiAudioUsage> {
  const data = await fetchAccountUsage();
  const speech = data.speech;
  if (!speech) {
    throw new MaiApiError("Usage audio indisponible sur cette instance.", 503);
  }

  const tier = speech.tier || data.user?.tier || "Free";
  const rawLimit = Number(speech.limit ?? 0);
  const weeklyLimit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? rawLimit
      : (TIER_SPEECH_LIMITS[tier] ?? TIER_SPEECH_LIMITS.Free);

  return {
    plan: tier,
    requestsCount: Number(speech.requestsCount ?? 0),
    resetAt: speech.resetAt ?? "",
    tokensUsed: Number(speech.tokensUsed ?? 0),
    userId: String(data.user?.id ?? ""),
    weekStart: data.weekStart ?? "",
    weeklyLimit,
  };
}
