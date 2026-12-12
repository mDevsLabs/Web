import type { Hono } from "npm:hono@4";
import { internalServerErrorJson } from "./api-errors.ts";
import {
  extractToken,
  getDb,
  getTierMediaUploadLimitBytes,
  getTierStorageLimitBytes,
  verifyToken,
} from "./config.ts";
import { decidePublicUpload, extensionForMimeType } from "./upload-policy.ts";

/**
 * Le paramètre `:id` est envoyé à un cast PostgreSQL `::uuid`. Un identifiant
 * malformé y levait `22P02` hors de tout garde : la route répondait 500 au
 * lieu de 400. La forme est donc validée avant d'atteindre la base.
 */
const CLOUD_FILE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCloudFileId(value: unknown): value is string {
  return typeof value === "string" && CLOUD_FILE_ID_RE.test(value);
}

export interface StorageNode {
  accessKeyId: string;
  bucket: string;
  endpoint: string;
  id: number;
  publicUrl: string;
  region: string;
  secretAccessKey: string;
}

function cleanUrl(url: string, removeDefaultPort = true): string {
  let cleaned = (url || "").trim();
  if (cleaned.endsWith("/")) {
    cleaned = cleaned.slice(0, -1);
  }
  if (removeDefaultPort) {
    // Normalise https://domaine.com:443 -> https://domaine.com pour des URLs publiques propres
    cleaned = cleaned.replace(
      /^https:\/\/([^/:]+):443(\/.*)?$/,
      "https://$1$2"
    );
    cleaned = cleaned.replace(/^http:\/\/([^/:]+):80(\/.*)?$/, "http://$1$2");
  }
  return cleaned;
}

/**
 * 10 buckets Z1 Storage par défaut en fallback (mai-storage-1 à mai-storage-10)
 */
export const DEFAULT_Z1_FALLBACK_BUCKETS = [
  "mai-storage-1",
  "mai-storage-2",
  "mai-storage-3",
  "mai-storage-4",
  "mai-storage-5",
  "mai-storage-6",
  "mai-storage-7",
  "mai-storage-8",
  "mai-storage-9",
  "mai-storage-10",
];

export const TOTAL_STORAGE_NODES_COUNT = 10;

/**
 * Récupère la liste des nœuds de stockage Z1 Storage / S3 configurés.
 * Supporte jusqu'à 10 comptes/buckets distincts (S3_BUCKET_1..10 / Z1_BUCKET_1..10) pour multiplier l'espace,
 * ou une liste séparée par des virgules (S3_BUCKETS / Z1_BUCKETS),
 * ou un pool de 10 buckets Z1 Storage (mai-storage-1 à mai-storage-10) en fallback automatique.
 */
