/**
 * Types partagés entre la façade `remote-file-explorer.tsx` et ses sous-vues.
 */
export type ExplorerEntry = {
  envProtected?: boolean;
  name: string;
  size?: number;
  type: "file" | "directory";
};

export type ListResponse = {
  directory: string;
  entries: ExplorerEntry[];
  readOnly: true;
  truncated: boolean;
};

export type FileResponse = {
  content: string | null;
  envProtected?: boolean;
  message?: string;
  readOnly: true;
  truncated?: boolean;
  variableNames?: string[];
};

export type EntrySortMode = "name" | "size";
