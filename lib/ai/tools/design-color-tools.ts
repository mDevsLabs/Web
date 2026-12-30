import { tool } from "ai";
import { z } from "zod";

/**
 * Outil IA déterministe de design & accessibilité couleur :
 * - calcul exact du contraste WCAG 2.1 (AA/AAA + teinte de repli accessible),
 * - harmonies chromatiques (complémentaire, analogue, triadique),
 * - génération d'échelle 50→950 exportable en variables CSS.
 */

type Rgb = { b: number; g: number; r: number };
type Hsl = { h: number; l: number; s: number };

function parseHexColor(raw: string): Rgb | null {
  const clean = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      b: Number.parseInt(clean[2] + clean[2], 16),
      g: Number.parseInt(clean[1] + clean[1], 16),
      r: Number.parseInt(clean[0] + clean[0], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      b: Number.parseInt(clean.slice(4, 6), 16),
      g: Number.parseInt(clean.slice(2, 4), 16),
      r: Number.parseInt(clean.slice(0, 2), 16),
    };
  }
  return null;
}

function rgbToHex({ r, g, b }: Rgb): string {
  const toHex = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return {
    h: Math.round(h),
    l: Math.round(l * 100),
    s: Math.round(s * 100),
  };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.min(100, Math.max(0, s)) / 100;
  const ln = Math.min(100, Math.max(0, l)) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hn < 60) [r1, g1, b1] = [c, x, 0];
  else if (hn < 120) [r1, g1, b1] = [x, c, 0];
  else if (hn < 180) [r1, g1, b1] = [0, c, x];
  else if (hn < 240) [r1, g1, b1] = [0, x, c];
  else if (hn < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return {
    b: Math.round((b1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    r: Math.round((r1 + m) * 255),
  };
}

function relativeLuminance({ r, g, b }: Rgb): number {
  const linearize = (channel: number) => {
    const s = channel / 255;
    return s <= 0.039_28 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function computeWcagContrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

function suggestAccessibleForeground(
  fg: Rgb,
  bg: Rgb,
  targetRatio = 4.5
): string {
  const bgLum = relativeLuminance(bg);
  const hsl = rgbToHsl(fg);
  const step = bgLum > 0.5 ? -2 : 2;
  for (let l = hsl.l; l >= 0 && l <= 100; l += step) {
    const candidate = hslToRgb({ h: hsl.h, l, s: hsl.s });
    if (computeWcagContrastRatio(candidate, bg) >= targetRatio) {
      return rgbToHex(candidate);
    }
  }
  return bgLum > 0.5 ? "#09090b" : "#fafafa";
}

export const designColorToolsSchema = z.object({
  background: z
    .string()
    .max(20)
    .optional()
    .describe("Couleur de fond HEX (ex. `#ffffff`), pour `contrast_wcag`."),
  color: z
    .string()
    .min(3)
    .max(20)
    .describe("Couleur principale HEX (ex. `#18181b` ou `#2563eb`)."),
  operation: z
    .enum(["contrast_wcag", "harmonies", "scale_tokens"])
    .describe("Opération : `contrast_wcag`, `harmonies` ou `scale_tokens`."),
  tokenPrefix: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,30}$/)
    .optional()
    .describe("Préfixe des variables CSS (défaut : `brand`)."),
});

export type DesignColorToolsInput = z.infer<typeof designColorToolsSchema>;

export function runDesignColorTools(input: DesignColorToolsInput) {
  const baseRgb = parseHexColor(input.color);
  if (!baseRgb) {
    return {
      error: "Couleur HEX invalide (exemples valides : #111 ou #2563eb).",
    };
  }

  if (input.operation === "contrast_wcag") {
    const bgRgb = parseHexColor(input.background ?? "#ffffff");
    if (!bgRgb) {
      return { error: "Couleur de fond HEX invalide." };
    }
    const ratio = computeWcagContrastRatio(baseRgb, bgRgb);
    const aaNormal = ratio >= 4.5;
    const aaaNormal = ratio >= 7;
    const aaLarge = ratio >= 3;
    const aaaLarge = ratio >= 4.5;

    return {
      aaLarge,
      aaNormal,
      aaaLarge,
      aaaNormal,
      background: rgbToHex(bgRgb),
      foreground: rgbToHex(baseRgb),
      operation: "contrast_wcag" as const,
      ratio,
      suggestedForeground: aaNormal
        ? null
        : suggestAccessibleForeground(baseRgb, bgRgb, 4.5),
    };
  }

  const baseHsl = rgbToHsl(baseRgb);

  if (input.operation === "harmonies") {
    const makeHex = (deltaHue: number) =>
      rgbToHex(hslToRgb({ ...baseHsl, h: baseHsl.h + deltaHue }));

    return {
      analogous: [makeHex(-30), rgbToHex(baseRgb), makeHex(30)],
      base: rgbToHex(baseRgb),
      complementary: [rgbToHex(baseRgb), makeHex(180)],
      operation: "harmonies" as const,
      splitComplementary: [rgbToHex(baseRgb), makeHex(150), makeHex(210)],
      triadic: [rgbToHex(baseRgb), makeHex(120), makeHex(240)],
    };
  }

  const prefix = input.tokenPrefix ?? "brand";
  const stops: Array<{ lightness: number; step: number }> = [
    { lightness: 97, step: 50 },
    { lightness: 93, step: 100 },
    { lightness: 86, step: 200 },
    { lightness: 76, step: 300 },
    { lightness: 64, step: 400 },
    { lightness: 52, step: 500 },
    { lightness: 42, step: 600 },
    { lightness: 33, step: 700 },
    { lightness: 24, step: 800 },
    { lightness: 16, step: 900 },
    { lightness: 9, step: 950 },
  ];

  const scale: Record<string, string> = {};
  const cssLines: string[] = [":root {"];
  for (const { step, lightness } of stops) {
    const hex = rgbToHex(
      hslToRgb({ h: baseHsl.h, l: lightness, s: baseHsl.s })
    );
    scale[String(step)] = hex;
    cssLines.push(`  --color-${prefix}-${step}: ${hex};`);
  }
  cssLines.push("}");

  return {
    base: rgbToHex(baseRgb),
    cssVariables: cssLines.join("\n"),
    operation: "scale_tokens" as const,
    scale,
  };
}

export const designColorTools = tool({
  description:
    "Outils design & accessibilité déterministes : calcul exact du ratio de contraste WCAG 2.1 (AA/AAA + suggestion accessible), harmonies de couleurs et échelles 50→950 en variables CSS.",
  execute: async (input) => runDesignColorTools(input),
  inputSchema: designColorToolsSchema,
});
