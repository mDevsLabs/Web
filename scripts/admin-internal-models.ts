import type * as readline from "node:readline/promises";
import {
  INTERNAL_MODEL_DEFINITIONS,
  INTERNAL_MODEL_LIST,
  isInternalModelKey,
  validateInternalOpenRouterModelId,
} from "../lib/ai/internal-models-keys.ts";
import { sql, waitEnter } from "./admin-shared.ts";
import { tui } from "./admin-tui.ts";

/**
 * Gestionnaire CLI des modèles internes masqués (`bun admin modeles internes`).
 *
 * Configure en base (`InternalModelConfig`) les identifiants OpenRouter utilisés
 * par Search, May (principal & rapide), Pages, mAI Assistant (`/site`),
 * Deep Research et mAI Voice (TTS & STT).
 */

async function ensureInternalModelRows(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS "InternalModelConfig" (
      "key" varchar(48) PRIMARY KEY NOT NULL,
      "label" text NOT NULL,
      "description" text,
      "openrouterModelId" text,
      "updatedBy" text,
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )
  `;
  for (const def of INTERNAL_MODEL_LIST) {
    await sql`
      INSERT INTO "InternalModelConfig" ("key", "label", "description")
      VALUES (${def.key}, ${def.label}, ${def.description})
      ON CONFLICT ("key") DO NOTHING
    `;
  }
}

export async function runInternalModelsManager(
  rl?: readline.Interface,
  args: string[] = []
): Promise<void> {
  await ensureInternalModelRows();

  // Usage direct : bun admin modeles internes set <key> <openrouter_id>
  //              | bun admin modeles internes reset <key>
  if (args.length >= 2) {
    const [action, keyArg, modelArg] = args;
    const key = keyArg?.trim() ?? "";
    if (!isInternalModelKey(key)) {
      console.error(
        tui.err(
          `Clé invalide « ${key} ». Clés valides : ${INTERNAL_MODEL_LIST.map((d) => d.key).join(", ")}.`
        )
      );
      process.exitCode = 1;
      return;
    }

    if (action === "reset") {
      await sql`
        UPDATE "InternalModelConfig"
        SET "openrouterModelId" = NULL, "updatedBy" = 'cli-admin', "updatedAt" = now()
        WHERE "key" = ${key}
      `;
      console.log(
        tui.ok(
          `Modèle interne réinitialisé : ${key} (repli silencieux sur ${INTERNAL_MODEL_DEFINITIONS[key].fallbackModelId}).`
        )
      );
      return;
    }

    if (action === "set" && modelArg) {
      const cleanId = modelArg.trim();
      const validationErr = validateInternalOpenRouterModelId(cleanId);
      if (validationErr) {
        console.error(tui.err(validationErr));
        process.exitCode = 1;
        return;
      }
      await sql`
        UPDATE "InternalModelConfig"
        SET "openrouterModelId" = ${cleanId}, "updatedBy" = 'cli-admin', "updatedAt" = now()
        WHERE "key" = ${key}
      `;
      console.log(tui.ok(`Modèle interne mis à jour : ${key} -> ${cleanId}`));
      return;
    }
  }

  const readRows = async () =>
    sql<
      Array<{
        description: string | null;
        key: string;
        label: string;
        openrouterModelId: string | null;
        updatedAt: Date;
        updatedBy: string | null;
      }>
    >`
      SELECT "key", "label", "description", "openrouterModelId", "updatedBy", "updatedAt"
      FROM "InternalModelConfig"
      ORDER BY "key" ASC
    `;

  const printTable = async () => {
    const rows = await readRows();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    console.log(`\n${tui.bold("Modèles internes masqués (OpenRouter)")}`);
    INTERNAL_MODEL_LIST.forEach((def, idx) => {
      const row = byKey.get(def.key);
      const current = row?.openrouterModelId?.trim();
      const status = current
        ? tui.ok(current)
        : tui.dim(`(non défini — repli : ${def.fallbackModelId})`);
      console.log(`  ${idx + 1}. ${tui.bold(def.label)} [${def.key}]`);
      console.log(`     ${status}`);
      if (def.description) {
        console.log(`     ${tui.dim(def.description)}`);
      }
    });
    console.log(
      tui.dim(
        "\nUsage direct : bun admin modeles internes set <cle> <openrouter_id> | reset <cle>"
      )
    );
  };

  if (!rl) {
    await printTable();
    return;
  }

  while (true) {
    await printTable();
    const maxChoice = INTERNAL_MODEL_LIST.length;
    const choice = (
      await rl.question(
        `\nNuméro à modifier (1–${maxChoice}), 'r' pour réinitialiser, Entrée pour revenir : `
      )
    ).trim();
    if (!choice) {
      return;
    }
    if (choice.toLowerCase() === "r") {
      const target = (
        await rl.question(`Numéro du rôle à réinitialiser (1–${maxChoice}) : `)
      ).trim();
      const idx = Number.parseInt(target, 10) - 1;
      const def = INTERNAL_MODEL_LIST[idx];
      if (!def) {
        console.log(tui.warn("Numéro invalide."));
        continue;
      }
      await sql`
        UPDATE "InternalModelConfig"
        SET "openrouterModelId" = NULL, "updatedBy" = 'cli-admin', "updatedAt" = now()
        WHERE "key" = ${def.key}
      `;
      console.log(
        tui.ok(
          `${def.label} réinitialisé (repli silencieux sur ${def.fallbackModelId}).`
        )
      );
      continue;
    }

    const idx = Number.parseInt(choice, 10) - 1;
    const def = INTERNAL_MODEL_LIST[idx];
    if (!def) {
      console.log(tui.warn("Choix invalide."));
      continue;
    }

    const newId = (
      await rl.question(
        `Nouvel ID OpenRouter pour ${def.label} [${def.key}] (vide pour annuler) : `
      )
    ).trim();
    if (!newId) {
      console.log(tui.dim("Modification annulée."));
      continue;
    }
    const validationErr = validateInternalOpenRouterModelId(newId);
    if (validationErr) {
      console.log(tui.err(validationErr));
      await waitEnter(rl);
      continue;
    }

    await sql`
      UPDATE "InternalModelConfig"
      SET "openrouterModelId" = ${newId}, "updatedBy" = 'cli-admin', "updatedAt" = now()
      WHERE "key" = ${def.key}
    `;
    console.log(tui.ok(`${def.label} mis à jour -> ${newId}`));
  }
}
