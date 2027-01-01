import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveMaiIdentityPrompt,
  resolveMaiModelTraits,
} from "@/lib/ai/mai-identity";
import { FALLBACK_MODELS } from "@/lib/ai/models";
import { ModelAccessError, requireChatModel } from "@/lib/ai/openrouter-models";
import { maiModelsList } from "@/lib/site/mai-models";
import { getModelById } from "@/lib/site/models";
import { modelsData } from "@/lib/site/models-data";

describe("catalogue des modèles mAI-2.5", () => {
  const modelIds = ["mai-2.5-opal", "mai-2.5-apex", "mai-2.5-omni"] as const;

  it("publie les trois modèles dans modelsData", () => {
    for (const id of modelIds) {
      const card = modelsData.find((m) => m.id === id);
      expect(card).toBeDefined();
      expect(card?.cloud).toBe(true);
      expect(card?.apiAlias).toBe(id);
      expect(card?.vision).toBe(true);
      expect(card?.context).toBe("1M");
      expect(card?.bannerImage).toBeTruthy();
      expect(card?.squareImage).toBeTruthy();
    }
  });

  it("déclare les trois modèles dans maiModelsList de l'API", () => {
    for (const id of modelIds) {
      const apiEntry = maiModelsList.find((m) => m.id === id);
      expect(apiEntry).toBeDefined();
      expect(apiEntry?.cloud).toBe(true);
      expect(apiEntry?.contextWindow).toBe(1_000_000);
      expect(apiEntry?.capabilities.vision).toBe(true);
      expect(apiEntry?.capabilities.reasoning).toBe(true);
      expect(apiEntry?.capabilities.coding).toBe(true);
      expect(apiEntry?.license).toBe("Propriétaire");
    }
  });

  it("définit les traits et prompts d'identité mAI-2.5", () => {
    for (const id of modelIds) {
      expect(resolveMaiIdentityPrompt(id)).toBeTruthy();
      const traits = resolveMaiModelTraits(id);
      expect(traits).toBeDefined();
      expect(traits?.reasoningEfforts).toEqual(["max", "high", "low"]);
      expect(traits?.defaultReasoningEffort).toBe("high");
      expect(traits?.inputModalities).toContain("text");
      expect(traits?.inputModalities).toContain("image");
    }
  });

  it("dispose des fichiers README.md complets dans lib/content/site/", () => {
    const root = process.cwd();
    for (const id of modelIds) {
      const readmePath = join(root, "lib", "content", "site", id, "README.md");
      expect(existsSync(readmePath)).toBe(true);
      const content = readFileSync(readmePath, "utf8");
      expect(content).toContain("# mAI-2.5");
      expect(content).toContain("## Benchmarks");
      expect(content).toContain("## Avancées technologiques majeures");
      expect(content).toContain("Raisonnement");
      expect(content).toContain("Codage");
      expect(content).toContain(`Utilisation de l'ordinateur`);
      expect(content).toContain("| Licence indiquée | Propriétaire |");
      expect(content).not.toContain("MIT");
    }
  });

  it("charge les fiches README.md et benchmarks mAI-2.5 sans colonnes GPT associées via getModelById", () => {
    const root = process.cwd();
    expect(existsSync(join(root, "lib", "content", "documentation"))).toBe(
      true
    );

    const opal = getModelById("mai-2.5-opal")?.readmeContent ?? "";
    expect(opal).toContain("mAI-2.5 Opal");
    expect(opal).toContain("GPT-6 Astra");
    expect(opal).not.toContain("GPT-6.1 Sol");
    expect(opal).toContain("95.4");
    expect(opal).toContain("72.4");

    const apex = getModelById("mai-2.5-apex")?.readmeContent ?? "";
    expect(apex).toContain("mAI-2.5 Apex");
    expect(apex).not.toContain("GPT-6.1 Sol");
    expect(apex).not.toContain("GPT-6.1 Terra");
    expect(apex).toContain("94.3");
    expect(apex).toContain("74.2 (v2.1)*");

    const omni = getModelById("mai-2.5-omni")?.readmeContent ?? "";
    expect(omni).toContain("mAI-2.5 Omni");
    expect(omni).not.toContain("GPT-6 Luna");
    expect(omni).toContain("73.0");
    expect(omni).toContain("1437 (v2)");

    for (const content of [opal, apex, omni]) {
      expect(content).not.toContain("*[À renseigner]*");
    }
  });

  it("dispose de l'article d'annonce dans lib/content/site/news/introducing-mai-2.5", () => {
    const root = process.cwd();
    const jsonPath = join(
      root,
      "lib",
      "content",
      "site",
      "news",
      "introducing-mai-2.5",
      "index.json"
    );
    const mdPath = join(
      root,
      "lib",
      "content",
      "site",
      "news",
      "introducing-mai-2.5",
      "index.md"
    );

    expect(existsSync(jsonPath)).toBe(true);
    expect(existsSync(mdPath)).toBe(true);

    const json = JSON.parse(readFileSync(jsonPath, "utf8"));
    expect(json.title).toContain("mAI-2.5");
    expect(json.date).toBe("2026-11-19");
    expect(json.image).toBe("/site/icon-25.webp");

    const md = readFileSync(mdPath, "utf8");
    expect(md).toContain("![mAI-2.5 — Cover](/site/icon-25.webp)");
    expect(md).toContain("mAI-2.5-Opal");
    expect(md).toContain("mAI-2.5-Apex");
    expect(md).toContain("mAI-2.5-Omni");
    expect(md).toContain("Tableau comparatif");
    expect(md).not.toContain("*[À renseigner]*");
    expect(md).not.toContain("GPT-6 Luna");
    expect(md).toContain("94.3");
    expect(md).toContain("73.0");
    expect(md).toContain("60.2 (AA)*");
  });
});

