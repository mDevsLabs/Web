export type MaintenanceSource = "instatus" | "database";

export interface MaintenanceRecord {
  accessCode: string;
  /**
   * Identifiant canonique local (UUID `"MaintenanceWindow"`) utilisé pour
   * signer et vérifier les jetons de contournement lorsqu'un enregistrement
   * Instatus (`instatus:<id>`) est fusionné avec le code d'accès local.
   */
  bypassId?: string;
  createdAt: string;
  description: string;
  durationMinutes?: number;
  endAt: string;
  externalStatus?: string;
  id: string;
  isActive: boolean;
  name: string;
  source?: MaintenanceSource;
  startAt: string;
  statusUrl?: string;
  updatedAt: string;
}

export type MaintenancePhase =
  "in_progress" | "scheduled" | "completed" | "cancelled";

export interface MaintenanceStatusResponse {
  currentMaintenance: {
    description: string;
    durationMinutes?: number;
    endAt: string;
    externalStatus?: string;
    id: string;
    name: string;
    phase: MaintenancePhase;
    source?: MaintenanceSource;
    startAt: string;
    statusUrl?: string;
  } | null;
  isUnderMaintenance: boolean;
  serverTime: string;
  source?: MaintenanceSource;
}

export interface CreateMaintenanceInput {
  accessCode?: string;
  description?: string;
  endAt: Date;
  name: string;
  startAt?: Date;
}
