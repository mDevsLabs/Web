/**
 * Extraction légère de la teinte dominante d'une pochette same-origin afin de
 * projeter un halo ambiant discret dans la vue « En cours de lecture » et le
 * visualiseur audio de mAI Music, avec mise en cache en mémoire.
 */

export type RgbTuple = readonly [number, number, number];

const MAX_CACHE_ENTRIES = 64;
const colorCache = new Map<string, RgbTuple | null>();

function rememberColor(key: string, value: RgbTuple | null): RgbTuple | null {
  if (colorCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = colorCache.keys().next().value;
    if (oldest !== undefined) {
      colorCache.delete(oldest);
    }
  }
  colorCache.set(key, value);
  return value;
}

export function extractCoverAccentRgb(
  src: string | null | undefined
): Promise<RgbTuple | null> {
  if (typeof window === "undefined" || !src) {
    return Promise.resolve(null);
  }
  if (colorCache.has(src)) {
    return Promise.resolve(colorCache.get(src) ?? null);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";

    const fail = () => resolve(rememberColor(src, null));

    img.onload = () => {
      try {
        const size = 16;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          fail();
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let vibrantR = 0;
        let vibrantG = 0;
        let vibrantB = 0;
        let vibrantWeight = 0;

        let allR = 0;
        let allG = 0;
        let allB = 0;
        let allCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3];
          if (alpha < 120) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          allR += r;
          allG += g;
          allB += b;
          allCount += 1;

          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const saturation = maxC === 0 ? 0 : (maxC - minC) / maxC;

          if (luma > 32 && luma < 232 && saturation > 0.18) {
            const weight = 0.4 + saturation * 1.8;
            vibrantR += r * weight;
            vibrantG += g * weight;
            vibrantB += b * weight;
            vibrantWeight += weight;
          }
        }

        if (vibrantWeight > 0) {
          resolve(
            rememberColor(src, [
              Math.round(vibrantR / vibrantWeight),
              Math.round(vibrantG / vibrantWeight),
              Math.round(vibrantB / vibrantWeight),
            ])
          );
          return;
        }
        if (allCount > 0) {
          resolve(
            rememberColor(src, [
              Math.round(allR / allCount),
              Math.round(allG / allCount),
              Math.round(allB / allCount),
            ])
          );
          return;
        }
        fail();
      } catch {
        fail();
      }
    };

    img.onerror = fail;
    img.src = src;
  });
}
