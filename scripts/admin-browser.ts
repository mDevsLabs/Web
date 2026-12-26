import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { stdin, stdout } from "node:process";
import * as readline from "node:readline/promises";
import { promisify } from "node:util";
import { generateRandomCode, initSubscriptionTables } from "./admin-codes.ts";
import {
  resetApiUsage,
  resetAudioUsage,
  resetImageUsage,
  resetMaiUsage,
} from "./admin-quotas.ts";
import { sql } from "./admin-shared.ts";
import { tui } from "./admin-tui.ts";

const execFileAsync = promisify(execFile);

function openUrlInBrowser(url: string): Promise<void> {
  const opener =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "cmd"
        : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  return execFileAsync(opener, args).then(() => undefined);
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as T) : ({} as T);
}

async function loadOverviewData() {
  const pkgPath = path.resolve(process.cwd(), "package.json");
  let appVersion = "1.0.0";
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      version?: string;
    };
    if (pkg.version) appVersion = pkg.version;
  } catch {
    // Version par défaut si package.json illisible
  }

  const tiers = await sql`
    SELECT COALESCE(tier, 'Free') AS tier,
           COUNT(*)::int AS count,
           SUM(CASE WHEN COALESCE(is_blocked, FALSE) THEN 1 ELSE 0 END)::int AS blocked
    FROM users
    GROUP BY COALESCE(tier, 'Free')
    ORDER BY count DESC
  `.catch(() => []);

  const codes = await sql`
    SELECT id, code, tier, max_uses, uses_count, is_active, created_at
    FROM subscription_codes
    ORDER BY id DESC
    LIMIT 25
  `.catch(() => []);

  const maintenances = await sql`
    SELECT id, name, "startAt", "endAt", "isActive"
    FROM "MaintenanceWindow"
    ORDER BY "createdAt" DESC
    LIMIT 15
  `.catch(() => []);

  const modelsRows = await sql`
    SELECT COUNT(*)::int AS total FROM "ModelCatalog"
  `.catch(() => [{ total: 0 }]);

  const totalUsers = tiers.reduce(
    (acc, r) => acc + Number((r as { count?: number }).count ?? 0),
    0
  );
  const blockedUsers = tiers.reduce(
    (acc, r) => acc + Number((r as { blocked?: number }).blocked ?? 0),
    0
  );
  const activeCodes = codes.filter((c) =>
    Boolean((c as { is_active?: boolean }).is_active)
  ).length;
  const activeMaintenance = maintenances.filter((m) =>
    Boolean((m as { isActive?: boolean }).isActive)
  ).length;

  return {
    appVersion,
    codes,
    maintenances,
    stats: {
      activeCodes,
      activeMaintenance,
      blockedUsers,
      modelsCount: Number(
        (modelsRows[0] as { total?: number } | undefined)?.total ?? 0
      ),
      totalUsers,
    },
    tiers,
  };
}

/**
 * Démarre le panneau Admin HTML (thème clair N&B) en localhost (`127.0.0.1`)
 * et l'ouvre dans le navigateur avec un jeton de session éphémère.
 */
export async function openAdminHtml(): Promise<void> {
  const htmlPath = path.resolve(process.cwd(), "scripts", "admin-html.html");
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`Page introuvable : ${htmlPath}`);
  }

  const sessionToken = crypto.randomBytes(24).toString("hex");
  const templateHtml = fs.readFileSync(htmlPath, "utf8");
  const renderedHtml = templateHtml.replaceAll("__ADMIN_TOKEN__", sessionToken);

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "GET" && reqUrl.pathname === "/") {
      res.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
      });
      res.end(renderedHtml);
      return;
    }

    if (reqUrl.pathname.startsWith("/api/")) {
      const provided = req.headers["x-admin-token"];
      if (provided !== sessionToken) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Jeton local invalide." }));
        return;
      }

      try {
        if (req.method === "GET" && reqUrl.pathname === "/api/overview") {
          const data = await loadOverviewData();
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(data));
          return;
        }

        if (req.method === "POST" && reqUrl.pathname === "/api/codes/create") {
          const body = await readJsonBody<{
            code?: string;
            maxUses?: number;
            tier?: string;
          }>(req);
          const tier = ["Plus", "Pro", "Max"].includes(String(body.tier))
            ? String(body.tier)
            : "Pro";
          await initSubscriptionTables();
          const finalCode = (body.code || generateRandomCode(tier))
            .trim()
            .toUpperCase();
          const maxUses = Math.max(0, Number(body.maxUses ?? 1) || 0);
          await sql`
            INSERT INTO subscription_codes (code, tier, max_uses, is_active)
            VALUES (${finalCode}, ${tier}, ${maxUses}, TRUE)
          `;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code: finalCode, tier }));
          return;
        }

        if (req.method === "POST" && reqUrl.pathname === "/api/quotas/reset") {
          const body = await readJsonBody<{ kind?: string }>(req);
          if (body.kind === "api") await resetApiUsage(false);
          else if (body.kind === "mai") await resetMaiUsage(false);
          else if (body.kind === "images") await resetImageUsage();
          else if (body.kind === "audio") await resetAudioUsage(false);
          else throw new Error("Type de quota inconnu.");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          return;
        }

        if (
          req.method === "POST" &&
          reqUrl.pathname === "/api/maintenance/stop"
        ) {
          const body = await readJsonBody<{ id?: string }>(req);
          if (!body.id) throw new Error("Identifiant manquant.");
          await sql`
            UPDATE "MaintenanceWindow"
            SET "isActive" = FALSE, "updatedAt" = NOW()
            WHERE id = ${body.id}
          `;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          return;
        }

        if (req.method === "POST" && reqUrl.pathname === "/api/quit") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          setTimeout(() => server.close(), 150);
          return;
        }
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : "Erreur interne.",
          })
        );
        return;
      }
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Ressource introuvable.");
  });

  const preferredPort = Number(process.env.ADMIN_HTML_PORT || "3334");
  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") {
        server.listen(0, "127.0.0.1", () => resolveListen());
      } else {
        rejectListen(err);
      }
    };
    server.once("error", onError);
    server.listen(preferredPort, "127.0.0.1", () => {
      server.off("error", onError);
      resolveListen();
    });
  });

  const address = server.address() as AddressInfo | null;
  const port = address?.port ?? preferredPort;
  const url = `http://127.0.0.1:${port}/`;

  console.log(
    `\n${tui.ok("[OK] ")} Panneau Admin HTML ouvert sur ${tui.bold(url)}`
  );
  console.log(
    tui.dim(
      "  Appuyez sur Entrée dans ce terminal ou cliquez « Fermer le serveur » pour revenir au CLI.\n"
    )
  );

  try {
    await openUrlInBrowser(url);
  } catch {
    console.log(
      tui.warn(`  Ouvrez manuellement dans votre navigateur : ${url}`)
    );
  }

  let keypressRl: readline.Interface | undefined;
  const closedPromise = new Promise<void>((resolve) => {
    server.on("close", () => resolve());
  });

  if (stdin.isTTY) {
    keypressRl = readline.createInterface({ input: stdin, output: stdout });
    keypressRl
      .question("")
      .then(() => {
        server.close();
      })
      .catch(() => {
        server.close();
      });
  }

  try {
    await closedPromise;
  } finally {
    keypressRl?.close();
  }
}
