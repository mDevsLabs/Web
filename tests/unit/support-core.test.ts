// Le support n'a plus qu'UNE implémentation (`lib/support/core.ts`). Ces tests
// couvrent les décisions qui étaient dupliquées puis divergentes : création,
// lecture restreinte propriétaire/admin, transitions de statut et suppression.
import { afterEach, describe, expect, it } from "vitest";
import {
  createSupportService,
  isTicketOwner,
  mapAttachmentRow,
  type SupportActor,
  type SupportSql,
} from "@/lib/support/core";

const OWNER: SupportActor = {
  email: "owner@example.com",
  id: "u-owner",
  isAdmin: false,
  name: "Owner",
  tier: "Free",
};

const STRANGER: SupportActor = {
  email: "stranger@example.com",
  id: "u-stranger",
  isAdmin: false,
  name: "Stranger",
  tier: "Free",
};

const ADMIN: SupportActor = {
  email: "admin@example.com",
  id: "u-admin",
  isAdmin: true,
  name: "Admin",
  tier: "Max",
};

function ticketRow(overrides: Record<string, unknown> = {}) {
  return {
    archived_at: null,
    category: "Autre",
    created_at: new Date("2026-01-01T10:00:00Z"),
    description: "Description",
    id: "t1",
    is_archived: false,
    metadata: {},
    priority: "medium",
    project: "mAI Web",
    resolved_at: null,
    status: "open",
    ticket_number: 42,
    title: "Un titre",
    updated_at: new Date("2026-01-01T10:00:00Z"),
    user_email: OWNER.email,
    user_id: OWNER.id,
    user_name: OWNER.name,
    user_tier: OWNER.tier,
    ...overrides,
  };
}

type Handler = (
  text: string,
  values: unknown[]
) => Record<string, any>[] | undefined;

function makeSql(handler: Handler, calls: string[] = []): SupportSql {
  return async (strings, ...values) => {
    const text = strings.join("?");
    calls.push(text);
    return handler(text, values) ?? [];
  };
}

function serviceFor(
  actor: SupportActor,
  handler: Handler,
  calls: string[] = []
) {
  return createSupportService({
    actor,
    adminEmail: null,
    appUrl: "https://m-ai.fr",
    buildAttachmentUrl: (id) => `/api/support/download?id=${id}`,
    sql: makeSql(handler, calls),
  });
}

// `getTicketDetails` refuse tout identifiant qui n'est pas un UUID, avant
// même d'interroger la base.
const TICKET_UUID = "11111111-1111-4111-8111-111111111111";

const CREATE_INPUT = {
  category: "Autre",
  description: "Ma description",
  priority: "medium" as const,
  project: "mAI Web",
  title: "Mon ticket",
};

describe("module support partagé — création", () => {
  it("crée le ticket et son premier message", async () => {
    const calls: string[] = [];
    const service = serviceFor(
      OWNER,
      (text) => {
        if (text.includes("INSERT INTO support_tickets")) {
          return [ticketRow({ title: "Mon ticket" })];
        }
        if (text.includes("INSERT INTO support_ticket_messages")) {
          return [{ id: "m1" }];
        }
        return [];
      },
      calls
    );

    const result = await service.createSupportTicket(CREATE_INPUT);

    expect(result.success).toBe(true);
    expect(result).toMatchObject({ success: true, ticket: { id: "t1" } });
    expect(calls.some((c) => c.includes("INSERT INTO support_tickets"))).toBe(
      true
    );
    expect(
      calls.some((c) => c.includes("INSERT INTO support_ticket_messages"))
    ).toBe(true);
  });

  it("refuse un titre trop court SANS toucher la base", async () => {
    const calls: string[] = [];
    const service = serviceFor(OWNER, () => [], calls);

    const result = await service.createSupportTicket({
      ...CREATE_INPUT,
      title: "ab",
    });

    expect(result).toMatchObject({ success: false });
    expect(calls).toEqual([]);
  });
});

describe("module support partagé — lecture restreinte", () => {
  const handler: Handler = (text) => {
    if (text.includes("FROM support_tickets WHERE id")) {
      return [ticketRow()];
    }
    if (text.includes("FROM support_ticket_messages")) return [];
    if (text.includes("FROM support_ticket_attachments")) return [];
    return [];
  };

  it("autorise le propriétaire", async () => {
    const result: any = await serviceFor(OWNER, handler).getTicketDetails(
      TICKET_UUID
    );
    expect(result.success).toBe(true);
    expect(result.ticket?.id).toBe("t1");
  });

  it("autorise l'administrateur", async () => {
    const result: any = await serviceFor(ADMIN, handler).getTicketDetails(
      TICKET_UUID
    );
    expect(result.success).toBe(true);
    expect(result.isAdmin).toBe(true);
  });

  it("refuse un autre utilisateur (fail-closed)", async () => {
    const result: any = await serviceFor(STRANGER, handler).getTicketDetails(
      TICKET_UUID
    );
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/autorisation/);
  });

  it("refuse un identifiant qui n'est pas un UUID", async () => {
    const result = await serviceFor(OWNER, () => []).getTicketDetails(
      "pas-un-uuid"
    );
    expect(result).toMatchObject({
      error: "Ticket introuvable.",
      success: false,
    });
  });
});