export function getStorageNodes(): StorageNode[] {
  const nodes: StorageNode[] = [];

  const baseAccessKey =
    Deno.env.get("S3_ACCESS_KEY_ID") || Deno.env.get("Z1_ACCESS_KEY_ID") || "";
  const baseSecretKey =
    Deno.env.get("S3_SECRET_ACCESS_KEY") ||
    Deno.env.get("Z1_SECRET_ACCESS_KEY") ||
    "";
  const baseRawEndpoint =
    Deno.env.get("S3_ENDPOINT") ||
    Deno.env.get("Z1_ENDPOINT") ||
    "https://s3.z1storage.com";
  const baseEndpoint = cleanUrl(baseRawEndpoint);
  const baseRegion =
    Deno.env.get("S3_REGION") || Deno.env.get("Z1_REGION") || "auto";
  const baseBucket =
    Deno.env.get("S3_BUCKET") || Deno.env.get("Z1_BUCKET") || "mai-storage-1";
  const basePublicUrl =
    Deno.env.get("S3_PUBLIC_URL") || Deno.env.get("Z1_PUBLIC_URL");

  // 1. Détection des configurations individuelles S3_BUCKET_1..10 / S3_ACCESS_KEY_ID_1..10 (ou Z1_*)
  for (let i = 1; i <= TOTAL_STORAGE_NODES_COUNT; i++) {
    const explicitBucket =
      Deno.env.get(`S3_BUCKET_${i}`) ||
      Deno.env.get(`S3_BUCKET${i}`) ||
      Deno.env.get(`Z1_BUCKET_${i}`) ||
      Deno.env.get(`Z1_BUCKET${i}`) ||
      (i === 1 ? Deno.env.get("S3_BUCKET") || Deno.env.get("Z1_BUCKET") : "");
    const explicitAccessKey =
      Deno.env.get(`S3_ACCESS_KEY_ID_${i}`) ||
      Deno.env.get(`S3_ACCESS_KEY_ID${i}`) ||
      Deno.env.get(`Z1_ACCESS_KEY_ID_${i}`) ||
      Deno.env.get(`Z1_ACCESS_KEY_ID${i}`);
    const explicitSecretKey =
      Deno.env.get(`S3_SECRET_ACCESS_KEY_${i}`) ||
      Deno.env.get(`S3_SECRET_ACCESS_KEY${i}`) ||
      Deno.env.get(`Z1_SECRET_ACCESS_KEY_${i}`) ||
      Deno.env.get(`Z1_SECRET_ACCESS_KEY${i}`);

    const hasExplicitNodeConfig = Boolean(
      explicitBucket || (explicitAccessKey && explicitSecretKey)
    );
    if (!hasExplicitNodeConfig) {
      continue;
    }

    const bucket =
      explicitBucket ||
      DEFAULT_Z1_FALLBACK_BUCKETS[i - 1] ||
      `mai-storage-${i}`;
    const accessKeyId = explicitAccessKey || baseAccessKey;
    const secretAccessKey = explicitSecretKey || baseSecretKey;
    const rawEndpoint =
      Deno.env.get(`S3_ENDPOINT_${i}`) ||
      Deno.env.get(`S3_ENDPOINT${i}`) ||
      Deno.env.get(`Z1_ENDPOINT_${i}`) ||
      Deno.env.get(`Z1_ENDPOINT${i}`) ||
      baseEndpoint;
    const endpoint = cleanUrl(rawEndpoint);
    const region =
      Deno.env.get(`S3_REGION_${i}`) ||
      Deno.env.get(`S3_REGION${i}`) ||
      Deno.env.get(`Z1_REGION_${i}`) ||
      Deno.env.get(`Z1_REGION${i}`) ||
      baseRegion;
    const rawPublicUrl =
      Deno.env.get(`S3_PUBLIC_URL_${i}`) ||
      Deno.env.get(`S3_PUBLIC_URL${i}`) ||
      Deno.env.get(`Z1_PUBLIC_URL_${i}`) ||
      Deno.env.get(`Z1_PUBLIC_URL${i}`);

    let publicUrl = "";
    if (rawPublicUrl) {
      publicUrl = cleanUrl(rawPublicUrl);
    } else if (basePublicUrl) {
      publicUrl = `${cleanUrl(basePublicUrl)}/${bucket}`;
    } else if (bucket) {
      publicUrl = `${endpoint}/${bucket}`;
    }

    if (bucket && accessKeyId && secretAccessKey) {
      nodes.push({
        accessKeyId,
        bucket,
        endpoint,
        id: i,
        publicUrl: publicUrl || `${endpoint}/${bucket}`,
        region,
        secretAccessKey,
      });
    }
  }

  // 2. Si S3_BUCKETS ou Z1_BUCKETS (liste séparée par des virgules) est configuré
  if (nodes.length === 0) {
    const bucketsList =
      Deno.env.get("S3_BUCKETS") || Deno.env.get("Z1_BUCKETS");
    if (bucketsList && baseAccessKey && baseSecretKey) {
      const bucketNames = bucketsList
        .split(",")
        .map((b) => b.trim())
        .filter(Boolean);

      bucketNames.forEach((bucket, idx) => {
        const id = idx + 1;
        let publicUrl = "";
        if (basePublicUrl) {
          publicUrl = `${cleanUrl(basePublicUrl)}/${bucket}`;
        } else {
          publicUrl = `${baseEndpoint}/${bucket}`;
        }

        nodes.push({
          accessKeyId: baseAccessKey,
          bucket,
          endpoint: baseEndpoint,
          id,
          publicUrl,
          region: baseRegion,
          secretAccessKey: baseSecretKey,
        });
      });
    }
  }

  // 3. Repli explicite (Z1_FALLBACK_BUCKETS / S3_FALLBACK_BUCKETS) ou nœud 1
  // unique si seules les clés globales sont présentes.
  const fallbackEnvList = (
    Deno.env.get("Z1_FALLBACK_BUCKETS") ||
    Deno.env.get("S3_FALLBACK_BUCKETS") ||
    ""
  )
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);

  if (fallbackEnvList.length > 0) {
    for (let i = 1; i <= fallbackEnvList.length; i++) {
      if (nodes.some((n) => n.id === i)) {
        continue;
      }
      const bucket = fallbackEnvList[i - 1];
      const accessKeyId =
        Deno.env.get(`S3_ACCESS_KEY_ID_${i}`) ||
        Deno.env.get(`S3_ACCESS_KEY_ID${i}`) ||
        Deno.env.get(`Z1_ACCESS_KEY_ID_${i}`) ||
        Deno.env.get(`Z1_ACCESS_KEY_ID${i}`) ||
        baseAccessKey;
      const secretAccessKey =
        Deno.env.get(`S3_SECRET_ACCESS_KEY_${i}`) ||
        Deno.env.get(`S3_SECRET_ACCESS_KEY${i}`) ||
        Deno.env.get(`Z1_SECRET_ACCESS_KEY_${i}`) ||
        Deno.env.get(`Z1_SECRET_ACCESS_KEY${i}`) ||
        baseSecretKey;
      if (!bucket || !accessKeyId || !secretAccessKey) {
        continue;
      }
      const endpoint = cleanUrl(
        Deno.env.get(`S3_ENDPOINT_${i}`) ||
          Deno.env.get(`S3_ENDPOINT${i}`) ||
          Deno.env.get(`Z1_ENDPOINT_${i}`) ||
          Deno.env.get(`Z1_ENDPOINT${i}`) ||
          baseEndpoint
      );
      const region =
        Deno.env.get(`S3_REGION_${i}`) ||
        Deno.env.get(`S3_REGION${i}`) ||
        Deno.env.get(`Z1_REGION_${i}`) ||
        Deno.env.get(`Z1_REGION${i}`) ||
        baseRegion;
      const rawPublicUrl =
        Deno.env.get(`S3_PUBLIC_URL_${i}`) ||
        Deno.env.get(`S3_PUBLIC_URL${i}`) ||
        Deno.env.get(`Z1_PUBLIC_URL_${i}`) ||
        Deno.env.get(`Z1_PUBLIC_URL${i}`);
      const publicUrl = rawPublicUrl
        ? cleanUrl(rawPublicUrl)
        : basePublicUrl
          ? `${cleanUrl(basePublicUrl)}/${bucket}`
          : `${endpoint}/${bucket}`;

      nodes.push({
        accessKeyId,
        bucket,
        endpoint,
        id: i,
        publicUrl,
        region,
        secretAccessKey,
      });
    }
  } else if (nodes.length === 0 && baseAccessKey && baseSecretKey) {
    const publicUrl = basePublicUrl
      ? `${cleanUrl(basePublicUrl)}/${baseBucket}`
      : `${baseEndpoint}/${baseBucket}`;
    nodes.push({
      accessKeyId: baseAccessKey,
      bucket: baseBucket,
      endpoint: baseEndpoint,
      id: 1,
      publicUrl,
      region: baseRegion,
      secretAccessKey: baseSecretKey,
    });
  }

  // Tri par ID croissant pour ordre déterministe
  nodes.sort((a, b) => a.id - b.id);
  return nodes;
}

