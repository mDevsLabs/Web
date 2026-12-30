import { tool } from "ai";
import { z } from "zod";

/**
 * Convertisseur de devises — aucune interpolation de saisie dans une URL,
 * délai maximal sur chaque appel réseau, pas de repli crypto → API fiduciaire,
 * et cache mémoire borné à courte durée avec date/horodatage du taux.
 */

// Principaux symboles de monnaies
const CURRENCY_SYMBOLS: Record<string, string> = {
  AUD: "A$",
  BRL: "R$",
  CAD: "C$",
  CHF: "CHF",
  CNY: "¥",
  EUR: "€",
  GBP: "£",
  INR: "₹",
  JPY: "¥",
  USD: "$",
};

const FETCH_TIMEOUT_MS = 8000;
const RATE_CACHE_TTL_MS = 60_000;
const RATE_CACHE_MAX_ENTRIES = 100;

/** Seuls des codes ISO 4217 à trois lettres (ou BTC/ETH/SOL) sont acceptés. */
const CODE_ISO_4217 = /^[A-Z]{3}$/;
const CRYPTO_IDS: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  SOL: "solana",
};

type CachedRateEntry = {
  expiresAt: number;
  fetchedAt: string;
  rate: number;
  rateDate: string;
  source: "coingecko" | "frankfurter";
};

const rateCache = new Map<string, CachedRateEntry>();

/** Vide le cache de taux (utile pour les tests unitaires). */
export function clearCurrencyRateCache(): void {
  rateCache.clear();
}

function getCachedRate(from: string, to: string): CachedRateEntry | null {
  const key = `${from}:${to}`;
  const entry = rateCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() >= entry.expiresAt) {
    rateCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedRate(
  from: string,
  to: string,
  entry: Omit<CachedRateEntry, "expiresAt">
): void {
  const now = Date.now();
  if (rateCache.size >= RATE_CACHE_MAX_ENTRIES) {
    for (const [k, v] of rateCache) {
      if (now >= v.expiresAt) {
        rateCache.delete(k);
      }
    }
    if (rateCache.size >= RATE_CACHE_MAX_ENTRIES) {
      const oldestKey = rateCache.keys().next().value;
      if (oldestKey !== undefined) {
        rateCache.delete(oldestKey);
      }
    }
  }
  rateCache.set(`${from}:${to}`, {
    ...entry,
    expiresAt: now + RATE_CACHE_TTL_MS,
  });
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "TimeoutError" || err.name === "AbortError")
  );
}

function roundForCurrency(value: number, isCrypto: boolean): number {
  const precision = isCrypto ? 8 : 4;
  return Number(value.toFixed(precision));
}

/** Normalise et valide un code : `null` signale une entrée hostile. */
function normalizeCurrencyCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return CODE_ISO_4217.test(code) ? code : null;
}

/** Construit une URL sans jamais interpoler la saisie dans le chemin. */
function buildApiUrl(
  base: string,
  params: Record<string, string>
): string | null {
  try {
    const url = new URL(base);
    for (const [name, value] of Object.entries(params)) {
      url.searchParams.set(name, value);
    }
    return url.toString();
  } catch {
    return null;
  }
}

