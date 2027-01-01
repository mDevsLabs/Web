// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
import type { Hono } from "hono";
import {
  extractToken,
  getDb,
  getTierMediaUploadLimitBytes,
  getTierStorageLimitBytes,
  verifyToken,
} from "../config";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";
import { decidePublicUpload, extensionForMimeType } from "../upload-policy";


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
    process.env["S3_ACCESS_KEY_ID"] || process.env["Z1_ACCESS_KEY_ID"] || "";
  const baseSecretKey =
    process.env["S3_SECRET_ACCESS_KEY"] ||
    process.env["Z1_SECRET_ACCESS_KEY"] ||
    "";
  const baseRawEndpoint =
    process.env["S3_ENDPOINT"] ||
    process.env["Z1_ENDPOINT"] ||
    "https://s3.z1storage.com";
  const baseEndpoint = cleanUrl(baseRawEndpoint);
  const baseRegion =
    process.env["S3_REGION"] || process.env["Z1_REGION"] || "auto";
  const baseBucket =
    process.env["S3_BUCKET"] || process.env["Z1_BUCKET"] || "mai-storage-1";
  const basePublicUrl =
    process.env["S3_PUBLIC_URL"] || process.env["Z1_PUBLIC_URL"];

  // 1. Détection des configurations individuelles S3_BUCKET_1..10 / S3_ACCESS_KEY_ID_1..10 (ou Z1_*)
  // (plus S3_BUCKET / Z1_BUCKET en position 1 si explicitement défini).
  for (let i = 1; i <= TOTAL_STORAGE_NODES_COUNT; i++) {
    const explicitBucket =
      process.env[`S3_BUCKET_${i}`] ||
      process.env[`S3_BUCKET${i}`] ||
      process.env[`Z1_BUCKET_${i}`] ||
      process.env[`Z1_BUCKET${i}`] ||
      (i === 1 ? process.env["S3_BUCKET"] || process.env["Z1_BUCKET"] : "");
    const explicitAccessKey =
      process.env[`S3_ACCESS_KEY_ID_${i}`] ||
      process.env[`S3_ACCESS_KEY_ID${i}`] ||
      process.env[`Z1_ACCESS_KEY_ID_${i}`] ||
      process.env[`Z1_ACCESS_KEY_ID${i}`];
    const explicitSecretKey =
      process.env[`S3_SECRET_ACCESS_KEY_${i}`] ||
      process.env[`S3_SECRET_ACCESS_KEY${i}`] ||
      process.env[`Z1_SECRET_ACCESS_KEY_${i}`] ||
      process.env[`Z1_SECRET_ACCESS_KEY${i}`];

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
      process.env[`S3_ENDPOINT_${i}`] ||
      process.env[`S3_ENDPOINT${i}`] ||
      process.env[`Z1_ENDPOINT_${i}`] ||
      process.env[`Z1_ENDPOINT${i}`] ||
      baseEndpoint;
    const endpoint = cleanUrl(rawEndpoint);
    const region =
      process.env[`S3_REGION_${i}`] ||
      process.env[`S3_REGION${i}`] ||
      process.env[`Z1_REGION_${i}`] ||
      process.env[`Z1_REGION${i}`] ||
      baseRegion;
    const rawPublicUrl =
      process.env[`S3_PUBLIC_URL_${i}`] ||
      process.env[`S3_PUBLIC_URL${i}`] ||
      process.env[`Z1_PUBLIC_URL_${i}`] ||
      process.env[`Z1_PUBLIC_URL${i}`];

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
      process.env["S3_BUCKETS"] || process.env["Z1_BUCKETS"];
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

  // 3. Repli explicite (Z1_FALLBACK_BUCKETS / S3_FALLBACK_BUCKETS), ou nœud 1
  // unique si seules les clés globales S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY
  // sont présentes : on n'invente jamais de buckets fantômes 6..10 lorsque
  // l'environnement n'en déclare que 5.
  const fallbackEnvList = (
    process.env["Z1_FALLBACK_BUCKETS"] ||
    process.env["S3_FALLBACK_BUCKETS"] ||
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
        process.env[`S3_ACCESS_KEY_ID_${i}`] ||
        process.env[`S3_ACCESS_KEY_ID${i}`] ||
        process.env[`Z1_ACCESS_KEY_ID_${i}`] ||
        process.env[`Z1_ACCESS_KEY_ID${i}`] ||
        baseAccessKey;
      const secretAccessKey =
        process.env[`S3_SECRET_ACCESS_KEY_${i}`] ||
        process.env[`S3_SECRET_ACCESS_KEY${i}`] ||
        process.env[`Z1_SECRET_ACCESS_KEY_${i}`] ||
        process.env[`Z1_SECRET_ACCESS_KEY${i}`] ||
        baseSecretKey;
      if (!bucket || !accessKeyId || !secretAccessKey) {
        continue;
      }
      const endpoint = cleanUrl(
        process.env[`S3_ENDPOINT_${i}`] ||
          process.env[`S3_ENDPOINT${i}`] ||
          process.env[`Z1_ENDPOINT_${i}`] ||
          process.env[`Z1_ENDPOINT${i}`] ||
          baseEndpoint
      );
      const region =
        process.env[`S3_REGION_${i}`] ||
        process.env[`S3_REGION${i}`] ||
        process.env[`Z1_REGION_${i}`] ||
        process.env[`Z1_REGION${i}`] ||
        baseRegion;
      const rawPublicUrl =
        process.env[`S3_PUBLIC_URL_${i}`] ||
        process.env[`S3_PUBLIC_URL${i}`] ||
        process.env[`Z1_PUBLIC_URL_${i}`] ||
        process.env[`Z1_PUBLIC_URL${i}`];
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

/**
 * Normalise le corps d'un PUT S3 en octets contigus pour disposer de sa taille
 * exacte. Next.js (`patch-fetch`) reconstruit tout `Request` passé à `fetch`
 * en lisant son `ReadableStream`, ce qui fait disparaître `Content-Length`
 * au profit de `Transfer-Encoding: chunked` et provoque un HTTP 411
 * (`MissingContentLength`) sur Z1 Storage (Ceph RadosGW).
 */
export async function normalizePutBody(body: unknown): Promise<Uint8Array<ArrayBuffer>> {
  if (body instanceof Uint8Array) {
    // Copie adossée à un ArrayBuffer : le type de `fetch` exige cette garantie,
    // qu'un `Uint8Array` reçu en entrée (possiblement sur mémoire partagée)
    // n'offre pas.
    return new Uint8Array(body);
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  if (ArrayBuffer.isView(body)) {
    return Uint8Array.from(
      new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
    );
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
 *
 * `acl` reste optionnel : son absence conserve l'ACL privée du bucket. Les
 * médias réellement publics (avatars, images générées) passent explicitement
 * `acl: "public-read"`.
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
      };
      // ACL explicite uniquement. Sans `acl`, l'objet hérite de l'ACL par défaut
      // du bucket (privée) : les documents privés ne doivent pas devenir
      // lisibles par URL simplement parce qu'un appelant a oublié l'option.
      if (options.acl) {
        headers["x-amz-acl"] = options.acl;
      }
      if (options.contentDisposition) {
        headers["Content-Disposition"] = options.contentDisposition;
      }
      // Signature sans exécuter `s3Client.fetch(Request)` : on passe l'URL et
      // le `Uint8Array` brut à `fetch` avec `Content-Length` explicite pour
      // éviter que `patch-fetch` ne convertisse le corps en flux chunked.
      const signed = await s3Client.sign(uploadUrl, {
        body: payload,
        headers,
        method: "PUT",
      });
      const res = await fetch(signed.url, {
        body: payload,
        cache: "no-store",
        headers: signed.headers,
        method: "PUT",
        signal: AbortSignal.timeout(30_000),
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
  const { AwsClient } = await import("aws4fetch");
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

export const GIB = 1024 * 1024 * 1024;

/** Formate un volume de quota: en Go au-delà de 1 GiB, sinon en Mo. */
export function formatQuotaBytes(bytes: number): string {
  if (bytes >= GIB) {
    return `${(Math.round((bytes / GIB) * 10) / 10).toString().replace(".", ",")} Go`;
  }
  return `${Math.round(bytes / (1024 * 1024))} Mo`;
}

/** Marge multipart (frontières, en-têtes) au-dessus de la taille du fichier. */
export const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

/**
 * Empreinte d'un jeton présenté comme clé API. La table ne contient plus le
 * secret : l'identité se résout par empreinte, jamais par comparaison au clair.
 */
export async function hashApiKeyForLookup(token: string): Promise<string> {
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
export async function readRequestBodyWithCap(
  request: Request,
  maxBytes: number
): Promise<Uint8Array<ArrayBuffer> | null> {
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
export async function parseBoundedMultipart(
  request: Request,
  bytes: Uint8Array<ArrayBuffer>
): Promise<FormData | null> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return null;
  }
  try {
    return await new Response(bytes, {
      headers: { "content-type": contentType },
    }).formData();
  } catch {
    return null;
  }
}

