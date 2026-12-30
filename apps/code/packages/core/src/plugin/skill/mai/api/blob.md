# blob

## GET /api/experimental/blob (expérimental)

List stored blobs newest first, one session's or every blob, or those whose mime type starts with a prefix. Use cursor.next or cursor.previous to move through the pages.

Paramètres :

- `sessionID?: string` Only blobs made in this session.
- `mime?: string` Only blobs whose mime type starts with this, matched case-sensitively: video/ for every video, image/png for PNGs.
- `limit?: string` Maximum number of blobs to return. Defaults to 50.
- `cursor?: string` Opaque cursor from a previous page's cursor.next or cursor.previous. It carries that page's filter, so sessionID and mime are ignored.

Renvoie : `Blob.ListResponse`

## POST /api/experimental/blob (expérimental)

Store the raw request body as a new blob. Its type is read from its first bytes, falling back to the request's content-type; an image's or video's size and a video's length are read from its headers.

Paramètres :

- `name?: string` A display name, such as the file name.
- `sessionID?: string` The session the blob belongs with. A label only: deleting the session keeps the blob.

Renvoie : `{ data: Blob.Info }`

## GET /api/experimental/blob/{blobID} (expérimental)

Read a stored blob's info. Its bytes are at /content.

Paramètres :

- `blobID: string` A stored blob, such as a generated video or an uploaded image

Renvoie : `{ data: Blob.Info }`

## PATCH /api/experimental/blob/{blobID} (expérimental)

Change a blob's name or metadata. Its bytes, and what was read from them, never change.

Paramètres :

- `blobID: string` A stored blob, such as a generated video or an uploaded image

Corps :

- `name?: string`
- `metadata?: Record<string, unknown>` Replaces the blob's metadata. At most 100 KB as JSON.

Renvoie : `{ data: Blob.Info }`

## DELETE /api/experimental/blob/{blobID} (expérimental)

Delete a blob and its bytes. Returns 409 if it is still referenced by a session.

Paramètres :

- `blobID: string` A stored blob, such as a generated video or an uploaded image

Renvoie : rien

## GET /api/experimental/blob/{blobID}/content (expérimental)

Stream a stored blob's bytes, such as a generated video, with single byte Range, ETag and 304 Not Modified support.

Paramètres :

- `blobID: string` A stored blob, such as a generated video or an uploaded image

Renvoie : application/octet-stream

## Types

- `Blob.Audio`: `{ type: "audio"; id: string; sessionID?: string; mime: string; bytes: number; name?: string; metadata?: Record<string, unknown>; time: { created, updated }; durationMs?: number }`
- `Blob.File`: `{ type: "file"; id: string; sessionID?: string; mime: string; bytes: number; name?: string; metadata?: Record<string, unknown>; time: { created, updated } }`
- `Blob.Image`: `{ type: "image"; id: string; sessionID?: string; mime: string; bytes: number; name?: string; metadata?: Record<string, unknown>; time: { created, updated }; size?: Blob.Size }`
- `Blob.Info`: `Blob.Image | Blob.Video | Blob.Audio | Blob.File`
- `Blob.ListResponse`: `{ data: Blob.Info[]; cursor: { previous, next } }`
- `Blob.Size`: `{ width: number; height: number }` Display size in pixels, rotation applied, read from the bytes when stored
- `Blob.Video`: `{ type: "video"; id: string; sessionID?: string; mime: string; bytes: number; name?: string; metadata?: Record<string, unknown>; time: { created, updated }; size?: Blob.Size; durationMs?: number }`
