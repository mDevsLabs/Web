// Logique métier du support, PARTAGÉE par l'application hôte et `apps/site`.
import type { SupportServiceDeps } from "./core/mappers";
import { createSupportTicketActions } from "./core/mutations";
import { createSupportReadActions } from "./core/reads";

export {
  type CreateSupportTicketInput,
  computeAvgResolutionHours,
  isTicketOwner,
  isValidSupportUuid,
  mapAttachmentRow,
  mapMessageRow,
  mapTicketRow,
  parseCount,
  type SupportActor,
  type SupportServiceDeps,
  type SupportSql,
  type SupportTicketEmailPayload,
  supportOwnerLegacyAllowed,
} from "./core/mappers";

export type SupportService = ReturnType<typeof createSupportService>;

export function createSupportService(deps: SupportServiceDeps) {
  return {
    ...createSupportTicketActions(deps),
    ...createSupportReadActions(deps),
  };
}
