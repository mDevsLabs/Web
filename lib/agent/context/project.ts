import "server-only";

import { getModelCapabilities } from "@/lib/ai/models";
import { buildProjectFilesPromptBlock } from "@/lib/chat/project-files";
import { buildProjectPagesPromptBlock } from "@/lib/chat/project-pages-context";
import {
  getChatsByUserId,
  getProjectFilesForInjection,
  getProjectMemories,
  getProjectPagesForInjection,
} from "@/lib/db/queries";
import { getProjectAccess } from "@/lib/projects/access";

// Contexte projet : Agent reçoit des informations ciblées et bornées —
// instructions, pages du projet (sous budget), mémoire liée au projet,
// fichiers et titres des dernières conversations du projet.
const MAX_MEMORIES = 12;
const MAX_RECENT_CHATS = 5;

export type AgentProjectContext = {
  instructions: string | null;
  memories: string[];
  recentChatTitles: string[];
  resourcesBlock: string | null;
};

export async function loadAgentProjectContext(params: {
  modelId?: string;
  projectId: string | null;
  userEmail: string;
  userId: string;
}): Promise<AgentProjectContext> {
  if (!params.projectId) {
    return {
      instructions: null,
      memories: [],
      recentChatTitles: [],
      resourcesBlock: null,
    };
  }

  const [access, memories, chatsResult] = await Promise.all([
    getProjectAccess({
      projectId: params.projectId,
      userEmail: params.userEmail,
      userId: params.userId,
    }).catch(() => null),
    getProjectMemories({
      includeDisabled: false,
      limit: MAX_MEMORIES,
      projectId: params.projectId,
      userId: params.userId,
    }).catch(() => []),
    getChatsByUserId({
      endingBefore: null,
      id: params.userId,
      includeArchived: false,
      limit: MAX_RECENT_CHATS,
      projectId: params.projectId,
      startingAfter: null,
      userEmail: params.userEmail,
    }).catch(() => ({ chats: [] })),
  ]);

  const project = access?.project ?? null;
  const instructions = project
    ? [
        project.name ? `Projet « ${project.name} ».` : null,
        project.customInstructions,
      ]
        .filter(Boolean)
        .join("\n")
    : null;

  const memoryLines = (memories ?? [])
    .filter((memory) => memory.isEnabled !== false)
    .map((memory) => `- ${memory.content}`)
    .slice(0, MAX_MEMORIES);

  const recentChatTitles = (chatsResult?.chats ?? [])
    .map((chat) => chat.title)
    .filter((title): title is string => Boolean(title));

  // Fichiers et Pages du projet partagé ou personnel, chargés en parallèle
  // sous budget dès que l'accès au projet est confirmé.
  let filesBlock: string | null = null;
  let pagesBlock: string | null = null;
  if (access) {
    try {
      const [files, pages] = await Promise.all([
        getProjectFilesForInjection({ projectId: params.projectId }),
        getProjectPagesForInjection({ projectId: params.projectId }).catch(
          () => []
        ),
      ]);
      filesBlock = buildProjectFilesPromptBlock({
        caps: getModelCapabilities(params.modelId ?? ""),
        files,
      });
      pagesBlock = buildProjectPagesPromptBlock({ pages });
    } catch {
      // Non bloquant : l'Agent poursuit avec les autres blocs disponibles.
    }
  }

  const resourcesBlock =
    recentChatTitles.length > 0
      ? [
          "Ressources récentes du projet (titres de conversations) :",
          ...recentChatTitles.map((title) => `- ${title}`),
          "Demande à l'utilisateur le contenu précis d'une ressource si tu en as besoin : ne l'invente pas.",
        ].join("\n")
      : null;

  const combinedResources = [pagesBlock, filesBlock, resourcesBlock]
    .filter(Boolean)
    .join("\n\n");

  return {
    instructions: instructions || null,
    memories: memoryLines,
    recentChatTitles,
    resourcesBlock: combinedResources || null,
  };
}
