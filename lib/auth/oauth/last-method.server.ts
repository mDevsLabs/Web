import "server-only";

import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { isProductionEnvironment } from "@/lib/constants";
import {
  LAST_LOGIN_METHOD_COOKIE,
  LAST_LOGIN_METHOD_MAX_AGE_S,
  parseLastLoginMethod,
} from "./last-method";
import type { AuthLoginMethod } from "./providers";

function cookieOptions() {
  return {
    httpOnly: true,
    maxAge: LAST_LOGIN_METHOD_MAX_AGE_S,
    path: "/",
    sameSite: "lax" as const,
    secure: isProductionEnvironment,
  };
}

/**
 * Lit la dernière méthode de connexion validée côté serveur (évite tout flash
 * d'hydratation sur /login et /register tout en conservant `HttpOnly`).
 */
export async function getLastLoginMethodFromCookies(): Promise<AuthLoginMethod | null> {
  try {
    const cookieStore = await cookies();
    return parseLastLoginMethod(
      cookieStore.get(LAST_LOGIN_METHOD_COOKIE)?.value
    );
  } catch {
    return null;
  }
}

/** Pose le cookie dans une Server Action ou un handler utilisant `cookies()`. */
export async function setLastLoginMethodCookie(
  method: AuthLoginMethod
): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.set(LAST_LOGIN_METHOD_COOKIE, method, cookieOptions());
  } catch {
    // Lecture seule en test ou contexte sans écriture cookies.
  }
}

/** Pose le cookie directement sur une réponse `NextResponse` (redirect / JSON). */
export function applyLastLoginMethodCookie(
  response: NextResponse,
  method: AuthLoginMethod
): void {
  response.cookies.set(LAST_LOGIN_METHOD_COOKIE, method, cookieOptions());
}
