import { tool } from "ai";
import { z } from "zod";

/**
 * Convertisseur de devises — aucune interpolation de saisie dans une URL.
 *
 * Les codes sont validés contre le seul forme autorisée (ISO 4217 à trois
 * lettres, ou crypto explicitement connue) puis encodés via `URLSearchParams` :
 * une entrée comme `USD/../admin` doit être refusée AVANT tout appel réseau.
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

/** Seuls des codes ISO 4217 à trois lettres (ou BTC/ETH/SOL) sont acceptés. */
const CODE_ISO_4217 = /^[A-Z]{3}$/;
const CRYPTO_IDS: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  SOL: "solana",
};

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
    "Convertir des devises fiduciaires (EUR, USD, GBP, JPY, CAD, CHF, etc.) et cryptomonnaies courantes (BTC, ETH, SOL) en temps réel avec taux de change actualisés. Permet également de lister les taux de conversion d'une devise de base vers plusieurs devises cibles.",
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
      return {
        amount,
        date: new Date().toISOString().split("T")[0],
        from,
        rate: 1,
        result: amount,
        symbol: CURRENCY_SYMBOLS[to] || to,
        to,
      };
    }

    // Gestion de la crypto courante (BTC, ETH, SOL) via CoinGecko public API
    if (CRYPTO_IDS[from] || CRYPTO_IDS[to]) {
      try {
        const cryptoKey = CRYPTO_IDS[from] ? CRYPTO_IDS[from] : CRYPTO_IDS[to];
        const fiatKey = CRYPTO_IDS[from]
          ? to.toLowerCase()
          : from.toLowerCase();

        const url = buildApiUrl(
          "https://api.coingecko.com/api/v3/simple/price",
          { ids: cryptoKey, vs_currencies: fiatKey }
        );
        if (!url) {
          return { error: "URL de conversion invalide." };
        }
        const resp = await fetch(url, {
          headers: { Accept: "application/json" },
        });

        if (resp.ok) {
          const data = await resp.json();
          const cryptoPriceInFiat = data[cryptoKey]?.[fiatKey];
          if (cryptoPriceInFiat) {
            let result: number;
            let rate: number;

            if (CRYPTO_IDS[from]) {
              // Crypto -> Fiat
              rate = cryptoPriceInFiat;
              result = amount * rate;
            } else {
              // Fiat -> Crypto
              rate = 1 / cryptoPriceInFiat;
              result = amount * rate;
            }

            return {
              amount,
              date: new Date().toISOString().split("T")[0],
              from,
              rate: Number(rate.toFixed(6)),
              result: Number(result.toFixed(6)),
              symbol: CURRENCY_SYMBOLS[to] || to,
              to,
            };
          }
        }
      } catch {
        // Fallback ou continuation vers devises fiduciaires si échec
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
      });

      if (!response.ok) {
        return {
          error: `Conversion impossible entre "${from}" et "${to}". Vérifiez les codes de devises (ex: EUR, USD, GBP, JPY).`,
        };
      }

      const data = await response.json();
      const convertedValue = data.rates?.[to];

      if (typeof convertedValue !== "number") {
        return { error: `Taux de change introuvable pour ${to}.` };
      }

      const unitRate = convertedValue / amount;

      return {
        amount,
        date: data.date || new Date().toISOString().split("T")[0],
        from,
        rate: Number(unitRate.toFixed(4)),
        result: Number(convertedValue.toFixed(4)),
        symbol: CURRENCY_SYMBOLS[to] || to,
        to,
      };
    } catch (err: any) {
      return {
        error: `Erreur lors de la conversion de devise : ${err.message || "inconnue"}`,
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
