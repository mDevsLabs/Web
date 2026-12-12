import type { Hono } from "npm:hono@4";
import { z } from "npm:zod@4";
import { getDb } from "./config.ts";

export const STATIC_PROJECTS_LIST = [
  {
    category: "Web Application",
    created_at: "2026-08-01T00:00:00.000Z",
    description:
      "Application d'IA en ligne web directement et simplement pour discuter avec l'IA mAI.",
    features: ["Chat Web", "Interface fluide", "Streaming en direct"],
    id: "proj_web",
    is_public: true,
    label: "Alpha",
    name: "Web",
    project_id: "web",
    repository: "https://github.com/mDevsLabs/Web",
    status: "alpha",
    version: "0.1.0",
  },
  {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description:
      "Ensemble d'extensions pour diverses applications pour discuter avec mAI directement (navigateur, VS Code...).",
    features: ["Extension navigateur", "Extension VS Code", "Accès contextuel"],
    id: "proj_pulse",
    is_public: true,
    label: "Bêta",
    name: "Pulse",
    project_id: "pulse",
    repository: "https://github.com/mDevsLabs/Pulse",
    status: "beta",
    version: "0.2.0",
  },
  {
    category: "Developer Tools",
    created_at: "2026-08-10T00:00:00.000Z",
    description:
      "Discussions et séances de codage dans le terminal CLI via mAI.",
    features: [
      "Terminal interactif",
      "Génération de code",
      "Workflows développeur",
    ],
    id: "proj_cli",
    is_public: true,
    label: "Bêta",
    name: "CLI",
    project_id: "cli",
    repository: "https://github.com/mDevsLabs/CLI",
    status: "beta",
    version: "0.5.0",
  },
  {
    category: "Developer Tools",
    created_at: "2026-08-20T00:00:00.000Z",
    description:
      "IDE IA de nouvelle génération avec agents IA autonomes, orchestration multi-modèles et support natif des outils MCP.",
    features: [
      "IDE IA Intelligent",
      "Agents Autonomes",
      "Outils MCP",
      "Multi-Modèles",
    ],
    id: "proj_coder",
    is_public: true,
    label: "Alpha",
    name: "Coder",
    project_id: "coder",
    repository: "https://github.com/mDevsLabs/Coder",
    status: "alpha",
    version: "0.1.0",
  },
  {
    category: "Cloud & Storage",
    created_at: "2026-08-15T00:00:00.000Z",
    description:
      "Stockage cloud de documents et intégration d'mAI pour des résumés.",
    features: [
      "Stockage sécurisé",
      "Résumés automatiques",
      "Indexation de documents",
    ],
    id: "proj_cloud",
    is_public: true,
    label: "Réflexion",
    name: "Cloud",
    project_id: "cloud",
    repository: "",
    status: "conception",
    version: "0.0.1",
  },
  {
    category: "Site & Web",
    created_at: "2026-08-01T00:00:00.000Z",
    description: "Site officiel et application web mAI.",
    features: ["Site", "Web App"],
    id: "proj_site",
    is_public: true,
    label: "Alpha",
    name: "Site",
    project_id: "site",
    repository: "https://github.com/mDevsLabs/Site",
    status: "alpha",
    version: "0.1.0",
  },
  {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description: "Extension Pulse pour le navigateur web.",
    features: ["Extension navigateur", "Chat mAI"],
    id: "proj_pulse_web",
    is_public: true,
    label: "Bêta",
    name: "Pulse - Web",
    project_id: "pulse-web",
    repository: "https://github.com/mDevsLabs/Pulse-Web",
    status: "beta",
    version: "0.2.0",
  },
  {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description: "Extension Pulse pour l'IDE JetBrains.",
    features: ["Extension JetBrains", "Contextuel"],
    id: "proj_pulse_jetbrains",
    is_public: true,
    label: "Bêta",
    name: "Pulse - JetBrains",
    project_id: "pulse-jetbrains",
    repository: "https://github.com/mDevsLabs/Pulse-JetBrains",
    status: "beta",
    version: "0.2.0",
  },
  {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description: "Extension Pulse pour VS Code.",
    features: ["Extension VS Code", "Chat mAI"],
    id: "proj_pulse_vscode",
    is_public: true,
    label: "Bêta",
    name: "Pulse - VS Code",
    project_id: "pulse-vscode",
    repository: "https://github.com/mDevsLabs/Pulse-VSCode",
    status: "beta",
    version: "0.2.0",
  },
  {
    category: "Desktop",
    created_at: "2026-08-15T00:00:00.000Z",
    description: "Application desktop intégrée mAI.",
    features: ["Desktop", "Notifications", "Local"],
    id: "proj_desktop",
    is_public: true,
    label: "Concept",
    name: "Desktop",
    project_id: "desktop",
    repository: "https://github.com/mDevsLabs/Desktop",
    status: "conception",
    version: "0.0.1",
  },
  {
    category: "Skills",
    created_at: "2026-08-10T00:00:00.000Z",
    description: "Compétences et agents spécialisés mAI.",
    features: ["Agents", "Workflows"],
    id: "proj_skills",
    is_public: true,
    label: "Concept",
    name: "Skills",
    project_id: "skills",
    repository: "https://github.com/mDevsLabs/Skills",
    status: "conception",
    version: "0.0.1",
  },
  {
    category: "Plugins",
    created_at: "2026-08-10T00:00:00.000Z",
    description: "Écosystème de plugins mAI.",
    features: ["Plugins", "Intégrations"],
    id: "proj_plugins",
    is_public: true,
    label: "Concept",
    name: "Plugins",
    project_id: "plugins",
    repository: "https://github.com/mDevsLabs/Plugins",
    status: "conception",
    version: "0.0.1",
  },
  {
    category: "API",
    created_at: "2026-03-01T00:00:00.000Z",
    description: "Hub API mAI et agrégation de modèles.",
    features: ["API Gateway", "Modèles LLM"],
    id: "proj_api",
    is_public: true,
    label: "Bêta",
    name: "API",
    project_id: "api",
    repository: "https://github.com/mDevsLabs/API",
    status: "beta",
    version: "0.5.0",
  },
  {
    category: "Autre",
    created_at: "2026-08-01T00:00:00.000Z",
    description: "Autres projets et expérimentations mAI.",
    features: ["Expérimentations"],
    id: "proj_autre",
    is_public: true,
    label: "Concept",
    name: "Autre",
    project_id: "autre",
    repository: "",
    status: "conception",
    version: "0.0.1",
  },
  {
    category: "Search Engine",
    created_at: "2026-02-01T00:00:00.000Z",
    description:
      "Moteur de recherche sémantique et d'indexation vectorielle ultra-rapide.",
    features: ["Indexation hybride", "Recherche locale"],
    id: "proj_msearch",
    is_public: true,
    label: "Archivé",
    name: "mSearch",
    project_id: "msearch",
    repository: "https://github.com/mDevsLabs/mSearch",
    status: "archived",
    version: "1.0.3",
  },
  {
    category: "API Gateway",
    created_at: "2026-03-01T00:00:00.000Z",
    description:
      "Hub universel d'agrégation et de routage intelligent d'API et modèles LLM.",
    features: ["Load balancing", "Multi-fournisseurs"],
    id: "proj_openprovider",
    is_public: true,
    label: "Archivé",
    name: "OpenProvider",
    project_id: "openprovider",
    repository: "https://github.com/mDevsLabs/OpenProvider",
    status: "archived",
    version: "0.5.0",
  },
  {
    category: "Games",
    created_at: "2026-03-15T00:00:00.000Z",
    description: "Jeu vidéo du style Block Blast",
    features: ["Video game", "Assembler"],
    id: "proj_snob",
    is_public: true,
    label: "Archivé",
    name: "Snob",
    project_id: "snob",
    repository: "https://github.com/mDevsLabs/Snob",
    status: "archived",
    version: "1.0.1",
  },
  {
    category: "AI Suite",
    created_at: "2026-01-15T00:00:00.000Z",
    description: "Ancienne interface web de mAI.",
    features: ["Chat Completions", "Embeddings"],
    id: "proj_mai_legacy",
    is_public: true,
    label: "Archivé",
    name: "mAI Web (Legacy)",
    project_id: "mai",
    repository: "https://github.com/mDevsLabs/mAI",
    status: "archived",
    version: "2.4.0",
  },
];

