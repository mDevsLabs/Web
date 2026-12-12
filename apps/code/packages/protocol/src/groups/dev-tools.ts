import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { InvalidRequestError, ServiceUnavailableError, UnknownError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const ConflictHunkSchema = Schema.Struct({
  index: Schema.Number,
  startLine: Schema.Number,
  endLine: Schema.Number,
  oursLabel: Schema.String,
  theirsLabel: Schema.String,
  ours: Schema.String,
  theirs: Schema.String,
  base: Schema.optional(Schema.String),
})

const ConflictedFileSchema = Schema.Struct({
  path: Schema.String,
  status: Schema.Literals(["conflicted", "resolved"]),
  ours: Schema.String,
  theirs: Schema.String,
  base: Schema.String,
  merged: Schema.String,
  hunks: Schema.Array(ConflictHunkSchema),
  binary: Schema.Boolean,
})

const DevUpstreamStatusSchema = Schema.Struct({
  repoDir: Schema.String,
  gitRoot: Schema.String,
  branch: Schema.String,
  upstreamRemote: Schema.String,
  upstreamRepo: Schema.String,
  upstreamBranch: Schema.String,
  upstreamTag: Schema.optional(Schema.String),
  upstreamCommit: Schema.optional(Schema.String),
  mergeInProgress: Schema.Boolean,
  dirty: Schema.Boolean,
  ahead: Schema.Number,
  behind: Schema.Number,
  conflicts: Schema.Array(ConflictedFileSchema),
})

const UpstreamSyncResultSchema = Schema.Struct({
  ok: Schema.Boolean,
  status: Schema.Literals(["clean", "merged", "conflicted", "dry-run"]),
  summary: Schema.String,
  state: DevUpstreamStatusSchema,
  prompt: Schema.String,
})

const SavedCommandSchema = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  command: Schema.String,
  cwd: Schema.optional(Schema.String),
  pinned: Schema.Boolean,
  updatedAt: Schema.String,
})

const DevCommandRunResultSchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  command: Schema.String,
  cwd: Schema.String,
  exitCode: Schema.Number,
  stdout: Schema.String,
  stderr: Schema.String,
  durationMs: Schema.Number,
  timedOut: Schema.Boolean,
})

const StatusQuery = Schema.Struct({
  ...LocationQuery.fields,
  remote: Schema.optional(Schema.String),
  branch: Schema.optional(Schema.String),
})

export const DevToolsGroup = HttpApiGroup.make("server.devTools")
  .add(
    HttpApiEndpoint.get("devTools.upstream.status", "/api/dev/upstream/status", {
      query: StatusQuery,
      success: DevUpstreamStatusSchema,
      error: [InvalidRequestError, ServiceUnavailableError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.upstream.status",
          summary: "État upstream et conflits Git",
          description:
            "Retourne l’état Git du dépôt courant par rapport au remote upstream ainsi que les fichiers en conflit.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("devTools.upstream.pull", "/api/dev/upstream/pull", {
      query: LocationQuery,
      payload: Schema.Struct({
        remoteName: Schema.optional(Schema.String),
        remoteUrl: Schema.optional(Schema.String),
        branch: Schema.optional(Schema.String),
        dryRun: Schema.optional(Schema.Boolean),
      }),
      success: UpstreamSyncResultSchema,
      error: [InvalidRequestError, ServiceUnavailableError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.upstream.pull",
          summary: "Synchroniser depuis le dépôt upstream",
          description: "Exécute git fetch + merge --no-commit upstream (ou dry-run) et retourne les diffs de conflit.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("devTools.upstream.resolve", "/api/dev/upstream/resolve", {
      query: LocationQuery,
      payload: Schema.Struct({
        filePath: Schema.String,
        strategy: Schema.Literals(["ours", "theirs", "custom"]),
        content: Schema.optional(Schema.String),
        stage: Schema.optional(Schema.Boolean),
        remote: Schema.optional(Schema.String),
        branch: Schema.optional(Schema.String),
      }),
      success: DevUpstreamStatusSchema,
      error: [InvalidRequestError, ServiceUnavailableError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.upstream.resolve",
          summary: "Résoudre un conflit Git",
          description: "Applique la stratégie ours, theirs ou custom sur un fichier en conflit puis l’indexe.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("devTools.upstream.abort", "/api/dev/upstream/abort", {
      query: LocationQuery,
      payload: Schema.Struct({
        remote: Schema.optional(Schema.String),
        branch: Schema.optional(Schema.String),
      }),
      success: DevUpstreamStatusSchema,
      error: [InvalidRequestError, ServiceUnavailableError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.upstream.abort",
          summary: "Annuler la fusion upstream en cours",
          description: "Exécute git merge --abort sur le dépôt courant.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("devTools.upstream.prompt", "/api/dev/upstream/prompt", {
      query: LocationQuery,
      payload: Schema.Struct({
        remote: Schema.optional(Schema.String),
        branch: Schema.optional(Schema.String),
      }),
      success: Schema.Struct({
        prompt: Schema.String,
        filesCount: Schema.Number,
        hunksCount: Schema.Number,
      }),
      error: [InvalidRequestError, ServiceUnavailableError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.upstream.prompt",
          summary: "Générer le prompt de résolution IA",
          description: "Construit un prompt complet mAI Code avec diffs et invariants pour résoudre les conflits.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("devTools.commands.list", "/api/dev/commands", {
      query: LocationQuery,
      success: Schema.Array(SavedCommandSchema),
      error: [UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.commands.list",
          summary: "Lister les commandes dev sauvegardées",
          description: "Retourne la liste des commandes développeur sauvegardées pour mAI Code.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("devTools.commands.upsert", "/api/dev/commands", {
      query: LocationQuery,
      payload: Schema.Struct({
        id: Schema.optional(Schema.String),
        label: Schema.String,
        command: Schema.String,
        cwd: Schema.optional(Schema.String),
        pinned: Schema.optional(Schema.Boolean),
      }),
      success: Schema.Array(SavedCommandSchema),
      error: [InvalidRequestError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.commands.upsert",
          summary: "Créer ou modifier une commande sauvegardée",
          description: "Ajoute ou met à jour une commande développeur réutilisable.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.delete("devTools.commands.remove", "/api/dev/commands", {
      query: Schema.Struct({
        ...LocationQuery.fields,
        id: Schema.String,
      }),
      success: Schema.Array(SavedCommandSchema),
      error: [InvalidRequestError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.commands.remove",
          summary: "Supprimer une commande sauvegardée",
          description: "Retire une commande sauvegardée par son identifiant.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("devTools.commands.run", "/api/dev/commands/run", {
      query: LocationQuery,
      payload: Schema.Struct({
        id: Schema.optional(Schema.String),
        command: Schema.String,
        cwd: Schema.optional(Schema.String),
      }),
      success: DevCommandRunResultSchema,
      error: [InvalidRequestError, ServiceUnavailableError, UnknownError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "devTools.commands.run",
          summary: "Exécuter une commande développeur",
          description: "Exécute une commande shell dans le répertoire du projet et retourne sa sortie.",
        }),
      ),
  )
  .annotateMerge(OpenApi.annotations({ title: "devTools", description: "Routes du Mode Dev mAI Code." }))
