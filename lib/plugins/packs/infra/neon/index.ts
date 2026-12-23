import { tool } from "ai";
import { z } from "zod";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import type {
  PluginDefinition,
  PluginManifest,
  PluginToolDeps,
} from "../../../core/types";
import {
  callProvider,
  jsonRecords,
  loadCredential,
  textField,
} from "../../../shared/bearer-read";
import { sourceRef } from "../../../shared/public-api";
import manifest from "./index.json";

/**
 * Neon (clé API personnelle) en lecture des projets, branches, bases,
 * endpoints et opérations. Créer une branche peut démarrer du calcul : c'est
 * une écriture, approuvée dans l'Agent. Aucune URI de connexion ni mot de passe
 * n'est jamais retourné.
 */

const descriptor = getIntegrationProvider("neon")!;
const BASE = "https://console.neon.tech";

function neonId(value: string): string | null {
  return /^[a-z0-9-]{1,60}$/.test(value) ? value : null;
}

async function neon(
  deps: PluginToolDeps,
  path: string,
  init?: { body?: string; method?: "GET" | "POST" }
) {
  const cred = await loadCredential(deps, "neon");
  if (!cred.ok) {
    return cred;
  }
  return callProvider({
    base: BASE,
    descriptor,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    path,
    signal: deps.signal,
    token: cred.data.token,
    ...init,
  });
}

function neonListProjects(deps: PluginToolDeps) {
  return tool({
    description: "Liste les projets Neon du compte.",
    execute: async ({ maxResults }) => {
      const result = await neon(deps, "/api/v2/projects");
      if (!result.ok) {
        return { error: result.error };
      }
      const projects = jsonRecords(result.data, "projects")
        .slice(0, maxResults)
        .map((row) => ({
          id: textField(row.id, 60),
          name: textField(row.name, 120),
          pgVersion: textField(row.pg_version, 8),
          region: textField(row.region_id, 40),
        }));
      return {
        projects,
        source: sourceRef(`${BASE}/api/v2/projects`, "Projets Neon"),
        total: projects.length,
      };
    },
    inputSchema: z.object({
      maxResults: z.number().int().min(1).max(20).default(10),
    }),
  });
}

function neonListBranches(deps: PluginToolDeps) {
  return tool({
    description: "Liste les branches d'un projet Neon.",
    execute: async ({ maxResults, project }) => {
      const id = neonId(project);
      if (!id) {
        return { error: "Identifiant de projet Neon invalide." };
      }
      const result = await neon(
        deps,
        `/api/v2/projects/${encodeURIComponent(id)}/branches`
      );
      if (!result.ok) {
        return { error: result.error };
      }
      const branches = jsonRecords(result.data, "branches")
        .slice(0, maxResults)
        .map((row) => ({
          id: textField(row.id, 40),
          name: textField(row.name, 80),
          primary: row.primary === true,
          state: textField(row.current_state, 24),
        }));
      return {
        branches,
        source: sourceRef(`${BASE}/api/v2/projects`, "Branches Neon"),
        total: branches.length,
      };
    },
    inputSchema: z.object({
      maxResults: z.number().int().min(1).max(20).default(10),
      project: z.string().trim().min(1).max(60),
    }),
  });
}

function neonListDatabases(deps: PluginToolDeps) {
  return tool({
    description: "Liste les bases de données d'une branche Neon.",
    execute: async ({ branch, maxResults, project }) => {
      const pid = neonId(project);
      const bid = neonId(branch);
      if (!(pid && bid)) {
        return { error: "Identifiant de projet ou de branche Neon invalide." };
      }
      const result = await neon(
        deps,
        `/api/v2/projects/${encodeURIComponent(pid)}/branches/${encodeURIComponent(bid)}/databases`
      );
      if (!result.ok) {
        return { error: result.error };
      }
      const databases = jsonRecords(result.data, "databases")
        .slice(0, maxResults)
        .map((row) => ({
          id: typeof row.id === "number" ? row.id : textField(row.id, 40),
          name: textField(row.name, 80),
          ownerName: textField(row.owner_name, 80),
        }));
      return {
        databases,
        source: sourceRef(`${BASE}/api/v2/projects`, "Bases de données Neon"),
        total: databases.length,
      };
    },
    inputSchema: z.object({
      branch: z.string().trim().min(1).max(60),
      maxResults: z.number().int().min(1).max(20).default(10),
      project: z.string().trim().min(1).max(60),
    }),
  });
}

