import { tool } from "ai";
import { z } from "zod";

const DEFAULT_PALETTE = [
  "#6366f1", // indigo
  "#06b6d4", // cyan
  "#10b981", // emerald
  "#f59e0b", // amber
  "#ec4899", // pink
  "#8b5cf6", // purple
  "#3b82f6", // blue
  "#14b8a6", // teal
  "#f97316", // orange
  "#ef4444", // red
];

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const FULL_CIRCLE_EPSILON = 1e-6;

/** Échappe tout caractère spécial XML pour garder un SVG valide et sûr. */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Valide une couleur hexadécimale et retombe sur la palette par défaut sinon. */
export function sanitizeChartColor(
  raw: string | undefined,
  fallback: string
): string {
  const cleaned = (raw ?? "").trim();
  return HEX_COLOR_RE.test(cleaned) ? cleaned.toLowerCase() : fallback;
}

function truncateLabel(label: string, maxLength: number): string {
  return label.length > maxLength ? `${label.slice(0, maxLength - 1)}…` : label;
}

function generateBarChartSvg({
  title,
  data,
  xAxisLabel,
  yAxisLabel,
  width = 600,
  height = 360,
}: {
  title: string;
  data: Array<{ label: string; value: number; color?: string }>;
  xAxisLabel?: string;
  yAxisLabel?: string;
  width?: number;
  height?: number;
}): string {
  const margin = { bottom: 60, left: 60, right: 30, top: 50 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;

  const maxValue = Math.max(...data.map((d) => d.value), 1);
  const barWidth = Math.max(16, Math.min(60, (plotWidth / data.length) * 0.7));
  const step = plotWidth / data.length;

  const bars = data
    .map((d, i) => {
      const barHeight = Math.max(0, (d.value / maxValue) * plotHeight);
      const x = margin.left + i * step + (step - barWidth) / 2;
      const y = margin.top + plotHeight - barHeight;
      const color = sanitizeChartColor(
        d.color,
        DEFAULT_PALETTE[i % DEFAULT_PALETTE.length]
      );
      const fullLabel = escapeXml(d.label);
      const shortLabel = escapeXml(truncateLabel(d.label, 12));

      return `
      <g>
        <rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="4" fill="${color}">
          <title>${fullLabel}: ${d.value}</title>
        </rect>
        <text x="${x + barWidth / 2}" y="${y - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="#64748b">${d.value}</text>
        <text x="${x + barWidth / 2}" y="${margin.top + plotHeight + 18}" text-anchor="middle" font-size="11" fill="#475569">${shortLabel}</text>
      </g>`;
    })
    .join("");

  const safeTitle = escapeXml(title);
  const safeXAxis = xAxisLabel ? escapeXml(xAxisLabel) : "";
  const safeYAxis = yAxisLabel ? escapeXml(yAxisLabel) : "";

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, sans-serif">
  <rect width="${width}" height="${height}" rx="12" fill="#ffffff" />
  <text x="${width / 2}" y="30" text-anchor="middle" font-size="16" font-weight="bold" fill="#0f172a">${safeTitle}</text>
  ${safeYAxis ? `<text x="15" y="${height / 2}" text-anchor="middle" font-size="11" fill="#94a3b8" transform="rotate(-90 15 ${height / 2})">${safeYAxis}</text>` : ""}
  ${safeXAxis ? `<text x="${width / 2}" y="${height - 10}" text-anchor="middle" font-size="11" fill="#94a3b8">${safeXAxis}</text>` : ""}
  <line x1="${margin.left}" y1="${margin.top + plotHeight}" x2="${width - margin.right}" y2="${margin.top + plotHeight}" stroke="#e2e8f0" stroke-width="1.5" />
  ${bars}
</svg>`.trim();
}

function generatePieChartSvg({
  title,
  data,
  width = 500,
  height = 360,
  isDoughnut = false,
}: {
  title: string;
  data: Array<{ label: string; value: number; color?: string }>;
  width?: number;
  height?: number;
  isDoughnut?: boolean;
}): string {
  const total = data.reduce((acc, d) => acc + d.value, 0);
  const cx = width * 0.36;
  const cy = height * 0.55;
  const radius = Math.min(width * 0.28, height * 0.35);
  const innerRadius = isDoughnut ? radius * 0.55 : 0;

  let currentAngle = -Math.PI / 2;
  const slices: string[] = [];
  const legend: string[] = [];

  data.forEach((d, i) => {
    const color = sanitizeChartColor(
      d.color,
      DEFAULT_PALETTE[i % DEFAULT_PALETTE.length]
    );
    const pct = Math.round((d.value / total) * 100);
    const fullLabel = escapeXml(d.label);
    const shortLabel = escapeXml(truncateLabel(d.label, 18));
    const sliceTitle = `<title>${fullLabel}: ${d.value} (${pct}%)</title>`;

    if (d.value > 0) {
      const sliceAngle = (d.value / total) * 2 * Math.PI;
      if (sliceAngle >= 2 * Math.PI - FULL_CIRCLE_EPSILON) {
        // Part unique (100 %) : un arc SVG dont le départ et l'arrivée
        // coïncident dégénère et ne dessine rien.
        if (innerRadius > 0) {
          const fullDoughnutPath = [
            `M ${cx} ${cy - radius}`,
            `A ${radius} ${radius} 0 1 0 ${cx} ${cy + radius}`,
            `A ${radius} ${radius} 0 1 0 ${cx} ${cy - radius} Z`,
            `M ${cx} ${cy - innerRadius}`,
            `A ${innerRadius} ${innerRadius} 0 1 1 ${cx} ${cy + innerRadius}`,
            `A ${innerRadius} ${innerRadius} 0 1 1 ${cx} ${cy - innerRadius} Z`,
          ].join(" ");
          slices.push(
            `<path d="${fullDoughnutPath}" fill="${color}" fill-rule="evenodd" stroke="#ffffff" stroke-width="2">${sliceTitle}</path>`
          );
        } else {
          slices.push(
            `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${color}" stroke="#ffffff" stroke-width="2">${sliceTitle}</circle>`
          );
        }
      } else {
        const startAngle = currentAngle;
        const endAngle = currentAngle + sliceAngle;
        currentAngle = endAngle;

        const x1 = cx + radius * Math.cos(startAngle);
        const y1 = cy + radius * Math.sin(startAngle);
        const x2 = cx + radius * Math.cos(endAngle);
        const y2 = cy + radius * Math.sin(endAngle);

        const largeArcFlag = sliceAngle > Math.PI ? 1 : 0;

        let pathD = "";
        if (innerRadius > 0) {
          const ix1 = cx + innerRadius * Math.cos(endAngle);
          const iy1 = cy + innerRadius * Math.sin(endAngle);
          const ix2 = cx + innerRadius * Math.cos(startAngle);
          const iy2 = cy + innerRadius * Math.sin(startAngle);
          pathD = `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${ix2} ${iy2} Z`;
        } else {
          pathD = `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${x2} ${y2} Z`;
        }

        slices.push(
          `<path d="${pathD}" fill="${color}" stroke="#ffffff" stroke-width="2">${sliceTitle}</path>`
        );
      }
    }

    const legendY = 60 + i * 24;
    if (legendY < height - 20) {
      legend.push(`
        <g transform="translate(${width * 0.68}, ${legendY})">
          <rect width="12" height="12" rx="3" fill="${color}" />
          <text x="18" y="10" font-size="11" fill="#334155"><title>${fullLabel} (${pct}%)</title>${shortLabel} (${pct}%)</text>
        </g>
      `);
    }
  });

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, sans-serif">
  <rect width="${width}" height="${height}" rx="12" fill="#ffffff" />
  <text x="${width / 2}" y="32" text-anchor="middle" font-size="16" font-weight="bold" fill="#0f172a">${escapeXml(title)}</text>
  <g>${slices.join("")}</g>
  <g>${legend.join("")}</g>