/**
 * Retourne la liste ordonnée des nœuds de stockage pour le fallback.
 * Le nœud principal est placé en premier, suivi des autres buckets Z1 Storage en réserve (fallback).
 */
export function getFallbackNodes(primaryNode?: StorageNode): StorageNode[] {
  const allNodes = getStorageNodes();
  if (!primaryNode) return allNodes;
  const others = allNodes.filter((n) => n.id !== primaryNode.id);
  return [primaryNode, ...others];
}

async function normalizePutBody(body: unknown): Promise<Uint8Array> {
  if (body instanceof Uint8Array) {
    return body;
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  }
  if (typeof body === "string") {
    return new TextEncoder().encode(body);
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return new Uint8Array(await body.arrayBuffer());
  }
  return new Uint8Array(0);
}

/**
 * Effectue un upload S3 avec bascule automatique (fallback) sur les 10 nœuds/buckets
 * Z1 Storage configurés si le nœud principal échoue (erreur HTTP 4xx/5xx ou exception réseau).
 */
export async function uploadWithFallback(
  primaryNode: StorageNode,
  filePath: string,
  body: any,
  options: {
    contentType: string;
    acl?: string;
    contentDisposition?: "attachment" | "inline";
  }
): Promise<{
  success: boolean;
  activeNode: StorageNode;
  publicUrl: string;
  error?: string;
}> {
  const candidateNodes = getFallbackNodes(primaryNode).filter(Boolean);
  if (candidateNodes.length === 0) {
    return {
      activeNode: primaryNode,
      error: "Aucun nœud S3/Z1 configuré.",
      publicUrl: primaryNode ? `${primaryNode.publicUrl}/${filePath}` : "",
      success: false,
    };
  }
  const payload = await normalizePutBody(body);
  let lastError = "";

  for (const node of candidateNodes) {
    try {
      const s3Client = await buildS3Client(node);
      const uploadUrl = `${node.endpoint}/${node.bucket}/${filePath}`;
      const headers: Record<string, string> = {
        "Content-Length": String(payload.byteLength),
        "Content-Type": options.contentType || "application/octet-stream",
        "x-amz-acl": options.acl || "public-read",
      };
      if (options.contentDisposition) {
        headers["Content-Disposition"] = options.contentDisposition;
      }
      const signed = await s3Client.sign(uploadUrl, {
        body: payload as Uint8Array<ArrayBuffer>,
        headers,
        method: "PUT",
      });
      const res = await fetch(signed.url, {
        body: payload as Uint8Array<ArrayBuffer>,
        headers: signed.headers,
        method: "PUT",
      });

      if (res.ok) {
        return {
          activeNode: node,
          publicUrl: `${node.publicUrl}/${filePath}`,
          success: true,
        };
      }

      lastError = await res.text().catch(() => `HTTP ${res.status}`);
      console.warn(
        `[Z1 Storage Fallback] Échec upload sur le bucket "${node.bucket}" (node ${node.id}, status ${res.status}): ${lastError}. Bascule sur le bucket suivant...`
      );
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.warn(
        `[Z1 Storage Fallback] Exception réseau sur le bucket "${node.bucket}" (node ${node.id}): ${lastError}. Bascule sur le bucket suivant...`
      );
    }
  }

  return {
    activeNode: primaryNode,
    error: lastError,
    publicUrl: primaryNode ? `${primaryNode.publicUrl}/${filePath}` : "",
    success: false,
  };
}

/**
 * Sélectionne un nœud de stockage dans le pool via un hachage déterministe (sharding équilibré).
 */
export function selectStorageNode(seed: string): StorageNode {
  const nodes = getStorageNodes();
  if (nodes.length <= 1) return nodes[0];

  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0; // Convertit en entier 32 bits
  }
  const index = Math.abs(hash) % nodes.length;
  return nodes[index];
}

/**
 * Retrouve le nœud de stockage et la clé brute d'un enregistrement existant.
 */
export function findStorageNodeForRecord(
  r2Key: string,
  fileUrl?: string
): { node: StorageNode; rawKey: string } {
  const nodes = getStorageNodes();

  // 1. Format explicite taggé : node-1:bucket-name:key-path
  if (r2Key?.startsWith("node-")) {
    const parts = r2Key.split(":");
    if (parts.length >= 3) {
      const nodeId = Number.parseInt(parts[0].replace("node-", ""), 10);
      const found = nodes.find((n) => n.id === nodeId);
      if (found) {
        return { node: found, rawKey: parts.slice(2).join(":") };
      }
    }
  }

  // 2. Recherche par nom de bucket dans la clé ou l'URL
  for (const node of nodes) {
    if (r2Key?.startsWith(`${node.bucket}/`)) {
      return { node, rawKey: r2Key.slice(node.bucket.length + 1) };
    }
    if (
      fileUrl &&
      (fileUrl.includes(`/${node.bucket}/`) ||
        fileUrl.includes(`://${node.bucket}.`))
    ) {
      return { node, rawKey: r2Key };
    }
  }

  // 3. Fallback sur le premier nœud
  return { node: nodes[0], rawKey: r2Key };
}

