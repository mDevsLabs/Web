#!/usr/bin/env node
/**
 * Retire l'ACL publique (`public-read`) des objets déjà déposés avant le
 * passage des documents privés en accès privé par défaut.
 *
 * POURQUOI CE SCRIPT
 *
 * Les nouvelles écritures ne posent plus `x-amz-acl: public-read`, mais les
 * objets antérieurs restent lisibles par quiconque possède leur URL — y
 * compris après révocation d'un accès projet ou fermeture d'un ticket. Le
 * proxy authentifié fonctionne avec des objets privés, donc révoquer l'ACL ne
 * casse aucune lecture légitime.
 *
 * Usage :
 *   node scripts/storage-revoke-public-acl.mjs [--dry-run] [fichier-env...]
 *
 * Limite connue : les objets déposés sur Vercel Blob sont comptés séparément.
 * L'API Blob ne permet pas de changer l'ACL d'un blob existant ; il faut les
 * re-téléverser en privé (ou les supprimer) — le script les liste.
 */

import { existsSync, readFileSync } from "node:fs";
import { AwsClient } from "aws4fetch";
import postgres from "postgres";

function loadEnv(files) {
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match) continue;
      const key = match[1];
      if (process.env[key]) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const envFiles = args.filter((arg) => !arg.startsWith("--"));
loadEnv(envFiles.length > 0 ? envFiles : [".env.local", ".env"]);

const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL manquante.");
  process.exit(1);
}

function cleanUrl(url) {
  return (url || "").trim().replace(/\/$/, "");
}

function getStorageNodes() {
  const nodes = [];
  const baseAccessKey =
    process.env.S3_ACCESS_KEY_ID || process.env.Z1_ACCESS_KEY_ID || "";
  const baseSecretKey =
    process.env.S3_SECRET_ACCESS_KEY || process.env.Z1_SECRET_ACCESS_KEY || "";
  const baseEndpoint = cleanUrl(
    process.env.S3_ENDPOINT ||
      process.env.Z1_ENDPOINT ||
      "https://s3.z1storage.com"
  );
  const baseRegion = process.env.S3_REGION || process.env.Z1_REGION || "auto";

  for (let i = 1; i <= 10; i++) {
    const bucket =
      process.env[`S3_BUCKET_${i}`] || process.env[`Z1_BUCKET_${i}`];
    const accessKeyId =
      process.env[`S3_ACCESS_KEY_ID_${i}`] ||
      process.env[`Z1_ACCESS_KEY_ID_${i}`] ||
      baseAccessKey;
    const secretAccessKey =
      process.env[`S3_SECRET_ACCESS_KEY_${i}`] ||
      process.env[`Z1_SECRET_ACCESS_KEY_${i}`] ||
      baseSecretKey;
    if (!bucket || !accessKeyId || !secretAccessKey) continue;
    nodes.push({
      accessKeyId,
      bucket,
      endpoint: cleanUrl(
        process.env[`S3_ENDPOINT_${i}`] ||
          process.env[`Z1_ENDPOINT_${i}`] ||
          baseEndpoint
      ),
      id: i,
      region:
        process.env[`S3_REGION_${i}`] ||
        process.env[`Z1_REGION_${i}`] ||
        baseRegion,
      secretAccessKey,
    });
  }

  if (nodes.length === 0 && baseAccessKey && baseSecretKey) {
    nodes.push({
      accessKeyId: baseAccessKey,
      bucket: process.env.S3_BUCKET || "mai-storage-1",
      endpoint: baseEndpoint,
      id: 1,
      region: baseRegion,
      secretAccessKey: baseSecretKey,
    });
  }
  return nodes;
}

function resolveObject(fileKey, fileUrl) {
  const nodes = getStorageNodes();
  if (fileKey.startsWith("node-")) {
    const parts = fileKey.split(":");
    if (parts.length >= 3) {
      const nodeId = Number.parseInt(parts[0].replace("node-", ""), 10);
      const node = nodes.find((candidate) => candidate.id === nodeId);
      if (node) return { node, rawKey: parts.slice(2).join(":") };
    }
  }
  for (const node of nodes) {
    if (fileKey.startsWith(`${node.bucket}/`)) {
      return { node, rawKey: fileKey.slice(node.bucket.length + 1) };
    }
    if (fileUrl?.includes(`/${node.bucket}/`)) {
      return { node, rawKey: fileKey };
    }
  }
  return nodes[0] ? { node: nodes[0], rawKey: fileKey } : null;
}

function isBlobRecord(fileKey, fileUrl) {
  return (
    fileKey.startsWith("blob:") ||
    Boolean(fileUrl && /\.blob\.vercel-storage\.com/.test(fileUrl))
  );
}

const sql = postgres(databaseUrl, { idle_timeout: 5, max: 1 });

try {
  const rows = await sql`
    SELECT 'cloud' AS source, id::text AS id, r2_key AS file_key, url AS file_url
    FROM cloud_files
    WHERE r2_key IS NOT NULL
    UNION ALL
    SELECT 'support', id::text, file_key, file_url
    FROM support_ticket_attachments
    WHERE file_key IS NOT NULL
  `;

  let revoked = 0;
  let failed = 0;
  const blobRecords = [];

  for (const row of rows) {
    const fileKey = String(row.file_key || "");
    const fileUrl = String(row.file_url || "");
    if (isBlobRecord(fileKey, fileUrl)) {
      blobRecords.push({ id: row.id, source: row.source });
      continue;
    }
    const parsed = resolveObject(fileKey, fileUrl);
    if (!parsed) {
      failed += 1;
      console.error(`[${row.source}] Nœud introuvable pour ${row.id}`);
      continue;
    }
    if (dryRun) {
      revoked += 1;
      continue;
    }
    try {
      const client = new AwsClient({
        accessKeyId: parsed.node.accessKeyId,
        region: parsed.node.region,
        secretAccessKey: parsed.node.secretAccessKey,
        service: "s3",
      });
      const aclUrl = `${parsed.node.endpoint}/${parsed.node.bucket}/${parsed.rawKey}?acl`;
      const response = await client.fetch(aclUrl, {
        headers: { "Content-Length": "0", "x-amz-acl": "private" },
        method: "PUT",
      });
      if (response.ok) {
        revoked += 1;
      } else {
        failed += 1;
        console.error(
          `[${row.source}] ACL non révoquée pour ${row.id} : HTTP ${response.status}`
        );
      }
    } catch (error) {
      failed += 1;
      console.error(
        `[${row.source}] ACL non révoquée pour ${row.id} : ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  console.log(
    JSON.stringify(
      {
        blobRecordsNeedingReupload: blobRecords.length,
        dryRun,
        failed,
        revoked,
        scanned: rows.length,
      },
      null,
      2
    )
  );
  if (blobRecords.length > 0) {
    console.log(
      "Blobs publics à re-téléverser en privé (l'API Blob ne change pas l'ACL) :",
      blobRecords.slice(0, 20)
    );
  }
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  await sql.end({ timeout: 5 });
}