export const STATIC_PROJECTS_MAP: Record<string, any> = {
  api: {
    category: "API",
    created_at: "2026-03-01T00:00:00.000Z",
    description: "Hub API mAI et agrégation de modèles.",
    is_public: true,
    label: "Bêta",
    name: "API",
    project_id: "api",
    repository: "https://github.com/mDevsLabs/API",
    status: "beta",
  },
  autre: {
    category: "Autre",
    created_at: "2026-08-01T00:00:00.000Z",
    description: "Autres projets et expérimentations mAI.",
    is_public: true,
    label: "Concept",
    name: "Autre",
    project_id: "autre",
    repository: "",
    status: "conception",
  },
  cli: {
    category: "Developer Tools",
    created_at: "2026-08-10T00:00:00.000Z",
    description:
      "Discussions et séances de codage dans le terminal CLI via mAI.",
    is_public: true,
    label: "Bêta",
    name: "CLI",
    project_id: "cli",
    repository: "https://github.com/mDevsLabs/CLI",
    status: "beta",
  },
  cloud: {
    category: "Cloud & Storage",
    created_at: "2026-08-15T00:00:00.000Z",
    description:
      "Stockage cloud de documents et intégration d'mAI pour des résumés.",
    is_public: true,
    label: "Réflexion",
    name: "Cloud",
    project_id: "cloud",
    repository: "",
    status: "conception",
  },
  coder: {
    category: "Developer Tools",
    created_at: "2026-08-20T00:00:00.000Z",
    description:
      "IDE IA de nouvelle génération avec agents IA autonomes, orchestration multi-modèles et support natif des outils MCP.",
    is_public: true,
    label: "Alpha",
    name: "Coder",
    project_id: "coder",
    repository: "https://github.com/mDevsLabs/Coder",
    status: "alpha",
  },
  desktop: {
    category: "Desktop",
    created_at: "2026-08-15T00:00:00.000Z",
    description: "Application desktop intégrée mAI.",
    is_public: true,
    label: "Concept",
    name: "Desktop",
    project_id: "desktop",
    repository: "https://github.com/mDevsLabs/Desktop",
    status: "conception",
  },
  mai: {
    category: "AI Suite",
    created_at: "2026-01-15T00:00:00.000Z",
    description: "Ancienne interface web de mAI.",
    is_public: true,
    label: "Archivé",
    name: "mAI Web (Legacy)",
    project_id: "mai",
    repository: "https://github.com/mDevsLabs/mAI",
    status: "archived",
  },
  maicli: {
    category: "CLI Tool",
    created_at: "2026-02-10T00:00:00.000Z",
    description:
      "Interface en ligne de commande professionnelle pour l'écosystème mAI.",
    is_public: true,
    label: "Archivé",
    name: "mAI CLI (Legacy)",
    project_id: "maicli",
    repository: "https://github.com/mDevsLabs/mAI-CLI",
    status: "archived",
  },
  msearch: {
    category: "Search Engine",
    created_at: "2026-02-01T00:00:00.000Z",
    description: "Moteur de recherche sémantique et d'indexation vectorielle.",
    is_public: true,
    label: "Archivé",
    name: "mSearch",
    project_id: "msearch",
    repository: "https://github.com/mDevsLabs/mSearch",
    status: "archived",
  },
  openprovider: {
    category: "API Gateway",
    created_at: "2026-03-01T00:00:00.000Z",
    description:
      "Hub universel d'agrégation et de routage d'API et modèles LLM.",
    is_public: true,
    label: "Archivé",
    name: "OpenProvider",
    project_id: "openprovider",
    repository: "https://github.com/mDevsLabs/OpenProvider",
    status: "archived",
  },
  plugins: {
    category: "Plugins",
    created_at: "2026-08-10T00:00:00.000Z",
    description: "Écosystème de plugins mAI.",
    is_public: true,
    label: "Concept",
    name: "Plugins",
    project_id: "plugins",
    repository: "https://github.com/mDevsLabs/Plugins",
    status: "conception",
  },
  pulse: {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description:
      "Ensemble d'extensions pour diverses applications pour discuter avec mAI directement (navigateur, VS Code...).",
    is_public: true,
    label: "Bêta",
    name: "Pulse",
    project_id: "pulse",
    repository: "https://github.com/mDevsLabs/Pulse",
    status: "beta",
  },
  "pulse-jetbrains": {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description: "Extension Pulse pour l'IDE JetBrains.",
    is_public: true,
    label: "Bêta",
    name: "Pulse - JetBrains",
    project_id: "pulse-jetbrains",
    repository: "https://github.com/mDevsLabs/Pulse-JetBrains",
    status: "beta",
  },
  "pulse-vscode": {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description: "Extension Pulse pour VS Code.",
    is_public: true,
    label: "Bêta",
    name: "Pulse - VS Code",
    project_id: "pulse-vscode",
    repository: "https://github.com/mDevsLabs/Pulse-VSCode",
    status: "beta",
  },
  "pulse-web": {
    category: "Extensions",
    created_at: "2026-08-05T00:00:00.000Z",
    description: "Extension Pulse pour le navigateur web.",
    is_public: true,
    label: "Bêta",
    name: "Pulse - Web",
    project_id: "pulse-web",
    repository: "https://github.com/mDevsLabs/Pulse-Web",
    status: "beta",
  },
  site: {
    category: "Site & Web",
    created_at: "2026-08-01T00:00:00.000Z",
    description: "Site officiel et application web mAI.",
    is_public: true,
    label: "Alpha",
    name: "Site",
    project_id: "site",
    repository: "https://github.com/mDevsLabs/Site",
    status: "alpha",
  },
  skills: {
    category: "Skills",
    created_at: "2026-08-10T00:00:00.000Z",
    description: "Compétences et agents spécialisés mAI.",
    is_public: true,
    label: "Concept",
    name: "Skills",
    project_id: "skills",
    repository: "https://github.com/mDevsLabs/Skills",
    status: "conception",
  },
  snob: {
    category: "Games",
    created_at: "2026-03-15T00:00:00.000Z",
    description: "Jeu vidéo du style Block Blast.",
    is_public: true,
    label: "Archivé",
    name: "Snob",
    project_id: "snob",
    repository: "https://github.com/mDevsLabs/Snob",
    status: "archived",
  },
  web: {
    category: "Web Application",
    created_at: "2026-08-01T00:00:00.000Z",
    description:
      "Application d'IA en ligne web directement et simplement pour discuter avec l'IA mAI.",
    is_public: true,
    label: "Alpha",
    name: "Web",
    project_id: "web",
    repository: "https://github.com/mDevsLabs/Web",
    status: "alpha",
  },
};