export const currencyConverter = tool({
  description:
    "Convertir des devises fiduciaires (EUR, USD, GBP, JPY, CAD, CHF, etc.) et cryptomonnaies courantes (BTC, ETH, SOL) en temps réel avec taux de change actualisés (date et source incluses). Permet également d'éviter des appels répétés grâce à un cache court de 60 secondes.",
  execute: async (input) => {
    const from = normalizeCurrencyCode(input.from);
    const to = normalizeCurrencyCode(input.to);
    const amount = input.amount ?? 1;

    if (!from || !to) {
      return {
        error:
          "Code devise invalide : seuls les codes ISO 4217 à trois lettres (ex : EUR, USD) et BTC/ETH/SOL sont acceptés.",
      };
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return { error: "Le montant doit être un nombre strictement positif." };
    }

    if (from === to) {
      const nowIso = new Date().toISOString();
      return {
        amount,
        cached: false,
        date: nowIso.slice(0, 10),
        fetchedAt: nowIso,
        from,
        rate: 1,
        result: amount,
        source: "identity" as const,
        symbol: CURRENCY_SYMBOLS[to] || to,
        to,
      };
    }

    const isFromCrypto = Boolean(CRYPTO_IDS[from]);
    const isToCrypto = Boolean(CRYPTO_IDS[to]);
    const isCryptoPair = isFromCrypto || isToCrypto;

    const cachedEntry = getCachedRate(from, to);
    if (cachedEntry) {
      return {
        amount,
        cached: true,
        date: cachedEntry.rateDate,
        fetchedAt: cachedEntry.fetchedAt,
        from,
        rate: roundForCurrency(cachedEntry.rate, isCryptoPair),
        result: roundForCurrency(amount * cachedEntry.rate, isCryptoPair),
        source: cachedEntry.source,
        symbol: CURRENCY_SYMBOLS[to] || to,
        to,
      };
    }

    // Gestion de la crypto courante (BTC, ETH, SOL) via CoinGecko public API.
    // Ne jamais basculer vers Frankfurter (monnaies fiduciaires uniquement) en cas d'échec.
    if (isCryptoPair) {
      const cryptoKey = isFromCrypto ? CRYPTO_IDS[from] : CRYPTO_IDS[to];
      const vsKey = isFromCrypto ? to.toLowerCase() : from.toLowerCase();

      const url = buildApiUrl("https://api.coingecko.com/api/v3/simple/price", {
        ids: cryptoKey,
        include_last_updated_at: "true",
        vs_currencies: vsKey,
      });
      if (!url) {
        return { error: "URL de conversion cryptomonnaie invalide." };
      }

      try {
        const resp = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });

        if (!resp.ok) {
          if (resp.status === 429) {
            return {
              error:
                "Le service de taux des cryptomonnaies est temporairement limité (trop de requêtes). Veuillez réessayer dans quelques instants.",
            };
          }
          return {
            error: `Le service de taux des cryptomonnaies est momentanément indisponible (HTTP ${resp.status}).`,
          };
        }

        const data = (await resp.json()) as Record<
          string,
          Record<string, unknown> | undefined
        >;
        const coinData = data?.[cryptoKey];
        const rawPrice = coinData?.[vsKey];

        if (
          typeof rawPrice !== "number" ||
          !Number.isFinite(rawPrice) ||
          rawPrice <= 0
        ) {
          return {
            error: `Taux de change cryptomonnaie introuvable pour la paire ${from}/${to}.`,
          };
        }

        const unitRate = isFromCrypto ? rawPrice : 1 / rawPrice;
        if (!Number.isFinite(unitRate) || unitRate <= 0) {
          return {
            error: `Taux de change cryptomonnaie invalide pour la paire ${from}/${to}.`,
          };
        }

        const lastUpdated = coinData?.last_updated_at;
        const fetchedAt =
          typeof lastUpdated === "number" &&
          Number.isFinite(lastUpdated) &&
          lastUpdated > 0
            ? new Date(lastUpdated * 1000).toISOString()
            : new Date().toISOString();
        const rateDate = fetchedAt.slice(0, 10);

        setCachedRate(from, to, {
          fetchedAt,
          rate: unitRate,
          rateDate,
          source: "coingecko",
        });

        return {
          amount,
          cached: false,
          date: rateDate,
          fetchedAt,
          from,
          rate: roundForCurrency(unitRate, true),
          result: roundForCurrency(amount * unitRate, true),
          source: "coingecko" as const,
          symbol: CURRENCY_SYMBOLS[to] || to,
          to,
        };
      } catch (err: unknown) {
        if (isTimeoutError(err)) {
          return {
            error:
              "Le service de taux des cryptomonnaies n'a pas répondu à temps. Veuillez réessayer dans quelques instants.",
          };
        }
        return {
          error:
            "Impossible de joindre le service de taux des cryptomonnaies. Veuillez réessayer plus tard.",
        };
      }
    }

    // Devises fiduciaires via Frankfurter (BCE European Central Bank)
    try {
      const url = buildApiUrl("https://api.frankfurter.app/latest", {
        amount: String(amount),
        from,
        to,
      });
      if (!url) {
        return { error: "URL de conversion invalide." };
      }
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {
          error: `Conversion impossible entre "${from}" et "${to}". Vérifiez les codes de devises (ex : EUR, USD, GBP, JPY).`,
        };
      }

      const data = (await response.json()) as {
        date?: unknown;
        rates?: Record<string, unknown>;
      };
      const convertedValue = data?.rates?.[to];

      if (
        typeof convertedValue !== "number" ||
        !Number.isFinite(convertedValue)
      ) {
        return { error: `Taux de change introuvable pour ${to}.` };
      }

      const unitRate = convertedValue / amount;
      if (!Number.isFinite(unitRate) || unitRate <= 0) {
        return { error: `Taux de change invalide pour ${to}.` };
      }

      const fetchedAt = new Date().toISOString();
      const rateDate =
        typeof data.date === "string" && data.date.trim().length > 0
          ? data.date.trim()
          : fetchedAt.slice(0, 10);

      setCachedRate(from, to, {
        fetchedAt,
        rate: unitRate,
        rateDate,
        source: "frankfurter",
      });

      return {
        amount,
        cached: false,
        date: rateDate,
        fetchedAt,
        from,
        rate: roundForCurrency(unitRate, false),
        result: roundForCurrency(convertedValue, false),
        source: "frankfurter" as const,
        symbol: CURRENCY_SYMBOLS[to] || to,
        to,
      };
    } catch (err: unknown) {
      if (isTimeoutError(err)) {
        return {
          error:
            "Le service de taux de change n'a pas répondu à temps. Veuillez réessayer dans quelques instants.",
        };
      }
      return {
        error: `Erreur lors de la conversion de devise : ${err instanceof Error ? err.message : "inconnue"}`,
      };
    }
  },
  inputSchema: z.object({
    amount: z
      .number()
      .positive()
      .optional()
      .describe("Montant à convertir (défaut: 1)"),
    from: z
      .string()
      .regex(/^[A-Za-z]{3}$/)
      .describe(
        "Code devise source ISO 4217 (ex: EUR, USD, GBP, JPY, CHF, CAD) ou crypto (BTC, ETH, SOL)"
      ),
    to: z
      .string()
      .regex(/^[A-Za-z]{3}$/)
      .describe(
        "Code devise cible ISO 4217 (ex: USD, EUR, GBP, JPY) ou crypto (BTC, ETH, SOL)"
      ),
  }),
});