describe("catalogue des modèles mAI-2 (mai-2, mai-2-mini)", () => {
  const modelIds = ["mai-2", "mai-2-mini"] as const;

  it("publie les deux modèles dans modelsData avec le bon apiAlias", () => {
    for (const id of modelIds) {
      const card = modelsData.find((m) => m.id === id);
      expect(card).toBeDefined();
      expect(card?.cloud).toBe(true);
      expect(card?.apiAlias).toBe(id);
    }
  });

  it("déclare les deux modèles dans maiModelsList avec la licence Propriétaire", () => {
    for (const id of modelIds) {
      const apiEntry = maiModelsList.find((m) => m.id === id);
      expect(apiEntry).toBeDefined();
      expect(apiEntry?.cloud).toBe(true);
      expect(apiEntry?.contextWindow).toBe(1_000_000);
      expect(apiEntry?.license).toBe("Propriétaire");
    }
  });

  it("dispose des fichiers README.md avec licence Propriétaire et sans mention MIT", () => {
    const root = process.cwd();
    for (const id of modelIds) {
      const readmePath = join(root, "lib", "content", "site", id, "README.md");
      expect(existsSync(readmePath)).toBe(true);
      const content = readFileSync(readmePath, "utf8");
      expect(content).toContain("# mAI-2");
      expect(content).toContain("## Benchmarks");
      expect(content).toContain("| Licence indiquée | Propriétaire |");
      expect(content).not.toContain("MIT");
    }
  });
});

describe("restrictions des plans (Free vs Plus, Pro, Max) sur mAI-2 et mAI-2.5", () => {
  it("attribue isFree: true à mAI-2, mAI-2-Mini et mAI-2.5-Omni, et isFree: false à Opal et Apex", () => {
    const opal = FALLBACK_MODELS.find((m) => m.id === "mai-2.5-opal");
    const apex = FALLBACK_MODELS.find((m) => m.id === "mai-2.5-apex");
    const omni = FALLBACK_MODELS.find((m) => m.id === "mai-2.5-omni");
    const mai2 = FALLBACK_MODELS.find((m) => m.id === "mai-2");
    const mai2Mini = FALLBACK_MODELS.find((m) => m.id === "mai-2-mini");

    expect(omni?.isFree).toBe(true);
    expect(mai2?.isFree).toBe(true);
    expect(mai2Mini?.isFree).toBe(true);

    expect(opal?.isFree).toBe(false);
    expect(apex?.isFree).toBe(false);
  });

  it("bloque mAI-2.5-Opal et Apex pour un compte Free dans requireChatModel", async () => {
    const fakeSql = (() => Promise.resolve([])) as any;

    await expect(
      requireChatModel(fakeSql, "mai-2.5-opal", false, "openai/gpt-6.1-sol")
    ).rejects.toThrow(ModelAccessError);

    await expect(
      requireChatModel(fakeSql, "mai-2.5-apex", false, "openai/gpt-6.1-terra")
    ).rejects.toThrow(ModelAccessError);
  });

  it("autorise les modèles :free et mAI gratuits (mai-2, mai-2-mini, mai-2.5-omni) pour un compte Free", async () => {
    const mockModel = {
      id: "google/gemini-2.5-flash:free",
      is_available: true,
      isActive: true,
      provider: "google",
      type: "chat",
    };
    const fakeSql = (() => Promise.resolve([mockModel])) as any;

    // :free est autorisé et ne lance pas d'erreur d'accès
    try {
      await requireChatModel(fakeSql, "google/gemini-2.5-flash:free", false);
    } catch (e) {
      if (e instanceof ModelAccessError) {
        expect(e.status).not.toBe(403);
      }
    }

    // mai-2.5-omni n'échoue pas au contrôle 403 de plan
    try {
      await requireChatModel(
        fakeSql,
        "mai-2.5-omni",
        false,
        "openai/gpt-6-luna"
      );
    } catch (e) {
      if (e instanceof ModelAccessError) {
        expect(e.status).not.toBe(403);
      }
    }
  });
});

