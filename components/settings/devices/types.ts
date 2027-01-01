/**
 * DTOs partagés entre `DevicesTab` et ses panneaux de diagnostics et de
 * navigation de dossiers distants.
 */
export type DeviceRootDTO = {
  id: string;
  canonicalPath: string;
  label: string | null;
  status: "pending_device_approval" | "approved" | "revoked";
  requestedFrom: "cli" | "web";
  approvedAt: string | null;
};

export type CliDeviceDTO = {
  id: string;
  name: string;
  fingerprintShort: string;
  platform: string;
  arch: string;
  cliVersion: string;
  protocolCompatible: boolean;
  updateRecommended: boolean;
  availabilityMode: "background_service" | "cli_open_only";
  hasTunnel?: boolean;
  serviceInstalled: boolean;
  status: "online" | "offline" | "cli_open_only";
  autoApproveMode: "off" | "auto" | "yolo";
  lastSeenAt: string;
  roots: DeviceRootDTO[];
};

export type DevicesResponse = {
  devices: CliDeviceDTO[];
  limit: number;
  remoteControlEnabled: boolean;
};

export type DirectoryCandidate = {
  name: string;
  path: string;
};

export type DirectoryBrowseState = {
  base: string;
  directories: DirectoryCandidate[];
  error: string | null;
  home: string | null;
  loading: boolean;
  mode: "live" | "suggestions";
  open: boolean;
  parent: string | null;
  query: string;
  truncated: boolean;
};

export type DeviceDiagnosticsState = {
  loading: boolean;
  open: boolean;
  error: string | null;
  health?: {
    ok: boolean;
    latencyMs: number | null;
    activeRunCount?: number;
    activeSessionCount?: number;
    uptimeSeconds?: number | null;
    error?: string;
  };
  linkedChats?: Array<{
    id: string;
    title: string;
    mode: string;
    directory: string | null;
    lastMessageAt: string;
  }>;
  recentAudits?: Array<{
    id: string;
    action: string;
    result: string;
    surface: string;
    createdAt: string;
  }>;
};
