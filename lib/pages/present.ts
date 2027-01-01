import type { PageMessage, PageProposal } from "@/lib/db/schema";
import { isPageAuthor } from "@/lib/pages/identity";
import {
  canDeletePage,
  canEditPage,
  canManagePageShare,
  type PageRole,
} from "@/lib/pages/permissions";
import { countWords, pageExcerpt } from "@/lib/pages/text";
import type {
  PageDetail,
  PageMessageView,
  PageProposalView,
  PageRevisionView,
  PageShareView,
  PageSummary,
} from "@/lib/pages/types";

function iso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

export function presentSummary(
  row: {
    contentPreview?: string | null;
    id: string;
    projectId: string | null;
    projectName?: string | null;
    revision: number;
    title: string;
    updatedAt: Date | string;
    userId: string;
    wordCount?: number;
  },
  viewer: { email?: string | null; userId: string },
  extras?: {
    canDetach?: boolean;
    pageRole?: PageRole;
    projectName?: string | null;
  }
): PageSummary {
  const effectiveRole: PageRole =
    extras?.pageRole ??
    (isPageAuthor(row.userId, viewer.userId, viewer.email)
      ? "author"
      : "viewer");
  return {
    canDelete: canDeletePage(effectiveRole),
    canDetach: extras?.canDetach ?? false,
    canEdit: canEditPage(effectiveRole),
    canShare: canManagePageShare(effectiveRole),
    excerpt: pageExcerpt(row.contentPreview ?? ""),
    id: row.id,
    pageRole: effectiveRole,
    projectId: row.projectId,
    projectName: extras?.projectName ?? row.projectName ?? null,
    revision: row.revision,
    title: row.title,
    updatedAt: iso(row.updatedAt),
    wordCount: row.wordCount ?? countWords(row.contentPreview ?? ""),
  };
}

export function presentPageShare(row: {
  createdAt: Date | string;
  enabled: boolean;
  revokedAt: Date | string | null;
  token: string;
}): PageShareView {
  return {
    createdAt: iso(row.createdAt),
    enabled: row.enabled,
    path: `/p/${row.token}`,
    revokedAt: row.revokedAt ? iso(row.revokedAt) : null,
    token: row.token,
  };
}

export function presentMessages(rows: PageMessage[]): PageMessageView[] {
  return rows.flatMap((row) => {
    if (
      row.role !== "user" &&
      row.role !== "assistant" &&
      row.role !== "system"
    ) {
      return [];
    }
    return [
      {
        id: row.id,
        parts: Array.isArray(row.parts) ? row.parts : [],
        role: row.role,
      },
    ];
  });
}

export function presentProposals(rows: PageProposal[]): PageProposalView[] {
  return rows.map((row) => ({
    baseHash: row.baseHash,
    createdAt: iso(row.createdAt),
    description: row.description,
    id: row.id,
  }));
}

export function presentRevisions(
  rows: Array<{
    createdAt: Date | string;
    id: string;
    source: string;
    title: string;
  }>
): PageRevisionView[] {
  return rows.flatMap((row) => {
    if (
      row.source !== "manual" &&
      row.source !== "assistant" &&
      row.source !== "restore"
    ) {
      return [];
    }
    return [
      {
        createdAt: iso(row.createdAt),
        id: row.id,
        source: row.source,
        title: row.title,
      },
    ];
  });
}

export function presentDetail(params: {
  canDetach: boolean;
  content: string;
  createdAt: Date | string;
  customPrompt: string | null;
  id: string;
  messages: PageMessage[];
  modelId: string | null;
  pending: PageProposal[];
  projectId: string | null;
  projectName: string | null;
  revision: number;
  role: PageRole;
  title: string;
  updatedAt: Date | string;
  userId: string;
  viewer: { email?: string | null; userId: string };
  wordCount?: number;
}): PageDetail {
  const canEdit = canEditPage(params.role);
  const summary = presentSummary(
    {
      contentPreview: params.content,
      id: params.id,
      projectId: params.projectId,
      projectName: params.projectName,
      revision: params.revision,
      title: params.title,
      updatedAt: params.updatedAt,
      userId: params.userId,
      wordCount: params.wordCount,
    },
    params.viewer,
    {
      canDetach: params.canDetach,
      pageRole: params.role,
      projectName: params.projectName,
    }
  );
  return {
    ...summary,
    content: params.content,
    createdAt: iso(params.createdAt),
    customPrompt: canEdit ? params.customPrompt : null,
    messages: canEdit ? presentMessages(params.messages) : [],
    modelId: canEdit ? params.modelId : null,
    pendingProposals: canEdit ? presentProposals(params.pending) : [],
    wordCount: params.wordCount ?? countWords(params.content),
  };
}
