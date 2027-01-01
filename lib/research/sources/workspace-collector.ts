import "server-only";

import { and, desc, eq, ilike, or } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { document, project, projectFile, projectMember } from "@/lib/db/schema";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import type { CandidateSource, DeepResearchSourceSelection } from "../types";

/**
 * Collecteur des sources personnelles de l'espace mAI (DR-4) :
 * fichiers de projet (`ProjectFile`), projets (`Project`), Bibliothèque /
 * Documents (`Document`), strictement isolés sur `userId` canonique.
 * Toutes les sources sont marquées `isPersonal: true`.
 */
export async function collectWorkspaceSources(params: {
  query: string;
  selection: DeepResearchSourceSelection;
  userId: string;
}): Promise<CandidateSource[]> {
  if (
    !(
      params.selection.files ||
      params.selection.projects ||
      params.selection.library
    )
  ) {
    return [];
  }
  const tokens = params.query
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
    .slice(0, 4);
  const pattern = tokens[0] ? `%${tokens[0]}%` : "%";
  const db = await dbReady();
  const sources: CandidateSource[] = [];

  if (params.selection.library) {
    const docs = await db
      .select({
        content: document.content,
        createdAt: document.createdAt,
        id: document.id,
        title: document.title,
      })
      .from(document)
      .where(
        and(
          eq(document.userId, params.userId),
          tokens.length > 0
            ? or(
                ilike(document.title, pattern),
                ilike(document.content, pattern)
              )
            : eq(document.userId, params.userId)
        )
      )
      .orderBy(desc(document.createdAt))
      .limit(5)
      .catch(() => []);

    for (const d of docs) {
      sources.push({
        contentExcerpt: d.content
          ? wrapUntrustedContent(d.content.slice(0, 3500), 3700)
          : null,
        fetchedOk: Boolean(d.content?.trim()),
        isPersonal: true,
        originKind: "library",
        publishedAt: d.createdAt.toISOString(),
        snippet: (d.content ?? "").slice(0, 300),
        title: d.title,
        url: "/library",
      });
    }
  }

  if (params.selection.projects || params.selection.files) {
    const memberProjectRows = await db
      .select({ projectId: projectMember.projectId })
      .from(projectMember)
      .where(eq(projectMember.userId, params.userId))
      .limit(20)
      .catch(() => []);
    const ownedProjects = await db
      .select({
        createdAt: project.createdAt,
        description: project.description,
        id: project.id,
        name: project.name,
      })
      .from(project)
      .where(eq(project.userId, params.userId))
      .orderBy(desc(project.updatedAt))
      .limit(10)
      .catch(() => []);

    const projectIds = [
      ...new Set([
        ...ownedProjects.map((p) => p.id),
        ...memberProjectRows.map((m) => m.projectId),
      ]),
    ];

    if (params.selection.projects) {
      for (const p of ownedProjects.slice(0, 4)) {
        sources.push({
          contentExcerpt: p.description
            ? wrapUntrustedContent(p.description, 2000)
            : null,
          fetchedOk: true,
          isPersonal: true,
          originKind: "project",
          publishedAt: p.createdAt.toISOString(),
          snippet: (p.description ?? "").slice(0, 260),
          title: `Projet : ${p.name}`,
          url: "/projects",
        });
      }
    }

    if (params.selection.files && projectIds.length > 0) {
      for (const pid of projectIds.slice(0, 5)) {
        const files = await db
          .select({
            contentType: projectFile.contentType,
            createdAt: projectFile.createdAt,
            fileName: projectFile.fileName,
            projectId: projectFile.projectId,
          })
          .from(projectFile)
          .where(
            and(
              eq(projectFile.projectId, pid),
              tokens.length > 0
                ? ilike(projectFile.fileName, pattern)
                : eq(projectFile.projectId, pid)
            )
          )
          .orderBy(desc(projectFile.createdAt))
          .limit(3)
          .catch(() => []);
        for (const f of files) {
          sources.push({
            contentExcerpt: null,
            fetchedOk: true,
            isPersonal: true,
            originKind: "file",
            publishedAt: f.createdAt.toISOString(),
            snippet: `Fichier de projet (${f.contentType})`,
            title: f.fileName,
            url: "/projects",
          });
        }
      }
    }
  }

  return sources;
}
