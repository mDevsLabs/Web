"use client";

import { z } from "zod";

/**
 * Désactive la sonde JIT (`new Function("")`) de Zod v4 côté navigateur.
 * Sous une CSP stricte sans `'unsafe-eval'`, cette sonde déclenchait un
 * rapport `securitypolicyviolation` (`script-src` / `blockedURI: "eval"`) à
 * chaque chargement de page, même si l'erreur était interceptée par Zod.
 */
z.config({ jitless: true });
