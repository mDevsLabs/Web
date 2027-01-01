import "server-only";

import { tool } from "ai";
import { z } from "zod";
import { hashContent } from "@/lib/artifacts/hash";
import {
  anchorOpsToSelection,
  applyDocumentPatch,
  documentPatchSchema,
  type SelectionContext,
} from "@/lib/artifacts/patch";
import {
  createPageProposal,
  getPageById,
  listPageRevisions,
  listPages,
  PageContentTooLong,
  PageRevisionConflict,
  updatePageContent,
} from "@/lib/db/queries/pages";
import { PAGE_TITLE_MAX } from "@/lib/pages/limits";
import { pageMarkdownOutline } from "@/lib/pages/outline";
import type { PageUpdatedEvent } from "@/lib/pages/types";

type PageWriter = {
  write: (part: any) => void;
};

function notify(writer: PageWriter, part: unknown) {
  try {
    writer.write(part);
  } catch {
    // Le flux est déjà fermé : l'écriture en base reste valable.
  }
}

function patchError(result: { errors: Array<{ message: string }> }): string {
  return result.errors.map((error) => error.message).join(" ");
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function computeOutlineWithLines(markdown: string) {
  const lines = (markdown ?? "").split(/\r?\n/);
  const headings: Array<{
    level: 1 | 2 | 3;
    startLine: number;
    endLine: number;
    text: string;
  }> = [];
  let fence: string | null = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx] ?? "";
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]?.[0] ?? "";
      if (!fence) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,3})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (!match) continue;
    const level = match[1]?.length;
    if (level !== 1 && level !== 2 && level !== 3) continue;
    const text = (match[2] ?? "").replace(/[`*_~]/g, "").trim();
    if (!text) continue;
    headings.push({
      endLine: lines.length,
      level,
      startLine: idx + 1,
      text,
    });
  }

  for (let i = 0; i < headings.length; i += 1) {
    for (let j = i + 1; j < headings.length; j += 1) {
      if (headings[j].level <= headings[i].level) {
        headings[i].endLine = Math.max(
          headings[i].startLine,
          headings[j].startLine - 1
        );
        break;
      }
    }
  }

  return headings;
}

function findMatchingLines(
  content: string,
  needle: string,
  caseSensitive: boolean,
  maxMatches = 25
): Array<{ line: number; preview: string }> {
  const query = caseSensitive ? needle : needle.toLowerCase();
  if (!query) return [];
  const lines = content.split(/\r?\n/);
  const matches: Array<{ line: number; preview: string }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const hay = caseSensitive ? line : line.toLowerCase();
    if (hay.includes(query)) {
      matches.push({
        line: i + 1,
        preview: line.trim().slice(0, 220),
      });
      if (matches.length >= maxMatches) break;
    }
  }
  return matches;
}

function analyzeMarkdown(markdown: string) {
  const content = markdown ?? "";
  const lines = content.split(/\r?\n/);
  const words = countWords(content);
  const chars = content.length;
  const readingMinutes = Math.max(1, Math.ceil(words / 220));
  const outline = pageMarkdownOutline(content);

  let fence: string | null = null;
  let codeBlocks = 0;
  let listItems = 0;
  let taskItems = 0;
  let tableRows = 0;
  let links = 0;
  let emptyLinks = 0;
  const warnings: string[] = [];

  for (const line of lines) {
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]?.[0] ?? "";
      if (!fence) {
        fence = marker;
        codeBlocks += 1;
      } else if (fence === marker) {
        fence = null;
      }
      continue;
    }
    if (fence) continue;

    if (/^[ \t]*[-*][ \t]+\[[ xX]\]/.test(line)) {
      taskItems += 1;
    } else if (/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/.test(line)) {
      listItems += 1;
    }
    if (/^[ \t]*\|.+\|[ \t]*$/.test(line)) {
      tableRows += 1;
    }
    const linkMatches = line.match(/\[[^\]]*\]\(([^)]*)\)/g) ?? [];
    for (const m of linkMatches) {
      links += 1;
      if (/\(\s*\)/.test(m)) emptyLinks += 1;
    }
  }

  for (let i = 1; i < outline.length; i += 1) {
    if (outline[i].level - outline[i - 1].level > 1) {
      warnings.push(
        `Saut de niveau de titre détecté : H${outline[i - 1].level} (« ${outline[i - 1].text} ») -> H${outline[i].level} (« ${outline[i].text} »).`
      );
    }
  }
  if (emptyLinks > 0) {
    warnings.push(`${emptyLinks} lien(s) Markdown sans URL détecté(s).`);
  }

  return {
    chars,
    codeBlocks,
    headingCount: outline.length,
    lineCount: lines.length,
    links,
    listItems,
    readingMinutes,
    tableRows,
    taskItems,
    warnings: warnings.slice(0, 12),
    wordCount: words,
  };
}

export function createPageTools(params: {
  pageId: string;
  /** Sélection courante : ancre les ops qui la ciblent (issue #52). */
  selection: SelectionContext | null;
  userId: string;
  writer: PageWriter;
}) {
  const load = () => getPageById(params.pageId);

  return {
    analyser_page: tool({
      description:
        "Analyse la page courante (lecture seule) : mots, caractères, temps de lecture, nombre de sections, listes, tâches, tableaux, liens, blocs de code et avertissements de structure.",
      execute: async () => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        return {
          title: current.title,
          ...analyzeMarkdown(current.content),
        };
      },
      inputSchema: z.object({}),
    }),
    inserer_section: tool({
      description:
        "Insère proprement une nouvelle section Markdown (titre + contenu) à la fin, au début, ou juste avant/après un titre existant. Nécessite baseHash issu de lire_page. Crée une proposition si mode='propose', sinon applique directement.",
      execute: async (input) => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        if (hashContent(current.content) !== input.baseHash) {
          return {
            baseHash: hashContent(current.content),
            error: "La page a changé. Appelle lire_page avant d'insérer.",
          };
        }

        const lines = current.content.split(/\r?\n/);
        const headingPrefix = "#".repeat(input.level);
        const sectionText = `${headingPrefix} ${input.heading.trim()}\n\n${input.body.trim()}\n`;

        let insertAtLine = lines.length;
        let position: "before" | "after" = "after";

        if (input.position === "start") {
          insertAtLine = 0;
          position = "before";
        } else if (input.position === "end" || !input.targetHeading?.trim()) {
          insertAtLine = Math.max(0, lines.length - 1);
          position = "after";
        } else {
          const outline = computeOutlineWithLines(current.content);
          const needle = input.targetHeading.trim().toLowerCase();
          const target = outline.find((h) =>
            h.text.toLowerCase().includes(needle)
          );
          if (!target) {
            return {
              availableHeadings: outline.map((h) => h.text),
              error: `Titre cible introuvable : « ${input.targetHeading} ».`,
            };
          }
          if (input.position === "before_heading") {
            insertAtLine = Math.max(0, target.startLine - 1);
            position = "before";
          } else {
            insertAtLine = Math.max(0, target.endLine - 1);
            position = "after";
          }
        }

        const ops = [
          {
            content: `\n${sectionText}`,
            line: insertAtLine,
            position,
            type: "insert" as const,
          },
        ];

        const applied = applyDocumentPatch(current.content, {
          baseHash: input.baseHash,
          ops,
        });
        if (!applied.ok) {
          return {
            baseHash: hashContent(current.content),
            error: patchError(applied),
          };
        }

        if (input.mode === "propose") {
          const proposal = await createPageProposal({
            baseHash: input.baseHash,
            description: `Insérer la section « ${input.heading.trim()} »`,
            ops,
            pageId: current.id,
            userId: current.userId,
          });
          if (!proposal) {
            return { error: "La proposition n'a pas pu être enregistrée." };
          }
          notify(params.writer, {
            data: {
              baseHash: proposal.baseHash,
              createdAt: proposal.createdAt.toISOString(),
              description: proposal.description,
              id: proposal.id,
            },
            transient: true,
            type: "data-page-proposal",
          });
          return {
            heading: input.heading.trim(),
            proposalId: proposal.id,
            proposed: true,
          };
        }

        try {
          const updated = await updatePageContent({
            content: applied.content,
            createdBy: params.userId,
            expectedRevision: current.revision,
            pageId: current.id,
            snapshot: "assistant",
            userId: current.userId,
          });
          if (!updated) return { error: "Page introuvable." };
          notify(params.writer, {
            data: {
              content: updated.content,
              revision: updated.revision,
              title: updated.title,
            } satisfies PageUpdatedEvent,
            transient: true,
            type: "data-page-updated",
          });
          return {
            applied: true,
            baseHash: hashContent(updated.content),
            heading: input.heading.trim(),
            revision: updated.revision,
          };
        } catch (error) {
          if (error instanceof PageRevisionConflict) {
            return { error: "La page a changé. Relis-la et recommence." };
          }
          if (error instanceof PageContentTooLong) {
            return { error: error.message };
          }
          throw error;
        }
      },
      inputSchema: z.object({
        baseHash: z.string().min(1).max(64),
        body: z.string().min(1).max(50_000),
        heading: z.string().min(1).max(200),
        level: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
        mode: z.enum(["edit", "propose"]).default("propose"),
        position: z
          .enum(["start", "end", "before_heading", "after_heading"])
          .default("end"),
        targetHeading: z.string().max(200).optional(),
      }),
    }),
    lire_page: tool({
      description:
        "Lit la page courante : titre, contenu Markdown (complet ou tranche startLine/endLine), révision, empreinte baseHash, nombre de mots/lignes et sommaire compact. À appeler avant toute modification.",
      execute: async (input) => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        const allLines = current.content.split(/\r?\n/);
        const totalLines = allLines.length;
        const wordCount = countWords(current.content);
        const start = input.startLine
          ? Math.max(1, Math.min(totalLines, input.startLine))
          : 1;
        const end = input.endLine
          ? Math.max(start, Math.min(totalLines, input.endLine))
          : totalLines;
        const sliced =
          input.startLine || input.endLine
            ? allLines.slice(start - 1, end).join("\n")
            : current.content;
        return {
          baseHash: hashContent(current.content),
          content: sliced,
          isEmpty: current.content.trim().length === 0,
          lineCount: totalLines,
          outline: computeOutlineWithLines(current.content).slice(0, 40),
          range: input.startLine || input.endLine ? { end, start } : undefined,
          readingMinutes: Math.max(1, Math.ceil(wordCount / 220)),
          revision: current.revision,
          title: current.title,
          wordCount,
        };
      },
      inputSchema: z.object({
        endLine: z.number().int().min(1).optional(),
        startLine: z.number().int().min(1).optional(),
      }),
    }),
    lire_sommaire: tool({
      description:
        "Retourne le sommaire hiérarchique (titres H1–H3) avec les numéros de lignes de début et fin de chaque section.",
      execute: async () => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        return {
          baseHash: hashContent(current.content),
          lineCount: current.content.split(/\r?\n/).length,
          sections: computeOutlineWithLines(current.content),
          title: current.title,
        };
      },
      inputSchema: z.object({}),
    }),
    lister_pages_projet: tool({
      description:
        "Liste les titres des autres pages accessibles dans le même projet (ou de votre espace si la page n'a pas de projet), en lecture seule.",
      execute: async () => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        const pages = await listPages({
          ownerIds: [params.userId],
          projectId: current.projectId ?? undefined,
          scope: current.projectId ? "project" : "unassigned",
        });
        return {
          currentPageId: current.id,
          pages: pages
            .filter((p) => p.id !== current.id)
            .slice(0, 30)
            .map((p) => ({
              id: p.id,
              title: p.title,
              updatedAt: p.updatedAt.toISOString(),
              wordCount: p.wordCount,
            })),
        };
      },
      inputSchema: z.object({}),
    }),
    lister_revisions: tool({
      description:
        "Liste en lecture seule l'historique récent des révisions de la page courante (date, origine, titre).",
      execute: async () => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        const revisions = await listPageRevisions(current.id);
        return {
          currentRevision: current.revision,
          revisions: revisions.slice(0, 20).map((rev) => ({
            createdAt: rev.createdAt.toISOString(),
            id: rev.id,
            source: rev.source,
            title: rev.title,
          })),
        };
      },
      inputSchema: z.object({}),
    }),
    modifier_page: tool({
      description:
        "Applique tout de suite un patch ciblé sur la page. baseHash doit venir de lire_page. Pour un texte présent plusieurs fois, utilise anchor (offsets de la sélection) ou occurrence. En cas d'échec, relis la page.",
      execute: async (input) => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        const ops = anchorOpsToSelection(
          current.content,
          input.ops,
          params.selection
        );
        const applied = applyDocumentPatch(current.content, {
          baseHash: input.baseHash,
          ops,
        });
        if (!applied.ok) {
          const hintNeedle = ops.find((op) => op.type === "replace_text")?.find;
          return {
            baseHash: hashContent(current.content),
            error: patchError(applied),
            ...(hintNeedle
              ? {
                  matchingLines: findMatchingLines(
                    current.content,
                    hintNeedle,
                    false,
                    10
                  ),
                }
              : {}),
          };
        }
        const beforeWords = countWords(current.content);
        const beforeLines = current.content.split(/\r?\n/).length;
        try {
          const updated = await updatePageContent({
            content: applied.content,
            createdBy: params.userId,
            expectedRevision: current.revision,
            pageId: current.id,
            snapshot: "assistant",
            userId: current.userId,
          });
          if (!updated) {
            return { error: "Page introuvable." };
          }
          const event: PageUpdatedEvent = {
            content: updated.content,
            revision: updated.revision,
            title: updated.title,
          };
          notify(params.writer, {
            data: event,
            transient: true,
            type: "data-page-updated",
          });
          const afterWords = countWords(updated.content);
          const afterLines = updated.content.split(/\r?\n/).length;
          return {
            applied: true,
            appliedOps: applied.appliedOps,
            baseHash: hashContent(updated.content),
            linesDelta: afterLines - beforeLines,
            revision: updated.revision,
            totalLines: afterLines,
            wordDelta: afterWords - beforeWords,
          };
        } catch (error) {
          if (error instanceof PageRevisionConflict) {
            return {
              error:
                "La page a changé. Appelle lire_page et recommence le patch.",
            };
          }
          if (error instanceof PageContentTooLong) {
            return { error: error.message };
          }
          throw error;
        }
      },
      inputSchema: documentPatchSchema,
    }),
    proposer_modification: tool({
      description:
        "Enregistre une proposition de patch sans modifier la page. L'utilisateur doit l'accepter. baseHash doit venir de lire_page. Pour un texte présent plusieurs fois, utilise anchor (offsets de la sélection) ou occurrence.",
      execute: async (input) => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        const ops = anchorOpsToSelection(
          current.content,
          input.ops,
          params.selection
        );
        const preview = applyDocumentPatch(current.content, {
          baseHash: input.baseHash,
          ops,
        });
        if (!preview.ok) {
          const hintNeedle = ops.find((op) => op.type === "replace_text")?.find;
          return {
            baseHash: hashContent(current.content),
            error: patchError(preview),
            ...(hintNeedle
              ? {
                  matchingLines: findMatchingLines(
                    current.content,
                    hintNeedle,
                    false,
                    10
                  ),
                }
              : {}),
          };
        }
        if (preview.content.length > current.content.length + 200_000) {
          return { error: "La proposition est trop longue." };
        }
        const proposal = await createPageProposal({
          baseHash: input.baseHash,
          description: input.description ?? null,
          ops,
          pageId: current.id,
          userId: current.userId,
        });
        if (!proposal) {
          return { error: "La proposition n'a pas pu être enregistrée." };
        }
        notify(params.writer, {
          data: {
            baseHash: proposal.baseHash,
            createdAt: proposal.createdAt.toISOString(),
            description: proposal.description,
            id: proposal.id,
          },
          transient: true,
          type: "data-page-proposal",
        });
        const wordDelta =
          countWords(preview.content) - countWords(current.content);
        const linesDelta =
          preview.content.split(/\r?\n/).length -
          current.content.split(/\r?\n/).length;
        return {
          appliedOps: preview.appliedOps,
          description: proposal.description,
          linesDelta,
          proposalId: proposal.id,
          proposed: true,
          wordDelta,
        };
      },
      inputSchema: documentPatchSchema.extend({
        description: z.string().max(500).optional(),
      }),
    }),
    rechercher_dans_page: tool({
      description:
        "Recherche un texte dans la page courante (lecture seule) et renvoie les numéros de lignes exacts et extraits correspondants. Utile avant un remplacement ciblé.",
      execute: async (input) => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        const matches = findMatchingLines(
          current.content,
          input.query,
          Boolean(input.caseSensitive),
          25
        );
        return {
          baseHash: hashContent(current.content),
          matchCount: matches.length,
          matches,
          query: input.query,
        };
      },
      inputSchema: z.object({
        caseSensitive: z.boolean().optional(),
        query: z.string().min(1).max(300),
      }),
    }),
    renommer_page: tool({
      description: "Renomme la page sans changer le corps Markdown.",
      execute: async ({ title }) => {
        const current = await load();
        if (!current || current.userId !== params.userId) {
          return { error: "Page introuvable." };
        }
        const nextTitle = title.trim().slice(0, PAGE_TITLE_MAX);
        if (!nextTitle) {
          return { error: "Le titre ne peut pas être vide." };
        }
        try {
          const updated = await updatePageContent({
            createdBy: params.userId,
            expectedRevision: current.revision,
            pageId: current.id,
            snapshot: "assistant",
            title: nextTitle,
            userId: current.userId,
          });
          if (!updated) {
            return { error: "Page introuvable." };
          }
          notify(params.writer, {
            data: {
              content: updated.content,
              revision: updated.revision,
              title: updated.title,
            } satisfies PageUpdatedEvent,
            transient: true,
            type: "data-page-updated",
          });
          return { renamed: true, title: updated.title };
        } catch (error) {
          if (error instanceof PageRevisionConflict) {
            return { error: "La page a changé. Relis-la avant de renommer." };
          }
          throw error;
        }
      },
      inputSchema: z.object({
        title: z.string().min(1).max(PAGE_TITLE_MAX),
      }),
    }),
  };
}