/**
 * Crée un client S3 (compatible Z1 Storage / Cloudflare R2 / AWS S3) pour un nœud donné.
 */
export async function buildS3Client(node?: StorageNode) {
  const targetNode = node || getStorageNodes()[0];
  const { AwsClient } = await import("npm:aws4fetch");
  return new AwsClient({
    accessKeyId: targetNode.accessKeyId,
    region: targetNode.region,
    secretAccessKey: targetNode.secretAccessKey,
    service: "s3",
  });
}

// Aliases de rétro-compatibilité
export const buildR2Client = buildS3Client;
export function getR2Endpoint(): string {
  return getStorageNodes()[0].endpoint;
}
export function getR2Bucket(): string {
  return getStorageNodes()[0].bucket;
}
export function getR2PublicBase(): string {
  return getStorageNodes()[0].publicUrl;
}

const GIB = 1024 * 1024 * 1024;

/** Formate un volume de quota: en Go au-delà de 1 GiB, sinon en Mo. */
export function formatQuotaBytes(bytes: number): string {
  if (bytes >= GIB) {
    return `${(Math.round((bytes / GIB) * 10) / 10).toString().replace(".", ",")} Go`;
  }
  return `${Math.round(bytes / (1024 * 1024))} Mo`;
}

/**
 * Efface tout le stockage cloud d'un compte supprimé.
 *
 * La suppression de compte ne touchait ni `cloud_files`, ni
 * `cloud_storage_usage`, ni les objets S3 : les fichiers restaient accessibles
 * par leur URL publique après la disparition du compte. L'effacement des objets
 * est tenté avant celui des lignes, comme pour la suppression unitaire ; un
 * objet déjà absent (404) est un succès idempotent.
 */
export async function purgeUserCloudStorage(userId: string): Promise<void> {
  if (!userId) return;
  const sql = getDb();

  let files: { r2_key: string | null; url: string | null }[] = [];
  try {
    const rows = await sql`
      SELECT r2_key, url FROM cloud_files WHERE user_id = ${userId}::text
    `;
    files = rows.map((row) => ({
      r2_key: typeof row.r2_key === "string" ? row.r2_key : null,
      url: typeof row.url === "string" ? row.url : null,
    }));
  } catch (err) {
    console.error(
      "[storage] lecture cloud_files impossible pour la purge:",
      err instanceof Error ? err.message : err
    );
    return;
  }

  for (const file of files) {
    if (!file.r2_key) continue;
    try {
      const { node, rawKey } = findStorageNodeForRecord(
        file.r2_key,
        file.url ?? undefined
      );
      if (!rawKey) continue;
      const candidates = [node];
      if (!file.r2_key?.startsWith("node-")) {
        for (const fallbackNode of getFallbackNodes(node).slice(1)) {
          candidates.push(fallbackNode);
        }
      }
      for (const candidate of candidates) {
        try {
          const s3Client = await buildS3Client(candidate);
          const res = await s3Client.fetch(
            `${candidate.endpoint}/${candidate.bucket}/${rawKey}`,
            { method: "DELETE" }
          );
          if (res.ok || res.status === 404) break;
        } catch {}
      }
    } catch {}
  }

  try {
    await sql`DELETE FROM cloud_files WHERE user_id = ${userId}::text`;
    await sql`DELETE FROM cloud_storage_usage WHERE user_id = ${userId}::text`;
  } catch (err) {
    console.error(
      "[storage] purge des lignes cloud impossible:",
      err instanceof Error ? err.message : err
    );
  }
}

/** Marge multipart (frontières, en-têtes) au-dessus de la taille du fichier. */
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

/**
 * Empreinte d'un jeton présenté comme clé API. La table ne contient plus le
 * secret : l'identité se résout par empreinte, jamais par comparaison au clair.
 */
async function hashApiKeyForLookup(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Lit le corps de la requête en FLUX, avec un plafond strict.
 *
 * `c.req.parseBody()` matérialisait tout le multipart avant que `file.size` ne
 * soit comparé : un client pouvait envoyer plusieurs gigaoctets et faire
 * allouer la mémoire avant le refus. Ici, le `Content-Length` est vérifié
 * d'abord (refus immédiat), puis la lecture s'arrête et annule le flux dès le
 * dépassement — il n'existe jamais de buffer au-delà de la limite.
 *
 * Renvoie `null` si le corps est absent, illisible ou trop gros.
 */
async function readRequestBodyWithCap(
  request: Request,
  maxBytes: number
): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length") || "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    return null;
  }
  const body = request.body;
  if (!body) {
    return null;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Analyse un multipart déjà borné en mémoire. `Response.formData()` est
 * utilisé à la place de `c.req.parseBody()` pour que la limite de lecture
 * s'applique AVANT le parsing.
 */
async function parseBoundedMultipart(
  request: Request,
  bytes: Uint8Array
): Promise<FormData | null> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return null;
  }
  try {
    return await new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: { "content-type": contentType },
    }).formData();
  } catch {
    return null;
  }
}