const PROJECT_NAME_MAX_LENGTH = 120;
const PROJECT_DESCRIPTION_MAX_LENGTH = 2000;

const projectNameSchema = z
  .string()
  .trim()
  .min(1, "Le nom du projet est obligatoire.")
  .max(
    PROJECT_NAME_MAX_LENGTH,
    `Le nom du projet ne doit pas dépasser ${PROJECT_NAME_MAX_LENGTH} caractères.`
  );

const projectDescriptionSchema = z
  .string()
  .max(
    PROJECT_DESCRIPTION_MAX_LENGTH,
    `La description ne doit pas dépasser ${PROJECT_DESCRIPTION_MAX_LENGTH} caractères.`
  );

// `isPublic` doit être un booléen JSON : la valeur était recopiée telle quelle
// (`body.isPublic || false`), donc `"invalid"` partait vers une colonne bool
// et faisait échouer la requête en 500.
const createProjectSchema = z.object({
  description: projectDescriptionSchema.optional(),
  isPublic: z.boolean().optional(),
  name: projectNameSchema,
});

const updateProjectSchema = z.object({
  description: projectDescriptionSchema.optional(),
  isPublic: z.boolean().optional(),
  name: projectNameSchema.optional(),
});

function invalidProjectBody(c: any, error: z.ZodError) {
  return c.json(
    {
      error: "Corps de requête invalide.",
      issues: error.issues.map((issue) => ({
        message: issue.message,
        path: issue.path.join("."),
      })),
    },
    400
  );
}

