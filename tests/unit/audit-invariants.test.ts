import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(relative: string): string {
  return fs.readFileSync(path.join(process.cwd(), relative), "utf8");
}

/**
 * Invariants de sécurité des corrections d'audit. Ces assertions figent les
 * décisions structurelles (garde commune, filtres en base, réservation avant
 * le fournisseur) que des refactorisations pourraient défaire silencieusement.
 * Les comportements purs sont testés dans les fichiers dédiés.
 */
describe("Invariants d'audit — chemins serveur", () => {
  it("le middleware débite AVANT le handler et refuse si le quota est indisponible", () => {
    const source = read("api-middleware.ts");
    expect(source).toContain("reserveApiQuotaOrRefuse");
    expect(source).toContain(
      '"Quota service unavailable. Please retry later."'
    );
    expect(source).not.toContain("extractTierFromApiKey");
    expect(source).toContain("is_active");
    expect(source).toContain("user_blocked");
  });

  it("la gestion des clés API exige une session et ne renvoie jamais le secret", () => {
    const auth = read("auth.ts");
    const route = auth.slice(auth.indexOf('app.get("/api-keys"'));
    expect(route).not.toContain("api_key: k.api_key");
    expect(route).not.toMatch(/WHERE k\.api_key = \$\{token\}/);
    expect(route).toContain("exige une session utilisateur");
    expect(route).toContain("key_hint");

    const manager = read("apps/site/lib/api-key-manager.ts");
    // La clé créée est stockée sous forme d'empreinte, avec sa référence
    // publique — jamais le secret.
    expect(manager).toMatch(
      /VALUES \(\$\{userId\}, \$\{hash\}, \$\{prefix\}, \$\{last4\}/
    );
    expect(manager).not.toMatch(/OR k\.api_key = \$\{cleanedKey\}/);
  });

  it("le contournement de maintenance est fail-closed et comparé à temps constant", () => {
    const bypass = read("lib/maintenance/maintenance-bypass.ts");
    expect(bypass).not.toContain("mai-maintenance-internal-hmac-key");
    // Le fichier DOCUMENTE le retrait du repli `MCP_ENCRYPTION_KEY` ; la garde
    // doit porter sur le code, pas sur le commentaire qui l'explique.
    const bypassCode = bypass
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(bypassCode).not.toContain("MCP_ENCRYPTION_KEY");
    expect(bypass).toContain("timingSafeCompare");
    expect(bypass).toContain("randomBytes(16)");
  });

  it("aucun credential n'est lu dans la query string des routes API", () => {
    const middleware = read("api-middleware.ts");
    expect(middleware).not.toContain('c.req.query("api_key")');
    expect(middleware).not.toContain('c.req.query("key")');
    expect(middleware).not.toContain('c.req.query("token")');
  });

  it("la révocation backend distingue révoqué, actif et inconnu", () => {
    const source = read("config.ts");
    expect(source).toContain("evaluateRevocationProbes");
    expect(source).toContain("AuthAuthorityUnavailableError");
    expect(source).toContain("is_blocked");
  });

  it("l'image proxy utilise le transport sûr et n'accepte que les signatures raster", () => {
    const route = read("app/(chat)/api/mai-search/image-proxy/route.ts");
    expect(route).toContain("safeFetchBuffer");
    expect(route).toContain("sniffImageType");
    expect(route).not.toContain("isBlockedHost");
    expect(route).toContain("nosniff");
  });

  it("les livres, commentaires et le contexte mAI appliquent visibilityFilter", () => {
    const books = read("vibe-books.ts");
    expect(
      (books.match(/visibilityFilter\(userId\)/g) ?? []).length
    ).toBeGreaterThanOrEqual(2);
    const engage = read("vibe-posts-engage.ts");
    expect(engage).toContain("visibilityFilter(userId)");
    expect(engage).toContain("WITH inserted");
    expect(engage).toContain("WITH removed");
    const context = read("vibe-mai-core.ts");
    expect(context).toContain("visibilityFilter(viewerId)");
    expect(context).toContain("fetchApprovedImage");
    const core = read("vibe-posts-core.ts");
    expect(core).toContain("blocked_users");
  });

  it("les réponses DM vérifient le fil et l'outil send_message le consentement", () => {
    const dms = read("vibe-dms-conversations.ts");
    expect(dms).toContain("r.conversation_id = m.conversation_id");
    expect(dms).toContain(
      "Message de réponse introuvable dans cette conversation."
    );
    expect(dms).toContain("assertDmRecipientAllowed");
    const fleet = read("vibe-mai-fleet.ts");
    expect(fleet).toContain("assertDmRecipientAllowed");
  });

  it("le chat Vibe valide le modèle et réserve le quota avant le fournisseur", () => {
    const source = read("vibe-mai-chat.ts");
    expect(source).toContain("requireChatModel");
    expect(source).toContain("reserveWeeklyTokens");
    expect(source).toContain("settleWeeklyTokens");
    expect(source).not.toContain("tokens_used + 250");
    expect(source).not.toMatch(/::date, 250\)/);
  });

  it("les stories appliquent la garde commune aux vues, réactions et votes", () => {
    const source = read("vibe-stories.ts");
    expect(
      (source.match(/storyInteractionGuard\(sql, id, userId\)/g) ?? []).length
    ).toBeGreaterThanOrEqual(3);
    expect(source).toContain("decideStoryInteraction");
  });

  it("les générations directes comptent l'usage réel du fournisseur", () => {
    const models = read("models.ts");
    expect(models).toContain("forwardProviderResponse");
    expect(models).toContain("extractUsageFromSseText");
    expect(models).toContain("parseUsageLogPayload");
    expect(models).not.toContain("weekly_usage.tokens_used + 1");
  });

  it("les routes image réservent quota et propriété avant le fournisseur", () => {
    const images = read("images.ts");
    expect(images).toContain("reserveDailyImages");
    expect(images).toContain("classifyMidjourneyPath");
    expect(images).toContain("ownsImageTask");
    expect(images).toContain("mprojects_image_tasks");
  });

  it("les suppressions cloud ne confirment qu'après le stockage", () => {
    const storage = read("storage.ts");
    expect(storage).toContain("remoteDeleted");
    expect(storage).toContain("retryable: true");
    expect(storage).toContain("WITH removed AS");
    expect(storage).toContain("decidePublicUpload");
  });

  it("les notifications lues sont supprimées par filtre SQL", () => {
    const queries = read("lib/db/queries/notifications.ts");
    expect(queries).toContain("deleteReadNotifications");
    expect(queries).toContain("eq(notification.isRead, true)");
    expect(queries).toContain("returning({ id: notification.id })");
  });
});
