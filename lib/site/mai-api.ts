/**
 * Client HTTP des appels de compte du Site.
 *
 * Toutes les routes s'appuient directement sur l'application Next.js et Neon :
 * le cookie httpOnly `mai_session_token` est géré exclusivement côté serveur,
 * sans jeton exposé au navigateur.
 */

import { SITE_API_ROUTES } from "./api-routes";
import type {
  BillingProfileInput,
  StoredBillingProfile,
} from "./pricing-checkout";
import { TIER_TOKEN_LIMITS } from "./tiers";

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

/** Déconnexion : révoque la session et efface le cookie httpOnly côté serveur. */
export async function logout(): Promise<{ success: boolean }> {
  return requestUrl<{ success: boolean }>(SITE_API_ROUTES.authLogout, {
    method: "POST",
  });
}

/** Consommation réelle du compte, agrégée par l'hôte sur Neon. */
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
  storage?: {
    bytesLimit: number;
    bytesUsed: number;
    filesCount: number;
    overLimit: boolean;
    percentUsed: number;
    tier: string;
  } | null;
  user: {
    avatarUrl?: string | null;
    email: string;
    id?: string | number | null;
    newsletter?: boolean;
    notify_limits?: boolean;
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
    newsletter: data.user?.newsletter,
    notify_limits: data.user?.notify_limits,
    phone: data.user?.phone ?? undefined,
    resetAt: data.ai?.resetAt ?? "",
    tier,
    tokensUsed: Number(data.ai?.tokensUsed ?? 0),
    username: data.user?.username ?? "",
    weekStart: data.weekStart ?? "",
  };
}

export async function getBillingProfile(): Promise<{
  billingProfile: StoredBillingProfile | null;
  tier: string;
}> {
  return requestUrl<{
    billingProfile: StoredBillingProfile | null;
    tier: string;
  }>(SITE_API_ROUTES.accountPlan, {
    method: "GET",
  });
}

export async function verifyCode(
  code: string,
  options?: { billing?: BillingProfileInput; paymentMethod?: "code" }
): Promise<MaiVerifyCodeResponse> {
  return requestUrl<MaiVerifyCodeResponse>(SITE_API_ROUTES.accountPlan, {
    body: JSON.stringify({
      action: "redeem_code",
      code,
      paymentMethod: options?.paymentMethod ?? "code",
      ...(options?.billing ? { billing: options.billing } : {}),
    }),
    method: "POST",
  });
}

export async function downgradeToFree(): Promise<MaiVerifyCodeResponse> {
  return requestUrl<MaiVerifyCodeResponse>(SITE_API_ROUTES.accountPlan, {
    body: JSON.stringify({ action: "downgrade_free" }),
    method: "POST",
  });
}
