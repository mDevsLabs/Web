export type IndexableConnectorItem = {
  excerpt: string;
  externalId: string;
  itemType: string;
  metadata?: Record<string, unknown>;
  provider: string;
  service: string;
  sourceUpdatedAt?: Date | null;
  title: string;
  url?: string | null;
};

export type ConnectorSyncBatch = {
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
};

export type ConnectorIndexAdapter = {
  fetchDelta: (params: {
    accessToken: string;
    authKind?: string;
    cursor: Record<string, unknown>;
    maxItems: number;
    service: string;
    userId: string;
  }) => Promise<ConnectorSyncBatch>;
  fetchInitial: (params: {
    accessToken: string;
    authKind?: string;
    maxItems: number;
    service: string;
    userId: string;
  }) => Promise<ConnectorSyncBatch>;
  provider: string;
  services: readonly string[];
};

export type ConnectorIndexHit = {
  excerpt: string;
  externalId: string;
  id: string;
  indexedAt: string;
  itemType: string;
  metadata: Record<string, unknown>;
  provider: string;
  rank: number;
  service: string;
  sourceUpdatedAt: string | null;
  title: string;
  url: string | null;
};
