import { tool } from "ai";
import QRCode from "qrcode";
import { z } from "zod";

/**
 * Génération de QR code — ENTIÈREMENT LOCALE, aucun service tiers.
 *
 * La version précédente envoyait le texte (liens signés, vCard, configurations
 * Wi-Fi) à `api.qrserver.com` et renvoyait une URL que le navigateur allait
 * recharger plus tard : les données utilisateur quittaient l'instance sans que
 * ce transfert soit documenté. La bibliothèque `qrcode` déjà dépendance du
 * projet suffit ; aucun paramètre n'est interpolé dans une URL distante.
 */

const MAX_QR_BYTES = 1200;
const HEX_COLOR = /^[0-9a-f]{6}$/i;

function normalizeColor(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? fallback).replace("#", "").trim();
  return HEX_COLOR.test(cleaned) ? cleaned.toLowerCase() : fallback;
}

export const qrCodeGenerator = tool({
  description:
    "Générer un QR Code vectoriel haute définition (SVG ou PNG) pour un lien Web, un texte, une configuration de réseau Wi-Fi ou des coordonnées vCard. Le rendu est local : aucune donnée n'est envoyée à un service externe.",
  execute: async (input) => {
    const {
      data,
      size = 300,
      margin = 2,
      errorCorrection = "M",
      format = "svg",
    } = input;
    const trimmed = data.trim();
    if (!trimmed) {
      return { error: "Contenu du QR code manquant ou vide." };
    }
    if (Buffer.byteLength(trimmed, "utf8") > MAX_QR_BYTES) {
      return {
        error: `Contenu du QR code trop volumineux (max ${MAX_QR_BYTES} octets).`,
      };
    }

    const dark = `#${normalizeColor(input.color, "000000")}`;
    const light = `#${normalizeColor(input.bgColor, "ffffff")}`;
    const options = {
      color: { dark, light },
      errorCorrectionLevel: errorCorrection,
      margin,
      width: size,
    };

    try {
      if (format === "svg") {
        const svg = await QRCode.toString(trimmed, { ...options, type: "svg" });
        return {
          color: dark,
          data: trimmed,
          format: "svg",
          imageUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
          size,
          svg,
        };
      }

      const imageUrl = await QRCode.toDataURL(trimmed, options);
      return {
        color: dark,
        data: trimmed,
        format: "png",
        imageUrl,
        size,
      };
    } catch (err: any) {
      return {
        error: `Erreur lors de la génération du QR code : ${err?.message || "inconnue"}`,
      };
    }
  },
  inputSchema: z.object({
    bgColor: z
      .string()
      .optional()
      .describe("Couleur d'arrière-plan hexadécimale (défaut: 'ffffff')"),
    color: z
      .string()
      .optional()
      .describe(
        "Couleur du QR code en code hexadécimal sans dièse ou avec (défaut: '000000')"
      ),
    data: z
      .string()
      .min(1)
      .max(2000)
      .describe(
        "Le texte, lien URL, contact vCard ou configuration Wi-Fi à encoder dans le QR Code"
      ),
    errorCorrection: z
      .enum(["L", "M", "Q", "H"])
      .optional()
      .describe(
        "Niveau de correction d'erreurs (L: 7%, M: 15%, Q: 25%, H: 30%, défaut: M)"
      ),
    format: z
      .enum(["svg", "png"])
      .optional()
      .describe(
        "Format de sortie souhaité : 'svg' (recommandé, vectoriel) ou 'png'"
      ),
    margin: z
      .number()
      .int()
      .min(0)
      .max(20)
      .optional()
      .describe("Marge blanche autour du code (défaut: 2)"),
    size: z
      .number()
      .int()
      .min(100)
      .max(1000)
      .optional()
      .describe("Dimension en pixels (largeur et hauteur, défaut: 300)"),
  }),
});