export function registerProjectRoutes(app: Hono) {
  // GET /v1/projects
  app.get("/v1/projects", async (c) => {
    try {
      const sql = getDb();
      const userId = c.get("userId");
      const dbProjects =
        await sql`SELECT * FROM mprojects_projects WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 50`;
      return c.json({
        data: [...STATIC_PROJECTS_LIST, ...dbProjects],
        object: "list",
      });
    } catch {
      return c.json({
        data: STATIC_PROJECTS_LIST,
        degraded: true,
        object: "list",
      });
    }
  });

  // POST /v1/projects
  app.post("/v1/projects", async (c) => {
    try {
      const sql = getDb();
      const userId = c.get("userId");
      const raw = await c.req.json().catch(() => null);
      const parsed = createProjectSchema.safeParse(raw);
      if (!parsed.success) {
        return invalidProjectBody(c, parsed.error);
      }

      // L'ancien identifiant `proj-<base36>` était prévisible et collisionnable.
      // `randomUUID` fournit un identifiant opaque garanti par la plateforme,
      // et la migration 0112 le couvre d'un index UNIQUE.
      const projectId = crypto.randomUUID();

      await sql`
        INSERT INTO mprojects_projects (user_id, project_id, name, description, is_public)
        VALUES (${userId}, ${projectId}, ${parsed.data.name}, ${
          parsed.data.description ?? ""
        }, ${parsed.data.isPublic ?? false})
      `;

      return c.json({
        name: parsed.data.name,
        project_id: projectId,
        success: true,
      });
    } catch (err) {
      console.error("Project create error:", err);
      return c.json(
        { error: "Erreur serveur lors de la création du projet." },
        500
      );
    }
  });

  // GET /v1/projects/:id
  app.get("/v1/projects/:id", async (c) => {
    const projectId = c.req.param("id").toLowerCase();

    if (STATIC_PROJECTS_MAP[projectId]) {
      return c.json({ project: STATIC_PROJECTS_MAP[projectId] });
    }

    const sql = getDb();
    const userId = c.get("userId");
    const projects = await sql`
      SELECT * FROM mprojects_projects
      WHERE (user_id = ${userId} OR is_public = TRUE) AND LOWER(project_id) = ${projectId}
      LIMIT 1
    `;

    if (projects.length === 0) {
      return c.json({ error: "Project not found" }, 404);
    }

    return c.json({ project: projects[0] });
  });

  // PUT /v1/projects/:id
  app.put("/v1/projects/:id", async (c) => {
    try {
      const sql = getDb();
      const userId = c.get("userId");
      const projectId = c.req.param("id");
      const raw = await c.req.json().catch(() => null);
      const parsed = updateProjectSchema.safeParse(raw);
      if (!parsed.success) {
        return invalidProjectBody(c, parsed.error);
      }

      const existing =
        await sql`SELECT id FROM mprojects_projects WHERE user_id = ${userId} AND project_id = ${projectId} LIMIT 1`;
      if (existing.length === 0) {
        return c.json({ error: "Projet non trouvé ou non autorisé." }, 404);
      }

      const name = parsed.data.name ?? null;
      const description = parsed.data.description ?? null;
      const isPublic = parsed.data.isPublic;

      await sql`
        UPDATE mprojects_projects
        SET name = COALESCE(${name}, name),
            description = COALESCE(${description}, description),
            is_public = COALESCE(${isPublic}, is_public),
            updated_at = NOW()
        WHERE user_id = ${userId} AND project_id = ${projectId}
      `;

      return c.json({
        message: "Projet mis à jour.",
        project_id: projectId,
        success: true,
      });
    } catch (err) {
      console.error("Project update error:", err);
      return c.json(
        { error: "Erreur serveur lors de la mise à jour du projet." },
        500
      );
    }
  });

  // DELETE /v1/projects/:id
  app.delete("/v1/projects/:id", async (c) => {
    try {
      const sql = getDb();
      const userId = c.get("userId");
      const projectId = c.req.param("id");

      const result = await sql`
        DELETE FROM mprojects_projects
        WHERE user_id = ${userId} AND project_id = ${projectId}
        RETURNING id
      `;

      if (result.length === 0) {
        return c.json({ error: "Projet non trouvé ou déjà supprimé." }, 404);
      }

      return c.json({
        message: "Projet supprimé avec succès.",
        success: true,
      });
    } catch (err) {
      console.error("Project delete error:", err);
      return c.json(
        { error: "Erreur serveur lors de la suppression du projet." },
        500
      );
    }
  });

  // GET /v1/projects/:id/stats
  app.get("/v1/projects/:id/stats", async (c) => {
    try {
      const sql = getDb();
      const userId = c.get("userId");
      const projectId = c.req.param("id");

      // Plus aucun compteur inventé : seules les colonnes réellement écrites
      // par l'API sont agrégées. Un `requests_count` ou un uptime fabriqués
      // induisaient l'utilisateur en erreur.
      const projects = await sql`
        SELECT project_id, name, description, is_public, created_at, updated_at,
               GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - created_at)) / 86400))::int AS age_days
        FROM mprojects_projects
        WHERE user_id = ${userId} AND project_id = ${projectId}
        LIMIT 1
      `;
      if (projects.length === 0) {
        return c.json({ error: "Projet non trouvé." }, 404);
      }

      const project = projects[0];
      return c.json({
        age_days: Number(project.age_days ?? 0),
        created_at: project.created_at,
        description: project.description,
        is_public: Boolean(project.is_public),
        name: project.name,
        project_id: project.project_id ?? projectId,
        updated_at: project.updated_at,
      });
    } catch (err) {
      console.error("Project stats error:", err);
      return c.json(
        { error: "Erreur serveur lors de la lecture des statistiques." },
        500
      );
    }
  });
}
