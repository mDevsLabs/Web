// Réexport du module partagé : les types, limites et transitions du support
// existent en UN seul endroit (`lib/support/types.ts`), commun à l'hôte et à
// `apps/site`. Les composants continuent d'importer ce chemin historique.

// La décision d'administration n'est pas locale : autorité unique dans
// `lib/auth/admin-policy.ts` (rôle en base, puis allowlists d'e-mails/IDs).
export { isAdminUser } from "@/lib/auth/admin-policy";
export * from "@/lib/support/types";