describe("module support partagé — transitions et suppression", () => {
  it("refuse une transition depuis un statut terminal", async () => {
    const service = serviceFor(OWNER, (text) => {
      if (text.includes("FROM support_tickets WHERE id")) {
        return [ticketRow({ status: "resolved" })];
      }
      return [];
    });

    const result: any = await service.addTicketResponse({
      message: "",
      newStatus: "in_progress",
      ticketId: TICKET_UUID,
    });

    expect(result.success).toBe(false);
    // Depuis un statut terminal, le refus est explicite : seule la réouverture
    // est proposée.
    expect(result.error).toMatch(/Seule l'option 'Réouvert' est disponible/);
  });

  it("autorise la réouverture d'un ticket résolu par son propriétaire", async () => {
    const calls: string[] = [];
    const service = serviceFor(
      OWNER,
      (text) => {
        if (text.includes("FROM support_tickets WHERE id")) {
          return [ticketRow({ status: "resolved" })];
        }
        return [];
      },
      calls
    );

    const result = await service.addTicketResponse({
      message: "Toujours bloqué",
      newStatus: "reopened",
      ticketId: TICKET_UUID,
    });

    expect(result.success).toBe(true);
    expect(calls.some((c) => c.includes("resolved_at = NULL"))).toBe(true);
  });

  it("refuse la suppression par un autre utilisateur", async () => {
    const calls: string[] = [];
    const service = serviceFor(
      STRANGER,
      (text) => {
        if (text.includes("FROM support_tickets WHERE id"))
          return [ticketRow()];
        return [];
      },
      calls
    );

    const result = await service.deleteTicket({ ticketId: TICKET_UUID });
    expect(result.success).toBe(false);
    expect(calls.some((c) => c.includes("DELETE FROM support_tickets"))).toBe(
      false
    );
  });

  it("supprime pour le propriétaire, inscrit une tombstone durable et remonte les clés de fichiers", async () => {
    const calls: string[] = [];
    const service = serviceFor(
      OWNER,
      (text) => {
        if (text.includes("FROM support_tickets WHERE id"))
          return [ticketRow()];
        if (text.includes("FROM support_ticket_attachments")) {
          return [{ file_key: "k1", file_url: "u1" }];
        }
        return [];
      },
      calls
    );

    const result = await service.deleteTicket({ ticketId: TICKET_UUID });
    expect(result).toMatchObject({ purgedFileKeys: ["k1"], success: true });
    const tombstoneIdx = calls.findIndex((c) =>
      c.includes("INSERT INTO support_storage_tombstones")
    );
    const deleteTicketIdx = calls.findIndex((c) =>
      c.includes("DELETE FROM support_tickets")
    );
    expect(tombstoneIdx).toBeGreaterThanOrEqual(0);
    expect(deleteTicketIdx).toBeGreaterThan(tombstoneIdx);
  });

  it("refuse l'archivage par un autre utilisateur", async () => {
    const service = serviceFor(STRANGER, (text) => {
      if (text.includes("FROM support_tickets WHERE id")) return [ticketRow()];
      return [];
    });
    const result: any = await service.archiveTicket({
      archive: true,
      ticketId: TICKET_UUID,
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Non autorisé/);
  });

  it("A-05 : rejette tout ticketId non UUID dans les mutations SANS toucher la base", async () => {
    const calls: string[] = [];
    const service = serviceFor(OWNER, () => [], calls);

    expect(
      await service.addTicketResponse({ message: "hi", ticketId: "pas-uuid" })
    ).toMatchObject({ error: "Ticket introuvable.", success: false });
    expect(
      await service.updateTicketTitle({
        newTitle: "Nouveau titre",
        ticketId: "pas-uuid",
      })
    ).toMatchObject({ error: "Ticket introuvable.", success: false });
    expect(
      await service.archiveTicket({ archive: true, ticketId: "pas-uuid" })
    ).toMatchObject({ error: "Ticket introuvable.", success: false });
    expect(await service.deleteTicket({ ticketId: "pas-uuid" })).toMatchObject({
      error: "Ticket introuvable.",
      success: false,
    });
    expect(calls).toEqual([]);
  });

  it("A-05 : n'expose jamais error.message SQL brut au client", async () => {
    const failingSql: SupportSql = async () => {
      throw new Error(
        'relation "support_tickets" violates constraint "secret_col_idx"'
      );
    };
    const service = createSupportService({
      actor: OWNER,
      adminEmail: null,
      appUrl: "https://m-ai.fr",
      buildAttachmentUrl: (id) => `/api/support/download?id=${id}`,
      sql: failingSql,
    });

    const results = await Promise.all([
      service.getSupportDashboardData(),
      service.getTicketsList({}),
      service.getTicketDetails(TICKET_UUID),
      service.getSupportStats(),
      service.getTicketAttachments(TICKET_UUID),
      service.createSupportTicket(CREATE_INPUT),
      service.addTicketResponse({ message: "test", ticketId: TICKET_UUID }),
      service.updateTicketTitle({
        newTitle: "Titre valide",
        ticketId: TICKET_UUID,
      }),
      service.archiveTicket({ archive: true, ticketId: TICKET_UUID }),
      service.deleteTicket({ ticketId: TICKET_UUID }),
    ]);

    for (const res of results) {
      expect(res.success).toBe(false);
      expect(res.error).toBeTruthy();
      expect(res.error).not.toContain("secret_col_idx");
      expect(res.error).not.toContain("support_tickets");
    }
  });

  it("A-03 : rattache les pièces jointes uniquement sur uploader_id = actor.id par défaut", async () => {
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
    const attachmentUuid = "22222222-2222-4222-8222-222222222222";
    const calls: string[] = [];
    const service = serviceFor(
      OWNER,
      (text) => {
        if (text.includes("INSERT INTO support_tickets")) {
          return [ticketRow({ id: TICKET_UUID })];
        }
        if (text.includes("INSERT INTO support_ticket_messages")) {
          return [{ id: "33333333-3333-4333-8333-333333333333" }];
        }
        if (text.includes("FROM support_tickets WHERE id")) {
          return [ticketRow({ id: TICKET_UUID })];
        }
        if (text.includes("SELECT COUNT(*) as cnt")) {
          return [{ cnt: "0" }];
        }
        return [];
      },
      calls
    );

    await service.createSupportTicket({
      ...CREATE_INPUT,
      attachmentIds: [attachmentUuid],
    });
    await service.addTicketResponse({
      attachmentIds: [attachmentUuid],
      message: "Avec fichier",
      ticketId: TICKET_UUID,
    });

    const attachmentUpdates = calls.filter((c) =>
      c.includes("UPDATE support_ticket_attachments")
    );
    expect(attachmentUpdates.length).toBeGreaterThanOrEqual(2);
    for (const query of attachmentUpdates) {
      expect(query).toContain("uploader_id =");
      expect(query).not.toContain("uploader_email");
    }
  });
});

describe("module support partagé — helpers", () => {
  afterEach(() => {
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
  });

  it("ne reconnaît par défaut QUE l'identifiant canonique", () => {
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
    expect(isTicketOwner({ user_id: OWNER.id }, OWNER)).toBe(true);
    expect(isTicketOwner({ user_id: OWNER.email }, OWNER)).toBe(false);
    expect(isTicketOwner({ user_email: OWNER.email }, OWNER)).toBe(false);
    expect(isTicketOwner({ user_id: "autre" }, OWNER)).toBe(false);
  });

  it("tolère la forme e-mail sous CHAT_OWNER_LEGACY_MATCH=true", () => {
    process.env.CHAT_OWNER_LEGACY_MATCH = "true";
    expect(isTicketOwner({ user_id: OWNER.email }, OWNER)).toBe(true);
    expect(isTicketOwner({ user_email: OWNER.email }, OWNER)).toBe(true);
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
  });

  it("renvoie l'URL proxy, jamais l'URL brute de stockage", () => {
    const attachment = mapAttachmentRow(
      {
        created_at: new Date("2026-01-01T10:00:00Z"),
        file_key: "cle",
        file_name: "f.png",
        file_size: "12",
        file_url: "https://stockage.example/f.png",
        id: "a1",
        mime_type: "image/png",
        ticket_id: "t1",
        uploader_id: OWNER.id,
        uploader_role: "user",
      },
      (id) => `/api/support/download?id=${id}`
    );
    expect(attachment.file_size).toBe(12);
    expect(attachment.file_url).toBe("/api/support/download?id=a1");
  });
});
