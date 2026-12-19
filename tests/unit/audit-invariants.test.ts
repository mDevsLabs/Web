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
  it("la gestion des clés API stocke une empreinte sans exposer le secret", () => {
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

  it("la révocation backend distingue révoqué, actif et inconnu", () => {
    const source = read("lib/vibe/server/api/backend/config.ts");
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
    const books = read("lib/vibe/server/api/backend/vibe-books.ts");
    expect(
      (books.match(/visibilityFilter\(userId\)/g) ?? []).length
    ).toBeGreaterThanOrEqual(2);
    const engage = [
      read("lib/vibe/server/api/backend/posts-engage/interactions.ts"),
      read("lib/vibe/server/api/backend/posts-engage/comments-and-pins.ts"),
    ].join("\n");
    expect(engage).toContain("canInteractWithPost");
    expect(engage).toContain("canViewPost");
    expect(engage).toContain("WITH inserted");
    expect(engage).toContain("WITH removed");
    const context = read("lib/vibe/server/api/backend/vibe-mai-core.ts");
    expect(context).toContain("visibilityFilter(viewerId)");
    expect(context).toContain("fetchApprovedImage");
    const core = read("lib/vibe/server/api/backend/vibe-posts-core.ts");
    expect(core).toContain("visibilityFilter(viewerId)");
    expect(core).toContain("blocked_users");
  });

  it("les réponses DM vérifient le fil et l'outil send_message le consentement", () => {
    const dms = read("lib/vibe/server/api/backend/vibe-dms-conversations.ts");
    expect(dms).toContain("r.conversation_id = m.conversation_id");
    expect(dms).toContain(
      "Message de réponse introuvable dans cette conversation."
    );
    expect(dms).toContain("assertDmRecipientAllowed");
    const fleet = read("lib/vibe/server/api/backend/vibe-mai-fleet.ts");
    expect(fleet).toContain("assertDmRecipientAllowed");
  });

  it("le chat Vibe valide le modèle et réserve le quota avant le fournisseur", () => {
    const source = read("lib/vibe/server/api/backend/vibe-mai-chat.ts");
    expect(source).toContain("requireChatModel");
    expect(source).toContain("reserveWeeklyTokens");
    expect(source).toContain("settleWeeklyTokens");
    expect(source).not.toContain("tokens_used + 250");
    expect(source).not.toMatch(/::date, 250\)/);
  });

  it("les stories appliquent la garde commune aux vues, réactions et votes", () => {
    const source = [
      read("lib/vibe/server/api/backend/stories/helpers.ts"),
      read("lib/vibe/server/api/backend/stories/routes.ts"),
    ].join("\n");
    expect(
      (source.match(/storyInteractionGuard\(sql, id, userId\)/g) ?? []).length
    ).toBeGreaterThanOrEqual(3);
    expect(source).toContain("decideStoryInteraction");
  });

  it("les suppressions cloud ne confirment qu'après le stockage", () => {
    const storage = read("lib/vibe/server/api/backend/storage/routes.ts");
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
