// @ts-nocheck
import { extractToken, verifyToken } from "./config";
import { backfillBookConversations } from "./vibe-books-conversations";

/** Limite de Livres possédés par compte (les Livres rejoints ne comptent pas). */
export const MAX_BOOKS_PER_USER = 5;

/** Alphabet sans caractères ambigus (pas de I, L, O, 0, 1). */
export const BOOK_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const BOOK_CODE_LENGTH = 8;

export function makeBookCode(): string {
  const bytes = new Uint8Array(BOOK_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < BOOK_CODE_LENGTH; i++) {
    code += BOOK_CODE_ALPHABET[bytes[i] % BOOK_CODE_ALPHABET.length];
  }
  return code;
}

/** Normalise un code brut ou une URL de partage (« .../books/join/CODE »). */
export function normalizeBookCode(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const segment = text.includes("/")
    ? text.split(/[/?#]/).filter(Boolean).pop() || ""
    : text;
  return segment
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

let booksSchemaReady = false;
export async function ensureBooksTables(sql: any) {
  if (booksSchemaReady) return;
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS vibe_books (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL,
        title VARCHAR(60) NOT NULL,
        icon VARCHAR(40) NOT NULL DEFAULT 'BookHeart',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS vibe_book_items (
        book_id UUID NOT NULL REFERENCES vibe_books(id) ON DELETE CASCADE,
        post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        added_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (book_id, post_id)
      )
    `;
    // Collaboration : code de partage + attribution des Vibe ajoutées
    await sql`ALTER TABLE vibe_books ADD COLUMN IF NOT EXISTS join_code VARCHAR(12)`;
    await sql`ALTER TABLE vibe_books ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_vibe_books_join_code ON vibe_books(join_code) WHERE join_code IS NOT NULL`;
    // Livres publics (lecture seule par tous) + références de livres dans les posts
    await sql`ALTER TABLE vibe_books ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT FALSE`;
    await sql`
      CREATE TABLE IF NOT EXISTS post_book_refs (
        post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        book_id UUID NOT NULL REFERENCES vibe_books(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (post_id, book_id)
      )
    `.catch(() => {});
    await sql`CREATE INDEX IF NOT EXISTS idx_post_book_refs_book ON post_book_refs(book_id)`.catch(
      () => {}
    );
    await sql`
      CREATE TABLE IF NOT EXISTS vibe_book_members (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id UUID NOT NULL REFERENCES vibe_books(id) ON DELETE CASCADE,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(20) DEFAULT 'member',
        joined_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (book_id, user_id)
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_book_members_book ON vibe_book_members(book_id)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_book_members_user ON vibe_book_members(user_id)`;
    await sql`ALTER TABLE vibe_book_items ADD COLUMN IF NOT EXISTS added_by BIGINT`;
    // Épingles de contenu (max 3 par Livre) + discussion du Livre
    await sql`ALTER TABLE vibe_book_items ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT FALSE`.catch(
      () => {}
    );
    await sql`ALTER TABLE vibe_book_items ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ`.catch(
      () => {}
    );
    await sql`ALTER TABLE vibe_book_items ADD COLUMN IF NOT EXISTS pinned_by BIGINT`.catch(
      () => {}
    );
    await sql`
      CREATE TABLE IF NOT EXISTS vibe_book_comments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id UUID NOT NULL REFERENCES vibe_books(id) ON DELETE CASCADE,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `.catch(() => {});
    await sql`CREATE INDEX IF NOT EXISTS idx_book_comments_book ON vibe_book_comments(book_id, created_at DESC)`.catch(
      () => {}
    );
    // Discussion : réponses citées + réactions emoji (migration 024)
    await sql`ALTER TABLE vibe_book_comments ADD COLUMN IF NOT EXISTS reply_to_id UUID REFERENCES vibe_book_comments(id) ON DELETE SET NULL`.catch(
      () => {}
    );
    await sql`
      CREATE TABLE IF NOT EXISTS vibe_book_comment_reactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        comment_id UUID NOT NULL REFERENCES vibe_book_comments(id) ON DELETE CASCADE,
        user_id BIGINT NOT NULL,
        emoji TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (comment_id, user_id, emoji)
      )
    `.catch(() => {});
    await sql`CREATE INDEX IF NOT EXISTS idx_book_comment_reactions_comment ON vibe_book_comment_reactions(comment_id)`.catch(
      () => {}
    );
    // Rétro-compat : inscrire les créateurs existants comme membres propriétaires
    await sql`
      INSERT INTO vibe_book_members (book_id, user_id, role)
      SELECT b.id, b.user_id, 'owner' FROM vibe_books b
      WHERE NOT EXISTS (SELECT 1 FROM vibe_book_members m WHERE m.book_id = b.id AND m.user_id = b.user_id)
    `.catch(() => {});
    // Rétro-compat : doter les Livres existants d'un code de partage
    const missing =
      await sql`SELECT id FROM vibe_books WHERE join_code IS NULL LIMIT 500`.catch(
        () => []
      );
    for (const row of missing) {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          await sql`UPDATE vibe_books SET join_code = ${makeBookCode()} WHERE id = ${row.id}::uuid AND join_code IS NULL`;
          break;
        } catch {
          // collision de code : nouvelle tentative
        }
      }
    }
    // Conversation Messages de chaque Livre (création + rattachement des membres)
    await backfillBookConversations(sql).catch(() => {});
    booksSchemaReady = true;
  } catch (err) {
    console.error("[vibe-books] ensure tables error:", err);
  }
}

export async function getAuthUserId(c: any): Promise<number | null> {
  try {
    const token = extractToken(c.req.raw);
    if (!token) return null;
    const payload = await verifyToken(token);
    const userId = Number(
      payload.sub || (payload as any).id || (payload as any).userId
    );
    return userId && !Number.isNaN(userId) ? userId : null;
  } catch {
    return null;
  }
}

/** Clause d'appartenance : propriétaire OU membre inscrit. */
export const bookAccessClause = (sql: any, userId: number) =>
  sql`
  (b.user_id = ${userId} OR EXISTS (SELECT 1 FROM vibe_book_members m WHERE m.book_id = b.id AND m.user_id = ${userId}))
`;

export async function fetchBookMembers(sql: any, bookId: string) {
  return await sql`
    SELECT m.user_id, m.role, m.joined_at, u.username, pr.display_name, pr.avatar_url
    FROM vibe_book_members m
    JOIN users u ON u.id = m.user_id
    LEFT JOIN profiles pr ON pr.user_id = m.user_id
    WHERE m.book_id = ${bookId}::uuid
    ORDER BY (m.role = 'owner') DESC, m.joined_at ASC
    LIMIT 100
  `;
}