function parseBenchmarkTable(markdown: string): {
  headers: string[];
  rows: Array<{ cells: string[]; metric: string }>;
} {
  const section = markdown.split("## Benchmarks")[1] ?? "";
  const lines = section
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"));
  expect(lines.length).toBeGreaterThan(2);

  const splitRow = (line: string) =>
    line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.replaceAll("**", "").trim());

  const headers = splitRow(lines[0]);
  const rows = lines.slice(2).map((line) => {
    const cells = splitRow(line);
    return { cells, metric: cells[0] };
  });
  return { headers, rows };
}

function parseNumericScore(raw: string): number {
  const cleaned = raw.replace("%", "").trim();
  const value = Number.parseFloat(cleaned);
  expect(Number.isFinite(value), `score invalide: "${raw}"`).toBe(true);
  return value;
}

describe("catalogue, dates 01/2027 et benchmarks mAI-3 (Opal > Apex > Omni)", () => {
  const cloudIds = ["mai-3-opal", "mai-3-apex", "mai-3-omni"] as const;

  it("affiche une sortie en 01/2027 pour les modèles Cloud mAI-3 tout en gardant mAI-2.5 en 12/2026", () => {
    for (const id of cloudIds) {
      const card = modelsData.find((m) => m.id === id);
      expect(card?.releaseDate, id).toBe("01/2027");

      const apiEntry = maiModelsList.find((m) => m.id === id);
      expect(apiEntry?.releaseDate, id).toBe("2027-01");
    }

    for (const legacyId of ["mai-2.5-opal", "mai-2.5-apex", "mai-2.5-omni"]) {
      const card = modelsData.find((m) => m.id === legacyId);
      expect(card?.releaseDate, legacyId).toBe("12/2026");
    }
  });

  it("compare chaque mAI-3 aux bons concurrents GPT et Claude et respecte strictement Opal > Apex > Omni", () => {
    const expectedCompetitors: Record<
      (typeof cloudIds)[number],
      [string, string]
    > = {
      "mai-3-apex": ["GPT-6.1-Terra", "Claude Sonnet 5.6"],
      "mai-3-omni": ["GPT-6-Luna", "Claude Haïku 5.5"],
      "mai-3-opal": ["GPT-6.2-Sol", "Claude Opus 5.6"],
    };

    const root = process.cwd();
    for (const id of cloudIds) {
      const readme = getModelById(id)?.readmeContent ?? "";
      expect(readme, id).toContain("Janvier 2027 (`01/2027`)");
      expect(readme, id).not.toContain("12/2026");

      const docPath = join(
        root,
        "lib",
        "content",
        "documentation",
        "modeles",
        `${id}.md`
      );
      const docContent = readFileSync(docPath, "utf8");
      const docWithoutFrontmatter = docContent.replace(
        /^---[\s\S]*?---\n+/,
        ""
      );
      expect(docWithoutFrontmatter.trim(), `${id} doc mirror`).toBe(
        readme.trim()
      );

      const { headers, rows } = parseBenchmarkTable(readme);
      const [gptModel, claudeModel] = expectedCompetitors[id];
      expect(headers, id).toContain(gptModel);
      expect(headers, id).toContain(claudeModel);

      const opalIdx = headers.indexOf("mAI-3 Opal");
      const apexIdx = headers.indexOf("mAI-3 Apex");
      const omniIdx = headers.indexOf("mAI-3 Omni");
      expect(opalIdx, id).toBeGreaterThan(0);
      expect(apexIdx, id).toBeGreaterThan(0);
      expect(omniIdx, id).toBeGreaterThan(0);

      for (const row of rows) {
        const opal = parseNumericScore(row.cells[opalIdx]);
        const apex = parseNumericScore(row.cells[apexIdx]);
        const omni = parseNumericScore(row.cells[omniIdx]);
        expect(
          opal,
          `${id} — ${row.metric} : Opal (${opal}) doit dépasser Apex (${apex})`
        ).toBeGreaterThan(apex);
        expect(
          apex,
          `${id} — ${row.metric} : Apex (${apex}) doit dépasser Omni (${omni})`
        ).toBeGreaterThan(omni);
      }
    }
  });
});
