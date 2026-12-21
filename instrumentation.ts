/**
 * Télémétrie OPT-IN avec chargement paresseux.
 *
 * `registerOTel` + `registerTelemetry` étaient inconditionnels et importés
 * statiquement : même désactivés, `@ai-sdk/otel`, `@vercel/otel` et `ai`
 * étaient évalués à chaque démarrage à froid (CPU et mémoire facturés en
 * Fluid Compute).
 *
 * La télémétrie ne sert qu'au diagnostic : elle s'active explicitement avec
 * `OTEL_ENABLED=1`, puis charge dynamiquement les modules requis.
 */
export async function register() {
  if (process.env.OTEL_ENABLED !== "1") {
    return;
  }
  const [{ OpenTelemetry }, { registerOTel }, { registerTelemetry }] =
    await Promise.all([
      import("@ai-sdk/otel"),
      import("@vercel/otel"),
      import("ai"),
    ]);
  registerOTel({ serviceName: "chatbot" });
  registerTelemetry(new OpenTelemetry());
}
