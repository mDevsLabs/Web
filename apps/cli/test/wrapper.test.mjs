import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_CLI_ROOT = path.resolve(HERE, "..");
const LAUNCHER = path.join(APP_CLI_ROOT, "bin/mai.cjs");

test("le lanceur apps/cli supprime les clés tierces et exécute mai --help en français", () => {
  assert.ok(fs.existsSync(LAUNCHER), "bin/mai.cjs doit exister");
  const res = spawnSync(process.execPath, [LAUNCHER, "--help"], {
    encoding: "utf8",
    env: {
      ...process.env,
      OPENAI_API_KEY: "sk-tiers-a-supprimer",
      ANTHROPIC_API_KEY: "sk-ant-a-supprimer",
    },
    timeout: 20_000,
  });

  assert.equal(res.status, 0, `Sortie inattendue (${res.status}): ${res.stderr}`);
  assert.match(res.stdout, /mAI Code CLI/);
  assert.match(res.stdout, /\blogin\b/);
  assert.match(res.stdout, /\bregister\b/);
  assert.match(res.stdout, /\bwhoami\b/);
  assert.match(res.stdout, /\busage\b/);
  assert.match(res.stdout, /\bmodels\b/);
  assert.match(res.stdout, /\bupgrade\b/);
  assert.doesNotMatch(res.stdout, /opencode/i);
});

test("le lanceur apps/cli exige une authentification mAI avant tout lancement interactif", () => {
  const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), "mai-cli-noauth-"));
  try {
    const cleanEnv = { ...process.env, HOME: emptyHome, XDG_DATA_HOME: path.join(emptyHome, "data") };
    delete cleanEnv.MAI_SESSION_TOKEN;
    delete cleanEnv.MAI_API_KEY;
    const res = spawnSync(process.execPath, [LAUNCHER, "."], {
      encoding: "utf8",
      env: cleanEnv,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15_000,
    });
    assert.notEqual(res.status, 0, "Un lancement sans session mAI doit être refusé.");
    assert.match(`${res.stdout}\n${res.stderr}`, /Authentification mAI requise/i);
  } finally {
    fs.rmSync(emptyHome, { recursive: true, force: true });
  }
});