function neonListEndpoints(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les endpoints compute (actifs ou en veille) d'un projet Neon.",
    execute: async ({ maxResults, project }) => {
      const pid = neonId(project);
      if (!pid) {
        return { error: "Identifiant de projet Neon invalide." };
      }
      const result = await neon(
        deps,
        `/api/v2/projects/${encodeURIComponent(pid)}/endpoints`
      );
      if (!result.ok) {
        return { error: result.error };
      }
      const endpoints = jsonRecords(result.data, "endpoints")
        .slice(0, maxResults)
        .map((row) => ({
          autoscalingLimitMaxCu:
            typeof row.autoscaling_limit_max_cu === "number"
              ? row.autoscaling_limit_max_cu
              : null,
          autoscalingLimitMinCu:
            typeof row.autoscaling_limit_min_cu === "number"
              ? row.autoscaling_limit_min_cu
              : null,
          branchId: textField(row.branch_id, 40),
          id: textField(row.id, 40),
          region: textField(row.region_id, 40),
          state: textField(row.current_state, 24),
          type: textField(row.type, 24),
        }));
      return {
        endpoints,
        source: sourceRef(`${BASE}/api/v2/projects`, "Endpoints Neon"),
        total: endpoints.length,
      };
    },
    inputSchema: z.object({
      maxResults: z.number().int().min(1).max(20).default(10),
      project: z.string().trim().min(1).max(60),
    }),
  });
}

function neonListOperations(deps: PluginToolDeps) {
  return tool({
    description: "Liste les dernières opérations exécutées sur un projet Neon.",
    execute: async ({ maxResults, project }) => {
      const pid = neonId(project);
      if (!pid) {
        return { error: "Identifiant de projet Neon invalide." };
      }
      const result = await neon(
        deps,
        `/api/v2/projects/${encodeURIComponent(pid)}/operations?limit=${maxResults}`
      );
      if (!result.ok) {
        return { error: result.error };
      }
      const operations = jsonRecords(result.data, "operations")
        .slice(0, maxResults)
        .map((row) => ({
          action: textField(row.action, 60),
          createdAt: textField(row.created_at, 40),
          id: textField(row.id, 60),
          status: textField(row.status, 24),
        }));
      return {
        operations,
        source: sourceRef(`${BASE}/api/v2/projects`, "Opérations Neon"),
        total: operations.length,
      };
    },
    inputSchema: z.object({
      maxResults: z.number().int().min(1).max(20).default(10),
      project: z.string().trim().min(1).max(60),
    }),
  });
}

function neonCreateBranch(deps: PluginToolDeps) {
  return tool({
    description:
      "Crée une branche Neon. Cela peut consommer du calcul sur le projet.",
    execute: async ({ name, project }) => {
      const id = neonId(project);
      if (!id || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) {
        return { error: "Projet ou nom de branche Neon invalide." };
      }
      const result = await neon(
        deps,
        `/api/v2/projects/${encodeURIComponent(id)}/branches`,
        {
          body: JSON.stringify({ branch: { name } }),
          method: "POST",
        }
      );
      if (!result.ok) {
        return { error: result.error };
      }
      const payload = result.data as {
        branch?: { id?: unknown; name?: unknown };
      };
      return {
        created: true,
        id: textField(payload.branch?.id, 40),
        name: textField(payload.branch?.name, 80),
        source: sourceRef(`${BASE}/api/v2/projects`, "Branche Neon"),
      };
    },
    inputSchema: z.object({
      name: z.string().trim().min(1).max(40),
      project: z.string().trim().min(1).max(60),
    }),
  });
}

export const neonPlugin: PluginDefinition = {
  createTools: (deps) => ({
    neonCreateBranch: neonCreateBranch(deps),
    neonListBranches: neonListBranches(deps),
    neonListDatabases: neonListDatabases(deps),
    neonListEndpoints: neonListEndpoints(deps),
    neonListOperations: neonListOperations(deps),
    neonListProjects: neonListProjects(deps),
  }),
  manifest: manifest as PluginManifest,
};