</svg>`.trim();
}

export const generateChart = tool({
  description:
    "Générer un graphique visuel (barres, camembert, anneau/doughnut) au format SVG autonome à partir de données structurées. Idéal pour afficher des statistiques, comparaisons, répartitions et bilans chiffrés.",
  execute: async (input) => {
    const { chartType = "bar", data, title, xAxisLabel, yAxisLabel } = input;
    const cleanTitle = title.trim();

    if (!cleanTitle) {
      return { error: "Le titre du graphique est requis." };
    }

    if (!data || data.length === 0) {
      return { error: "Aucune donnée fournie pour générer le graphique." };
    }

    for (const point of data) {
      if (!Number.isFinite(point.value)) {
        return {
          error: `Valeur invalide pour « ${point.label} » : chaque point doit être un nombre fini.`,
        };
      }
      if (point.value < 0) {
        return {
          error:
            chartType === "pie" || chartType === "doughnut"
              ? `Valeur négative refusée pour « ${point.label} » (${point.value}) : un camembert ou un anneau n'accepte que des valeurs positives ou nulles.`
              : `Valeur négative refusée pour « ${point.label} » (${point.value}) : ce graphique en barres n'accepte que des valeurs positives ou nulles.`,
        };
      }
    }

    const total = data.reduce((acc, curr) => acc + curr.value, 0);
    if (!Number.isFinite(total)) {
      return {
        error: "La somme des valeurs dépasse la limite numérique autorisée.",
      };
    }

    if ((chartType === "pie" || chartType === "doughnut") && total <= 0) {
      return {
        error:
          "La somme des valeurs doit être strictement positive pour générer un graphique en camembert ou en anneau.",
      };
    }

    let svg = "";
    if (chartType === "pie" || chartType === "doughnut") {
      svg = generatePieChartSvg({
        data,
        isDoughnut: chartType === "doughnut",
        title: cleanTitle,
      });
    } else {
      svg = generateBarChartSvg({
        data,
        title: cleanTitle,
        xAxisLabel,
        yAxisLabel,
      });
    }

    const average = total / data.length;

    return {
      average: Number(average.toFixed(2)),
      chartType,
      dataPoints: data.length,
      svg,
      title: cleanTitle,
      total: Number(total.toFixed(4)),
    };
  },
  inputSchema: z.object({
    chartType: z
      .enum(["bar", "pie", "doughnut"])
      .optional()
      .describe(
        "Type de graphique : 'bar' (barres verticales), 'pie' (camembert), 'doughnut' (anneau)"
      ),
    data: z
      .array(
        z.object({
          color: z
            .string()
            .optional()
            .describe("Couleur hexadécimale (optionnel, ex: #6366f1)"),
          label: z.string().describe("Nom du point ou catégorie"),
          value: z
            .number()
            .finite()
            .describe("Valeur numérique finie, positive ou nulle"),
        })
      )
      .min(1)
      .max(30)
      .describe("Tableau des points de données (1 à 30 éléments)"),
    title: z.string().min(1).max(120).describe("Titre du graphique"),
    xAxisLabel: z
      .string()
      .optional()
      .describe("Légende de l'axe horizontal X (optionnel)"),
    yAxisLabel: z
      .string()
      .optional()
      .describe("Légende de l'axe vertical Y (optionnel)"),
  }),
});