export function registerStorageRoutes(app: Hono) {
  // POST /upload-avatar & /v1/upload-avatar
  const handleUploadAvatar = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;

      const body = await c.req.parseBody();
      const file = body.avatar || body.file;

      if (!(file instanceof File) || file.size === 0) {
        return c.json({ error: "Fichier invalide ou non fourni." }, 400);
      }

      const MAX_AVATAR_SIZE = 10 * 1024 * 1024;
      if (file.size > MAX_AVATAR_SIZE) {
        return c.json({ error: "Image trop volumineuse (max 10 MB)." }, 413);
      }
      const arrayBuffer = await file.arrayBuffer();
      // Le type déclaré ne suffit pas : signature binaire vérifiée. Un avatar
      // ne peut être qu'une image raster, jamais un SVG ou du HTML déguisé.
      const decision = decidePublicUpload({
        bytes: new Uint8Array(arrayBuffer),
        declaredType: file.type,
        mode: "image",
      });
      if (!decision.ok) {
        return c.json(
          {
            error:
              "Format d'image non supporté (JPEG, PNG, WebP ou GIF requis).",
          },
          400
        );
      }

      const primaryNode = selectStorageNode(`avatar-${userId}`);
      // Extension dérivée du type VALIDÉ, jamais du nom fourni : un avatar
      // nommé `.html` ne doit pas produire une URL `.html`.
      const ext = extensionForMimeType(decision.contentType);
      const filename = `avatars/${userId}-${Date.now()}.${ext}`;

      const uploadResult = await uploadWithFallback(
        primaryNode,
        filename,
        arrayBuffer,
        {
          acl: "public-read",
          contentDisposition: decision.disposition,
          contentType: decision.contentType,
        }
      );

      if (!uploadResult.success) {
        // Ni `details` ni le corps S3 : le message amont nomme le bucket,
        // l'hôte et parfois la signature attendue. Le client reçoit un
        // `requestId`, la trace complète reste dans les journaux.
        return internalServerErrorJson(
          c,
          "upload-avatar (S3)",
          uploadResult.error,
          503
        );
      }

      const publicUrl = uploadResult.publicUrl;

      const sql = getDb();
      await sql`UPDATE users SET avatar_url = ${publicUrl} WHERE id = ${Number(userId)}`;
      try {
        await sql`
          INSERT INTO profiles (user_id, avatar_url)
          VALUES (${Number(userId)}, ${publicUrl})
          ON CONFLICT (user_id)
          DO UPDATE SET avatar_url = ${publicUrl}, updated_at = NOW()
        `;
      } catch {}

      c.header("X-Content-Type-Options", "nosniff");
      return c.json({ avatarUrl: publicUrl, success: true });
    } catch (err: any) {
      console.error("Upload Avatar Error:", err);
      return c.json({ error: "Erreur serveur lors de l'upload." }, 500);
    }
  };

  app.post("/upload-avatar", handleUploadAvatar);
  app.post("/v1/upload-avatar", handleUploadAvatar);
  app.post("/upload-avatar/", handleUploadAvatar);
  app.post("/v1/upload-avatar/", handleUploadAvatar);

  // POST /upload-file & /v1/upload-file (sécurisé: auth + taille bornée par
  // forfait + allowlist de types)
  const handleUploadFile = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }
      let payload: { sub?: string; tier?: string } | null = null;
      try {
        payload = await verifyToken(token);
      } catch {
        return c.json({ error: "Token invalide." }, 401);
      }

      // Le plafond dépend du forfait ACTUEL du compte, relu en base : un JWT
      // émis avant une rétrogradation ne conserve pas l'ancien privilège, et
      // le préfixe d'une clé API n'accorde jamais de forfait. Une base
      // illisible retombe sur un refus temporaire, jamais sur le forfait du
      // jeton.
      const userId = payload?.sub ? String(payload.sub) : "";
      let tier = "Free";
      try {
        const uploadSql = getDb();
        const userRows = await uploadSql`
          SELECT tier, is_blocked FROM users
          WHERE id::text = ${userId}::text
          LIMIT 1
        `;
        if (userRows.length === 0) {
          return c.json({ error: "Compte introuvable." }, 401);
        }
        if (userRows[0].is_blocked === true) {
          return c.json({ blocked: true, error: "Compte bloqué." }, 403);
        }
        tier = userRows[0].tier || "Free";
      } catch (error) {
        console.error("[upload] Forfait du compte indisponible:", error);
        return c.json({ error: "Service temporairement indisponible." }, 503);
      }
      const maxFileBytes = getTierMediaUploadLimitBytes(tier);

      // Refus AVANT tout buffering : `Content-Length` d'abord, puis lecture
      // bornée du flux. Rien ne s'accumule au-delà de la limite.
      const rawBytes = await readRequestBodyWithCap(
        c.req.raw,
        maxFileBytes + MULTIPART_OVERHEAD_BYTES
      );
      if (!rawBytes) {
        return c.json(
          {
            error: `Fichier trop volumineux (max ${formatQuotaBytes(
              maxFileBytes
            )} avec votre forfait).`,
          },
          413
        );
      }
      const form = await parseBoundedMultipart(c.req.raw, rawBytes);
      const file = form?.get("file");
      if (!(file instanceof File)) {
        return c.json({ error: "Fichier invalide ou non fourni." }, 400);
      }
      if (file.size > maxFileBytes) {
        return c.json(
          {
            error: `Fichier trop volumineux (max ${formatQuotaBytes(
              maxFileBytes
            )} avec votre forfait).`,
          },
          413
        );
      }
      if (file.size === 0) {
        return c.json({ error: "Fichier vide." }, 400);
      }

      // Quota de stockage vérifié AVANT l'upload : sans cela, un compte Free
      // pouvait empiler des fichiers publics hors quota, impossibles à
      // rattacher au compte (donc impossibles à supprimer pour le RGPD).
      const quotaSql = getDb();
      const usageRows = await quotaSql`
        SELECT bytes_used FROM cloud_storage_usage
        WHERE user_id = ${userId}::text LIMIT 1
      `.catch(() => []);
      const bytesUsed = Number(usageRows[0]?.bytes_used || 0);
      const bytesLimit = getTierStorageLimitBytes(tier);
      if (bytesUsed + file.size > bytesLimit) {
        return c.json(
          {
            bytes_limit: bytesLimit,
            bytes_used: bytesUsed,
            error: `Quota de stockage dépassé (${formatQuotaBytes(
              bytesUsed
            )} sur ${formatQuotaBytes(bytesLimit)} avec votre forfait).`,
            over_limit: true,
          },
          413
        );
      }

      // Type décidé par signature binaire, pour TOUS les formats : les images
      // comme les conteneurs audio/vidéo. text/html, SVG actif, scripts et
      // formats inconnus sont refusés. Les octets du FICHIER (et non le
      // multipart brut, qui commence par la frontière) sont l'arbitre.
      const fileBytes = new Uint8Array(await file.arrayBuffer());
      const decision = decidePublicUpload({
        bytes: fileBytes,
        declaredType: file.type,
        mode: "any",
      });
      if (!decision.ok) {
        return c.json({ error: decision.error }, 400);
      }

      // Clé opaque et non énumérable : ni horodatage, ni nom fourni par le
      // client. L'extension vient du type VALIDÉ, jamais du nom de fichier.
      const uniqueId = crypto.randomUUID();
      const extension = extensionForMimeType(decision.contentType);
      const filename = `uploads/${userId}/${uniqueId}.${extension}`;
      const arrayBuffer = fileBytes.buffer.slice(
        fileBytes.byteOffset,
        fileBytes.byteOffset + fileBytes.byteLength
      ) as ArrayBuffer;

      const primaryNode = selectStorageNode(`${userId}-${uniqueId}`);

      const uploadResult = await uploadWithFallback(
        primaryNode,
        filename,
        arrayBuffer,
        {
          acl: "public-read",
          contentDisposition: decision.disposition,
          contentType: decision.contentType,
        }
      );

      if (!uploadResult.success) {
        return internalServerErrorJson(
          c,
          "upload-file (S3)",
          uploadResult.error,
          503
        );
      }

      const publicUrl = uploadResult.publicUrl;
      const activeNode = uploadResult.activeNode;
      const storedKey = `node-${activeNode.id}:${activeNode.bucket}:${filename}`;
      const originalName = file.name
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 200);

      // Rattachement au compte + décompte atomique : le fichier n'est plus un
      // orphelin public, il est supprimable et son volume est imputé.
      try {
        await quotaSql`
          INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
          VALUES (${userId}::text, ${`${uniqueId}.${extension}`}, ${originalName}, ${storedKey}, ${publicUrl}, ${file.size}, ${decision.contentType})
        `;
        await quotaSql`
          INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
          VALUES (${userId}::text, ${file.size}, 1, NOW())
          ON CONFLICT (user_id)
          DO UPDATE SET
            bytes_used  = cloud_storage_usage.bytes_used + ${file.size},
            files_count = cloud_storage_usage.files_count + 1,
            updated_at  = NOW()
        `;
      } catch (error) {
        // L'objet est déjà écrit : ne pas le présenter comme un succès sans
        // traçabilité. Le client peut réessayer, l'objet restant adressable.
        console.error("[upload] Enregistrement du fichier impossible:", error);
        return c.json(
          { error: "Fichier enregistré partiellement. Réessayez." },
          503
        );
      }

      c.header("X-Content-Type-Options", "nosniff");
      return c.json({
        contentType: decision.contentType,
        pathname: filename,
        url: publicUrl,
      });
    } catch (err: any) {
      console.error("Upload File S3 Error:", err);
      return c.json({ error: "Erreur serveur lors de l'upload S3." }, 500);
    }
  };

  app.post("/upload-file", handleUploadFile);
  app.post("/v1/upload-file", handleUploadFile);
  app.post("/upload-file/", handleUploadFile);
  app.post("/v1/upload-file/", handleUploadFile);

  // ─────────────────────────────────────────────
  // GET /cloud/storage — Consommation actuelle de stockage
  // ─────────────────────────────────────────────
  const handleGetStorage = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      let userId = c.get("userId");
      let userPlan = c.get("userPlan") || "Free";

      if (token) {
        try {
          const payload = await verifyToken(token);
          userId = (payload.sub as string) || userId;
          userPlan = (payload.tier as string) || userPlan;
        } catch {}
      }

      const sql = getDb();

      // Résolution du user_id réel via mprojects_api_keys si clé API transmise
      if (token) {
        try {
          const apiKeyHash = await hashApiKeyForLookup(token);
          const keyRows = await sql`
            SELECT u.id::text AS canonical_id, u.tier
            FROM mprojects_api_keys k
            JOIN users u ON k.user_id = u.id::text
            WHERE k.api_key = ${apiKeyHash}::text
            LIMIT 1
          `;
          if (keyRows.length > 0 && keyRows[0].canonical_id) {
            userId = keyRows[0].canonical_id;
            userPlan = keyRows[0].tier || userPlan;
          }
        } catch {}
      }

      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const [userRes, usageRes] = await Promise.all([
        sql`SELECT tier FROM users WHERE id::text = ${userId}::text LIMIT 1`,
        sql`
          SELECT COALESCE(SUM(bytes_used::numeric), 0) as bytes_used, COALESCE(SUM(files_count::numeric), 0) as files_count
          FROM cloud_storage_usage
          WHERE user_id = ${userId}::text
          LIMIT 1
        `.catch(() => []),
      ]);

      // Forfait actuel du compte uniquement (pas de privilège de préfixe).
      const rawTier2 = userRes[0]?.tier || userPlan || "Free";
      const tier = String(rawTier2).trim();
      const bytesUsed = Number(usageRes[0]?.bytes_used || 0);
      const filesCount = Number(usageRes[0]?.files_count || 0);
      const bytesLimit = getTierStorageLimitBytes(tier);
      const percentUsed =
        bytesLimit > 0 ? Math.min(100, (bytesUsed / bytesLimit) * 100) : 0;

      return c.json({
        bytes_limit: bytesLimit,
        bytes_used: bytesUsed,
        files_count: filesCount,
        over_limit: bytesUsed >= bytesLimit,
        percent_used: Math.round(percentUsed * 100) / 100,
        tier,
      });
    } catch (err: any) {
      console.error("Cloud Storage Error:", err);
      return c.json({ error: "Erreur serveur." }, 500);
    }
  };

  app.get("/cloud/storage", handleGetStorage);
  app.get("/v1/cloud/storage", handleGetStorage);
  app.get("/storage", handleGetStorage);
  app.get("/v1/storage", handleGetStorage);

  // ─────────────────────────────────────────────
  // GET /cloud/files — Liste des fichiers de l'utilisateur
  // ─────────────────────────────────────────────
  const handleGetFiles = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      let userId = c.get("userId");

      if (token) {
        try {
          const payload = await verifyToken(token);
          userId = (payload.sub as string) || userId;
        } catch {}
      }

      const sql = getDb();

      // Résolution du user_id réel via mprojects_api_keys si clé API transmise
      if (token) {
        try {
          const apiKeyHash = await hashApiKeyForLookup(token);
          const keyRows = await sql`
            SELECT u.id::text AS canonical_id
            FROM mprojects_api_keys k
            JOIN users u ON k.user_id = u.id::text
            WHERE k.api_key = ${apiKeyHash}::text
            LIMIT 1
          `;
          if (keyRows.length > 0 && keyRows[0].canonical_id) {
            userId = keyRows[0].canonical_id;
          }
        } catch {}
      }

      if (!userId) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const files = await sql`
        SELECT id, filename, original_name, url, size_bytes, mime_type, uploaded_at
        FROM cloud_files
        WHERE user_id = ${userId}::text
        ORDER BY uploaded_at DESC
        LIMIT 200
      `.catch(() => []);

      return c.json({ files, success: true });
    } catch (err: any) {
      console.error("Cloud Files Error:", err);
      return c.json({ error: "Erreur serveur." }, 500);
    }
  };

  app.get("/cloud/files", handleGetFiles);
  app.get("/v1/cloud/files", handleGetFiles);
  app.get("/files", handleGetFiles);
  app.get("/v1/files", handleGetFiles);

  // POST /cloud/upload & /v1/cloud/upload — Upload d'un fichier vers Z1 Storage avec fallback multi-buckets + mise à jour quota
  const handleCloudUpload = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;
      const sql = getDb();

      // Lire le fichier
      const body = await c.req.parseBody();
      const file = body.file;
      if (!(file instanceof File)) {
        return c.json({ error: "Fichier invalide ou non fourni." }, 400);
      }

      const fileSize = file.size;
      if (fileSize === 0) {
        return c.json({ error: "Le fichier est vide." }, 400);
      }
      const MAX_FILE_SIZE = 10 * 1024 * 1024;
      if (fileSize > MAX_FILE_SIZE) {
        return c.json({ error: "Fichier trop volumineux (max 10 MB)." }, 413);
      }
      // Le type est décidé après lecture (signature des images) et avant
      // l'upload : voir `decidePublicUpload` plus bas.

      // Vérifier le quota AVANT d'uploader
      const [userRes, usageRes] = await Promise.all([
        sql`SELECT tier FROM users WHERE id::text = ${userId}::text LIMIT 1`,
        sql`SELECT bytes_used FROM cloud_storage_usage WHERE user_id = ${userId}::text LIMIT 1`,
      ]);

      const rawTier = userRes[0]?.tier || "Free";
      const tier = String(rawTier).trim();
      const bytesUsed = Number(usageRes[0]?.bytes_used || 0);
      const bytesLimit = getTierStorageLimitBytes(tier);

      if (bytesUsed + fileSize > bytesLimit) {
        return c.json(
          {
            bytes_limit: bytesLimit,
            bytes_used: bytesUsed,
            error: `Quota de stockage dépassé. Vous utilisez ${formatQuotaBytes(bytesUsed)} sur ${formatQuotaBytes(
              bytesLimit
            )} (tier ${tier}).`,
            over_limit: true,
          },
          413
        );
      }

      // Générer une clé unique
      const ext =
        file.name
          .split(".")
          .pop()
          ?.replace(/[^a-zA-Z0-9]/g, "") || "bin";
      const uniqueId = crypto.randomUUID();
      const fileKey = `cloud/${userId}/${uniqueId}.${ext}`;
      const cleanOriginal = file.name;
      const cleanFilename = `${uniqueId}.${ext}`;

      // Sélectionner un nœud de stockage dans le pool à 10 buckets
      const primaryNode = selectStorageNode(`${userId}-${uniqueId}`);
      const arrayBuffer = await file.arrayBuffer();

      const decision = decidePublicUpload({
        bytes: new Uint8Array(arrayBuffer),
        declaredType: file.type,
        mode: "any",
      });
      if (!decision.ok) {
        return c.json({ error: decision.error }, 400);
      }

      // Upload avec bascule automatique (fallback) sur les autres buckets du pool Z1 Storage
      const uploadResult = await uploadWithFallback(
        primaryNode,
        fileKey,
        arrayBuffer,
        {
          acl: "public-read",
          contentDisposition: decision.disposition,
          contentType: decision.contentType,
        }
      );

      if (!uploadResult.success) {
        console.error(
          "Z1 Storage Upload Error (fallback épuisé):",
          uploadResult.error
        );
        return c.json(
          {
            error:
              "Erreur lors de l'upload vers le stockage (tous les buckets en échec).",
          },
          500
        );
      }

      const activeNode = uploadResult.activeNode;
      const storedKey = `node-${activeNode.id}:${activeNode.bucket}:${fileKey}`;
      const publicUrl = uploadResult.publicUrl;
      const mimeType = decision.contentType;

      // Insérer dans cloud_files
      const inserted = await sql`
        INSERT INTO cloud_files (user_id, filename, original_name, r2_key, url, size_bytes, mime_type)
        VALUES (${userId}::text, ${cleanFilename}, ${cleanOriginal}, ${storedKey}, ${publicUrl}, ${fileSize}, ${mimeType})
        RETURNING id, filename, original_name, url, size_bytes, mime_type, uploaded_at
      `;

      // Upsert cloud_storage_usage
      await sql`
        INSERT INTO cloud_storage_usage (user_id, bytes_used, files_count, updated_at)
        VALUES (${userId}::text, ${fileSize}, 1, NOW())
        ON CONFLICT (user_id)
        DO UPDATE SET
          bytes_used   = cloud_storage_usage.bytes_used + ${fileSize},
          files_count  = cloud_storage_usage.files_count + 1,
          updated_at   = NOW()
      `;

      const newBytesUsed = bytesUsed + fileSize;
      const percentUsed =
        Math.round((newBytesUsed / bytesLimit) * 10_000) / 100;

      c.header("X-Content-Type-Options", "nosniff");
      return c.json({
        file: inserted[0],
        percent_used: percentUsed,
        storage: {
          bytes_limit: bytesLimit,
          bytes_used: newBytesUsed,
          over_limit: newBytesUsed >= bytesLimit,
          percent_used: percentUsed,
          tier,
        },
        success: true,
      });
    } catch (err: any) {
      console.error("Cloud Upload Error:", err);
      return c.json({ error: "Erreur serveur lors de l'upload Cloud." }, 500);
    }
  };

  app.post("/cloud/upload", handleCloudUpload);
  app.post("/v1/cloud/upload", handleCloudUpload);
  app.post("/cloud/upload/", handleCloudUpload);
  app.post("/v1/cloud/upload/", handleCloudUpload);

  // DELETE /cloud/files/:id & /v1/cloud/files/:id — Suppression définitive d'un fichier
  const handleDeleteFile = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) {
        return c.json({ error: "Non authentifié." }, 401);
      }

      const payload = await verifyToken(token);
      const userId = payload.sub as string;
      const fileId = c.req.param("id");
      if (!isCloudFileId(fileId)) {
        return c.json({ error: "Identifiant de fichier invalide." }, 400);
      }
      const sql = getDb();

      // Récupérer le fichier (vérification propriété)
      const fileRes = await sql`
        SELECT id, r2_key, url, size_bytes
        FROM cloud_files
        WHERE id = ${fileId}::uuid AND user_id = ${userId}::text
        LIMIT 1
      `;

      if (fileRes.length === 0) {
        return c.json({ error: "Fichier introuvable ou accès refusé." }, 404);
      }

      const { r2_key, url, size_bytes } = fileRes[0];

      // Suppression distante AVANT toute écriture locale. Un objet déjà absent
      // (404/204) est un succès idempotent ; une erreur S3/403/503/réseau
      // laisse la ligne `cloud_files` en place : elle sert d'état durable de
      // reprise, et aucune place de quota n'est libérée à tort.
      const { node, rawKey } = findStorageNodeForRecord(r2_key, url);
      const candidates = [node];
      if (!r2_key?.startsWith("node-")) {
        for (const fallbackNode of getFallbackNodes(node).slice(1)) {
          candidates.push(fallbackNode);
        }
      }

      let remoteDeleted = false;
      let lastFailure = "inconnue";
      for (const candidate of candidates) {
        try {
          const s3Client = await buildS3Client(candidate);
          const deleteUrl = `${candidate.endpoint}/${candidate.bucket}/${rawKey}`;
          const delRes = await s3Client.fetch(deleteUrl, { method: "DELETE" });
          if (delRes.ok || delRes.status === 404) {
            remoteDeleted = true;
            break;
          }
          lastFailure = `HTTP ${delRes.status}`;
        } catch (s3Err: any) {
          lastFailure = s3Err?.message || "erreur réseau";
        }
      }

      if (!remoteDeleted) {
        console.error(
          `[storage] Suppression distante impossible pour ${fileId}: ${lastFailure}`
        );
        return c.json(
          {
            error:
              "La suppression du fichier distant a échoué. Le fichier est conservé et peut être supprimé à nouveau.",
            retryable: true,
            success: false,
          },
          502
        );
      }

      // Suppression de la référence et décrément du quota dans LA MÊME
      // instruction : le DELETE ne rend une ligne qu'une fois, donc deux
      // requêtes concurrentes ne peuvent pas décrémenter deux fois.
      await sql`
        WITH removed AS (
          DELETE FROM cloud_files
          WHERE id = ${fileId}::uuid AND user_id = ${userId}::text
          RETURNING size_bytes
        )
        UPDATE cloud_storage_usage
        SET
          bytes_used  = GREATEST(0, bytes_used - COALESCE((SELECT size_bytes FROM removed), ${size_bytes}, 0)),
          files_count = GREATEST(0, files_count - 1),
          updated_at  = NOW()
        WHERE user_id = ${userId}::text
          AND EXISTS (SELECT 1 FROM removed)
      `;

      return c.json({ id: fileId, success: true });
    } catch (err: any) {
      console.error("Cloud Delete Error:", err);
      return c.json({ error: "Erreur serveur lors de la suppression." }, 500);
    }
  };

  app.delete("/cloud/files/:id", handleDeleteFile);
  app.delete("/v1/cloud/files/:id", handleDeleteFile);
}
