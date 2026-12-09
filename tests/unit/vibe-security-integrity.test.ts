import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

type UserRow = {
  id: number;
  username: string;
  tier: string;
  is_verified: boolean;
  avatar_url?: string | null;
};

type PostRow = {
  id: string;
  author_id: number;
  content: string;
  format: string;
  visibility: "public" | "followers" | "circle" | "private";
  status: "published" | "scheduled" | "draft" | "deleted";
  scheduled_at: string | null;
  quoted_post_id: string | null;
  likes_count: number;
  reposts_count: number;
  replies_count: number;
  bookmarks_count: number;
  views_count: number;
  published_at: string;
  created_via: string;
  ai_generated: boolean;
};

type MediaRow = {
  post_id: string;
  url: string;
  media_type: string;
  alt_text: string | null;
};

type DmConvRow = {
  id: string;
  participant_one_id: number;
  participant_two_id: number | null;
  is_group: boolean;
  group_name: string | null;
  group_avatar_url: string | null;
  created_by: number | null;
  book_id: string | null;
  last_message_preview: string | null;
  last_message_at: string;
};

type DmGroupMemberRow = {
  conversation_id: string;
  user_id: number;
  role: string;
  joined_at: string;
};

type DirectMessageRow = {
  id: string;
  conversation_id: string;
  sender_id: number;
  recipient_id: number | null;
  content: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
  status?: string | null;
  reply_to_id?: string | null;
};

type DmConvMetaRow = {
  user_id: number;
  partner_id: number;
  custom_name: string | null;
  deleted_before: string | null;
};

type MaiConversationRow = {
  id: string;
  user_id: number;
  title: string;
  model_id: string | null;
  system_prompt: string | null;
};

type MaiMessageRow = {
  id: string;
  conversation_id: string;
  sender_role: string;
  content: string;
  tool_calls: unknown;
  created_at: string;
};

type FakeDbState = {
  users: UserRow[];
  posts: PostRow[];
  media_assets: MediaRow[];
  follows: Array<{ follower_id: number; following_id: number }>;
  circle_members: Array<{ user_id: number; member_user_id: number }>;
  blocked_users: Array<{ user_id: number; blocked_user_id: number }>;
  post_polls: Array<{
    id: string;
    post_id: string;
    question: string;
    ends_at: string;
    total_votes: number;
  }>;
  post_poll_options: Array<{
    id: string;
    poll_id: string;
    label: string;
    votes_count: number;
    position: number;
  }>;
  post_poll_votes: Array<{
    poll_id: string;
    user_id: number;
    option_id: string;
  }>;
  post_interactions: Array<{
    id: string;
    user_id: number;
    post_id: string;
    interaction_type: string;
  }>;
  bookmarks: Array<{ id: string; user_id: number; post_id: string }>;
  post_views: Array<{ user_id: number | null; post_id: string }>;
  comments: Array<{
    id: string;
    post_id: string;
    author_id: number;
    content: string;
  }>;
  notifications: Array<{
    recipient_id: number;
    actor_id: number;
    type: string;
    post_id?: string;
  }>;
  dm_conversations: DmConvRow[];
  dm_group_members: DmGroupMemberRow[];
  direct_messages: DirectMessageRow[];
  dm_conv_meta: DmConvMetaRow[];
  dm_hidden_messages: Array<{ user_id: number; message_id: string }>;
  dm_reactions: Array<{ message_id: string; user_id: number; emoji: string }>;
  mai_conversations: MaiConversationRow[];
  mai_messages: MaiMessageRow[];
};

function createEmptyState(): FakeDbState {
  return {
    blocked_users: [],
    bookmarks: [],
    circle_members: [],
    comments: [],
    direct_messages: [],
    dm_conv_meta: [],
    dm_conversations: [],
    dm_group_members: [],
    dm_hidden_messages: [],
    dm_reactions: [],
    follows: [],
    mai_conversations: [],
    mai_messages: [],
    media_assets: [],
    notifications: [],
    post_interactions: [],
    post_poll_options: [],
    post_poll_votes: [],
    post_polls: [],
    post_views: [],
    posts: [],
    users: [],
  };
}

let dbState: FakeDbState = createEmptyState();
let nextFailureRule:
  | ((query: string, params: unknown[]) => Error | null)
  | null = null;
let txQueue: Promise<unknown> = Promise.resolve();
let onAfterLockPause: (() => Promise<void>) | null = null;
let idCounter = 1;

function nextUuid(prefix = "00000000-0000-4000-8000"): string {
  const suffix = String(idCounter++).padStart(12, "0");
  return `${prefix}-${suffix}`;
}

type SqlFragment = {
  __isSqlFragment: true;
  text: string;
  params: unknown[];
  then: Promise<any[]>["then"];
  catch: Promise<any[]>["catch"];
};

function flattenSql(
  strings: TemplateStringsArray,
  values: unknown[]
): { text: string; params: unknown[] } {
  let text = "";
  const params: unknown[] = [];
  for (let i = 0; i < strings.length; i++) {
    text += strings[i];
    if (i < values.length) {
      const val = values[i] as any;
      if (val && typeof val === "object" && val.__isSqlFragment) {
        const subText = String(val.text).replace(/\$(\d+)/g, (_, idx) => {
          params.push(val.params[Number(idx) - 1]);
          return `$${params.length}`;
        });
        text += subText;
      } else {
        params.push(val);
        text += `$${params.length}`;
      }
    }
  }
  return { params, text };
}

function isPostVisibleTo(
  post: PostRow,
  viewerId: number | null,
  state: FakeDbState,
  requirePublished: boolean
): boolean {
  const status = post.status || "published";
  if (status === "draft" || status === "deleted") return false;
  const now = Date.now();
  const isScheduledFuture =
    status === "scheduled" ||
    (post.scheduled_at !== null && Date.parse(post.scheduled_at) > now);

  if (requirePublished) {
    if (status !== "published") return false;
    if (post.scheduled_at !== null && Date.parse(post.scheduled_at) > now) {
      return false;
    }
  } else if (isScheduledFuture) {
    if (viewerId === null || post.author_id !== viewerId) return false;
  }

  if (viewerId !== null && post.author_id === viewerId) return true;
  if (viewerId === null) return post.visibility === "public";

  const blocked = state.blocked_users.some(
    (b) =>
      (b.user_id === viewerId && b.blocked_user_id === post.author_id) ||
      (b.user_id === post.author_id && b.blocked_user_id === viewerId)
  );
  if (blocked) return false;

  if (post.visibility === "public") return true;
  if (post.visibility === "followers") {
    return state.follows.some(
      (f) => f.follower_id === viewerId && f.following_id === post.author_id
    );
  }
  if (post.visibility === "circle") {
    return state.circle_members.some(
      (c) => c.user_id === post.author_id && c.member_user_id === viewerId
    );
  }
  return false;
}

function extractViewerIdFromQuery(q: string, params: unknown[]): number | null {
  if (
    q.includes("AND p.visibility = 'public'") &&
    !q.includes("p.author_id = $")
  ) {
    return null;
  }
  const match = q.match(/p\.author_id = \$(\d+)/);
  if (!match) return null;
  const val = params[Number(match[1]) - 1];
  return val === null || val === undefined ? null : Number(val);
}

async function executeFakeSql(
  rawQuery: string,
  params: unknown[],
  state: FakeDbState
): Promise<any[]> {
  const q = rawQuery.replace(/\s+/g, " ").trim();
  if (nextFailureRule) {
    const err = nextFailureRule(q, params);
    if (err) throw err;
  }

  // DDL / maintenance statements
  if (
    /^(CREATE|ALTER|UPDATE posts SET status = 'published' WHERE status IS NULL|SELECT 1 FROM information_schema)/i.test(
      q
    )
  ) {
    return [];
  }

  // ── Posts visibility / attachment / detail ──
  if (q.startsWith("SELECT p.id FROM posts p WHERE p.id =")) {
    const postId = String(params[0]);
    const viewerId = extractViewerIdFromQuery(q, params);
    const requirePublished = !q.includes("p.status = 'scheduled'");
    const post = state.posts.find((p) => p.id === postId);
    if (!post) return [];
    return isPostVisibleTo(post, viewerId, state, requirePublished)
      ? [{ id: post.id }]
      : [];
  }

  if (q.includes("FROM posts p") && q.includes("WHERE p.id = ANY(")) {
    const quoteIds = (params[0] as string[]) || [];
    const viewerId = extractViewerIdFromQuery(q, params);
    return state.posts
      .filter(
        (p) =>
          quoteIds.includes(p.id) && isPostVisibleTo(p, viewerId, state, true)
      )
      .map((p) => {
        const u = state.users.find((x) => x.id === p.author_id);
        return {
          ...p,
          avatar_url: u?.avatar_url ?? null,
          display_name: u?.username ?? "user",
          is_verified: Boolean(u?.is_verified),
          username: u?.username ?? "user",
        };
      });
  }

  const postIdMatch = q.match(/FROM posts p .*? WHERE p\.id = \$(\d+)::uuid/);
  if (postIdMatch && !q.startsWith("SELECT p.id FROM posts p WHERE p.id =")) {
    const postId = String(params[Number(postIdMatch[1]) - 1]);
    const viewerId = extractViewerIdFromQuery(q, params);
    const post = state.posts.find((p) => p.id === postId);
    if (!post || !isPostVisibleTo(post, viewerId, state, false)) return [];
    const u = state.users.find((x) => x.id === post.author_id);
    return [
      {
        ...post,
        avatar_url: u?.avatar_url ?? null,
        display_name: u?.username ?? "user",
        has_bookmarked: false,
        has_liked: false,
        has_reposted: false,
        my_feedback: null,
        username: u?.username ?? "user",
      },
    ];
  }

  if (
    q.startsWith("SELECT post_id, url, media_type, alt_text FROM media_assets")
  ) {
    const ids = (params[0] as string[]) || [];
    return state.media_assets.filter((m) => ids.includes(m.post_id));
  }

  if (q.startsWith("SELECT * FROM media_assets WHERE post_id =")) {
    const postId = String(params[0]);
    return state.media_assets.filter((m) => m.post_id === postId);
  }

  if (
    q.includes("FROM post_polls") ||
    q.includes("FROM post_poll_options") ||
    q.includes("FROM post_collaborators") ||
    q.includes("FROM vibe_book")
  ) {
    if (q.startsWith("SELECT * FROM post_polls WHERE post_id =")) {
      const postId = String(params[0]);
      return state.post_polls.filter((p) => p.post_id === postId);
    }
    if (q.startsWith("SELECT * FROM post_poll_options WHERE id =")) {
      const optionId = String(params[0]);
      const pollId = String(params[1]);
      return state.post_poll_options.filter(
        (o) => o.id === optionId && o.poll_id === pollId
      );
    }
    if (q.startsWith("SELECT option_id FROM post_poll_votes")) {
      const pollId = String(params[0]);
      const userId = Number(params[1]);
      return state.post_poll_votes.filter(
        (v) => v.poll_id === pollId && v.user_id === userId
      );
    }
    return [];
  }

  // Poll mutations
  if (q.startsWith("INSERT INTO post_poll_votes")) {
    state.post_poll_votes.push({
      option_id: String(params[2]),
      poll_id: String(params[0]),
      user_id: Number(params[1]),
    });
    return [];
  }
  if (
    q.startsWith("UPDATE post_poll_options SET votes_count = votes_count + 1")
  ) {
    const opt = state.post_poll_options.find((o) => o.id === String(params[0]));
    if (opt) opt.votes_count += 1;
    return [];
  }
  if (q.startsWith("UPDATE post_polls SET total_votes = total_votes + 1")) {
    const poll = state.post_polls.find((p) => p.id === String(params[0]));
    if (poll) poll.total_votes += 1;
    return [];
  }

  // Feedback / Bookmark / View / Fleet mutations
  if (q.startsWith("DELETE FROM post_interactions")) {
    return [];
  }
  if (q.startsWith("INSERT INTO post_interactions")) {
    state.post_interactions.push({
      id: nextUuid(),
      interaction_type: String(params[2] || "like"),
      post_id: String(params[1]),
      user_id: Number(params[0]),
    });
    return [];
  }
  if (q.startsWith("SELECT id FROM bookmarks WHERE user_id =")) {
    const userId = Number(params[0]);
    const postId = String(params[1]);
    return state.bookmarks.filter(
      (b) => b.user_id === userId && b.post_id === postId
    );
  }
  if (q.startsWith("INSERT INTO bookmarks")) {
    state.bookmarks.push({
      id: nextUuid(),
      post_id: String(params[1]),
      user_id: Number(params[0]),
    });
    return [];
  }
  if (
    q.startsWith("UPDATE posts SET bookmarks_count = bookmarks_count + 1") ||
    q.startsWith(
      "UPDATE posts SET bookmarks_count = COALESCE(bookmarks_count,0) + 1"
    )
  ) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    if (p) p.bookmarks_count += 1;
    return [];
  }
  if (
    q.startsWith("UPDATE posts SET views_count = COALESCE(views_count, 0) + 1")
  ) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    if (!p) return [];
    p.views_count += 1;
    return [{ views_count: p.views_count }];
  }
  if (q.startsWith("INSERT INTO post_views")) {
    state.post_views.push({
      post_id: String(params[1]),
      user_id: params[0] === null ? null : Number(params[0]),
    });
    return [];
  }
  if (q.startsWith("SELECT id, author_id FROM posts WHERE id =")) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    return p ? [{ author_id: p.author_id, id: p.id }] : [];
  }
  if (q.startsWith("SELECT id FROM posts WHERE id =")) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    return p ? [{ id: p.id }] : [];
  }
  if (q.startsWith("SELECT likes_count FROM posts WHERE id =")) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    return p ? [{ likes_count: p.likes_count }] : [];
  }
  if (
    q.startsWith("UPDATE posts SET likes_count = COALESCE(likes_count,0) + 1")
  ) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    if (p) p.likes_count += 1;
    return [];
  }
  if (q.startsWith("UPDATE posts SET reposts_count")) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    if (p) p.reposts_count += 1;
    return [];
  }
  if (q.startsWith("INSERT INTO comments")) {
    const id = nextUuid();
    state.comments.push({
      author_id: Number(params[1]),
      content: String(params[2]),
      id,
      post_id: String(params[0]),
    });
    return [
      { content: String(params[2]), created_at: new Date().toISOString(), id },
    ];
  }
  if (q.startsWith("UPDATE posts SET replies_count")) {
    const p = state.posts.find((x) => x.id === String(params[0]));
    if (p) p.replies_count += 1;
    return [];
  }
  if (q.startsWith("INSERT INTO notifications")) {
    state.notifications.push({
      actor_id: Number(params[1]),
      post_id: params[2] ? String(params[2]) : undefined,
      recipient_id: Number(params[0]),
      type: "like",
    });
    return [];
  }
  if (q.startsWith("INSERT INTO mai_tool_executions")) {
    return [];
  }

  // ── Group / Book admin transfer ──
  if (
    q.includes("FROM dm_conversations WHERE id =") &&
    q.includes("FOR UPDATE")
  ) {
    const convId = String(params[0]);
    const conv = state.dm_conversations.find(
      (c) => c.id === convId && c.is_group
    );
    if (conv && onAfterLockPause) {
      const pause = onAfterLockPause;
      onAfterLockPause = null;
      await pause();
    }
    return conv ? [{ created_by: conv.created_by, id: conv.id }] : [];
  }
  if (
    q.includes("FROM dm_conversations WHERE book_id =") &&
    q.includes("FOR UPDATE")
  ) {
    const bookId = String(params[0]);
    const conv = state.dm_conversations.find((c) => c.book_id === bookId);
    if (conv && onAfterLockPause) {
      const pause = onAfterLockPause;
      onAfterLockPause = null;
      await pause();
    }
    return conv ? [{ created_by: conv.created_by, id: conv.id }] : [];
  }
  if (
    q.includes("FROM dm_group_members WHERE conversation_id =") &&
    q.includes("FOR UPDATE")
  ) {
    const convId = String(params[0]);
    const u1 = Number(params[1]);
    const u2 = Number(params[2]);
    return state.dm_group_members
      .filter(
        (m) =>
          m.conversation_id === convId && (m.user_id === u1 || m.user_id === u2)
      )
      .sort((a, b) => a.user_id - b.user_id);
  }
  if (q.startsWith("UPDATE dm_group_members SET role = 'member'")) {
    const convId = String(params[0]);
    const uid = Number(params[1]);
    const m = state.dm_group_members.find(
      (r) => r.conversation_id === convId && r.user_id === uid
    );
    if (!m) return [];
    m.role = "member";
    return [{ user_id: uid }];
  }
  if (q.startsWith("UPDATE dm_group_members SET role = 'admin'")) {
    const convId = String(params[0]);
    const uid = Number(params[1]);
    const m = state.dm_group_members.find(
      (r) => r.conversation_id === convId && r.user_id === uid
    );
    if (!m) return [];
    m.role = "admin";
    return [{ user_id: uid }];
  }
  if (q.startsWith("UPDATE dm_conversations SET created_by =")) {
    const toId = Number(params[0]);
    const convId = String(params[1]);
    const fromId = Number(params[2]);
    const c = state.dm_conversations.find(
      (r) => r.id === convId && r.created_by === fromId
    );
    if (!c) return [];
    c.created_by = toId;
    return [{ id: c.id }];
  }
  if (
    q.startsWith("SELECT user_id FROM dm_group_members WHERE conversation_id =")
  ) {
    const convId = String(params[0]);
    return state.dm_group_members
      .filter((m) => m.conversation_id === convId)
      .map((m) => ({ user_id: m.user_id }));
  }

  // ── 1-1 DM Deletion & Reads ──
  if (q.includes("AS cutoff FROM direct_messages")) {
    const u1 = Number(params[0]);
    const u2 = Number(params[1]);
    const msgs = state.direct_messages.filter(
      (m) =>
        (m.sender_id === u1 && m.recipient_id === u2) ||
        (m.sender_id === u2 && m.recipient_id === u1)
    );
    const maxTs = msgs.reduce(
      (acc, m) => Math.max(acc, Date.parse(m.created_at)),
      0
    );
    const nowTs = Date.now();
    return [{ cutoff: new Date(Math.max(nowTs, maxTs)).toISOString() }];
  }
  if (q.startsWith("INSERT INTO dm_conv_meta")) {
    const userId = Number(params[0]);
    const partnerId = Number(params[1]);
    const cutoff = String(params[2]);
    const existing = state.dm_conv_meta.find(
      (m) => m.user_id === userId && m.partner_id === partnerId
    );
    if (existing) {
      existing.custom_name = null;
      existing.deleted_before =
        existing.deleted_before &&
        Date.parse(existing.deleted_before) > Date.parse(cutoff)
          ? existing.deleted_before
          : cutoff;
    } else {
      state.dm_conv_meta.push({
        custom_name: null,
        deleted_before: cutoff,
        partner_id: partnerId,
        user_id: userId,
      });
    }
    return [];
  }
  if (q.startsWith("UPDATE direct_messages SET is_read = TRUE")) {
    const recipientId = Number(params[0]);
    const senderId = Number(params[1]);
    const cutoff = params[2]
      ? Date.parse(String(params[2]))
      : Number.POSITIVE_INFINITY;
    for (const m of state.direct_messages) {
      if (
        m.recipient_id === recipientId &&
        m.sender_id === senderId &&
        !m.is_read &&
        Date.parse(m.created_at) <= cutoff
      ) {
        m.is_read = true;
        m.read_at = new Date().toISOString();
      }
    }
    return [];
  }
  if (q.startsWith("SELECT deleted_before FROM dm_conv_meta")) {
    const userId = Number(params[0]);
    const partnerId = Number(params[1]);
    const row = state.dm_conv_meta.find(
      (m) =>
        m.user_id === userId &&
        m.partner_id === partnerId &&
        m.deleted_before !== null
    );
    return row ? [{ deleted_before: row.deleted_before }] : [];
  }
  if (q.startsWith("DELETE FROM dm_reactions WHERE message_id IN")) {
    const u1 = Number(params[0]);
    const u2 = Number(params[1]);
    const minTs = Math.min(
      Date.parse(String(params[2])),
      Date.parse(String(params[3]))
    );
    const toRemove = new Set(
      state.direct_messages
        .filter(
          (m) =>
            ((m.sender_id === u1 && m.recipient_id === u2) ||
              (m.sender_id === u2 && m.recipient_id === u1)) &&
            Date.parse(m.created_at) <= minTs
        )
        .map((m) => m.id)
    );
    state.dm_reactions = state.dm_reactions.filter(
      (r) => !toRemove.has(r.message_id)
    );
    return [];
  }
  if (q.startsWith("DELETE FROM direct_messages WHERE ((sender_id =")) {
    const u1 = Number(params[0]);
    const u2 = Number(params[1]);
    const minTs = Math.min(
      Date.parse(String(params[2])),
      Date.parse(String(params[3]))
    );
    state.direct_messages = state.direct_messages.filter(
      (m) =>
        !(
          ((m.sender_id === u1 && m.recipient_id === u2) ||
            (m.sender_id === u2 && m.recipient_id === u1)) &&
          Date.parse(m.created_at) <= minTs
        )
    );
    return [];
  }
  if (q.startsWith("SELECT 1 FROM direct_messages WHERE (sender_id =")) {
    const u1 = Number(params[0]);
    const u2 = Number(params[1]);
    const found = state.direct_messages.some(
      (m) =>
        (m.sender_id === u1 && m.recipient_id === u2) ||
        (m.sender_id === u2 && m.recipient_id === u1)
    );
    return found ? [{ "?column?": 1 }] : [];
  }
  if (
    q.startsWith(
      "DELETE FROM dm_conversations WHERE COALESCE(is_group, FALSE) = FALSE"
    )
  ) {
    const p1 = Number(params[0]);
    const p2 = Number(params[1]);
    state.dm_conversations = state.dm_conversations.filter(
      (c) =>
        !(
          !c.is_group &&
          c.participant_one_id === p1 &&
          c.participant_two_id === p2
        )
    );
    return [];
  }
  if (q.startsWith("DELETE FROM dm_conv_meta WHERE (user_id =")) {
    const u1 = Number(params[0]);
    const u2 = Number(params[1]);
    state.dm_conv_meta = state.dm_conv_meta.filter(
      (m) =>
        !(
          (m.user_id === u1 && m.partner_id === u2) ||
          (m.user_id === u2 && m.partner_id === u1)
        )
    );
    return [];
  }

  if (
    q.includes("FROM dm_conversations dm") &&
    q.includes("COALESCE(dm.is_group, FALSE) = FALSE")
  ) {
    const userId = Number(params[0]);
    return state.dm_conversations
      .filter((dm) => {
        if (dm.is_group) return false;
        if (
          dm.participant_one_id !== userId &&
          dm.participant_two_id !== userId
        )
          return false;
        const partnerId =
          dm.participant_one_id === userId
            ? dm.participant_two_id!
            : dm.participant_one_id;
        const meta = state.dm_conv_meta.find(
          (m) => m.user_id === userId && m.partner_id === partnerId
        );
        if (!meta?.deleted_before) return true;
        const cutoff = Date.parse(meta.deleted_before);
        return state.direct_messages.some(
          (msg) =>
            msg.conversation_id === dm.id &&
            Date.parse(msg.created_at) > cutoff &&
            !state.dm_hidden_messages.some(
              (h) => h.message_id === msg.id && h.user_id === userId
            )
        );
      })
      .map((dm) => {
        const partnerId =
          dm.participant_one_id === userId
            ? dm.participant_two_id!
            : dm.participant_one_id;
        const meta = state.dm_conv_meta.find(
          (m) => m.user_id === userId && m.partner_id === partnerId
        );
        const cutoff = meta?.deleted_before
          ? Date.parse(meta.deleted_before)
          : Number.NEGATIVE_INFINITY;
        const unread = state.direct_messages.filter(
          (msg) =>
            msg.conversation_id === dm.id &&
            msg.recipient_id === userId &&
            !msg.is_read &&
            Date.parse(msg.created_at) > cutoff
        ).length;
        const partner = state.users.find((u) => u.id === partnerId);
        return {
          ...dm,
          custom_name: meta?.custom_name ?? null,
          is_blocked: false,
          partner_avatar_url: partner?.avatar_url ?? null,
          partner_display_name: partner?.username ?? "user",
          partner_id: partnerId,
          partner_username: partner?.username ?? "user",
          unread_count: unread,
        };
      });
  }

  if (q.includes("FROM dm_group_members me JOIN dm_conversations dm")) {
    return [];
  }

  if (q.includes("FROM direct_messages m JOIN users u")) {
    const userId = Number(params[0]);
    const partnerId = Number(params[1]);
    const meta = state.dm_conv_meta.find(
      (m) => m.user_id === userId && m.partner_id === partnerId
    );
    const cutoff = meta?.deleted_before
      ? Date.parse(meta.deleted_before)
      : Number.NEGATIVE_INFINITY;
    return state.direct_messages
      .filter(
        (m) =>
          ((m.sender_id === userId && m.recipient_id === partnerId) ||
            (m.sender_id === partnerId && m.recipient_id === userId)) &&
          Date.parse(m.created_at) > cutoff &&
          !state.dm_hidden_messages.some(
            (h) => h.message_id === m.id && h.user_id === userId
          )
      )
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((m) => ({
        ...m,
        sender_username:
          state.users.find((u) => u.id === m.sender_id)?.username ?? "user",
      }));
  }

  if (q.startsWith("SELECT id FROM dm_conversations")) {
    const p1 = Number(params[0]);
    const p2 = Number(params[1]);
    const conv = state.dm_conversations.find(
      (c) =>
        !c.is_group &&
        ((c.participant_one_id === p1 && c.participant_two_id === p2) ||
          (c.participant_one_id === p2 && c.participant_two_id === p1))
    );
    return conv ? [{ id: conv.id }] : [];
  }

  if (
    q.startsWith(
      "SELECT m.*, u.username as sender_username FROM dm_pinned_messages"
    )
  ) {
    return [];
  }

  // ── mAI Conversations Duplication ──
  if (
    q.startsWith("SELECT title, model_id, system_prompt FROM mai_conversations")
  ) {
    const convId = String(params[0]);
    const userId = Number(params[1]);
    return state.mai_conversations.filter(
      (c) => c.id === convId && c.user_id === userId
    );
  }

  if (
    q.startsWith(
      "INSERT INTO mai_conversations (user_id, title, model_id, system_prompt)"
    )
  ) {
    const id = nextUuid();
    state.mai_conversations.push({
      id,
      model_id: params[2] ? String(params[2]) : null,
      system_prompt: params[3] ? String(params[3]) : null,
      title: String(params[1]),
      user_id: Number(params[0]),
    });
    return [{ id }];
  }

  if (
    q.startsWith(
      "INSERT INTO mai_messages (conversation_id, sender_role, content, tool_calls, created_at)"
    )
  ) {
    const newId = String(params[0]);
    const srcId = String(params[1]);
    const srcMsgs = state.mai_messages.filter(
      (m) => m.conversation_id === srcId
    );
    for (const m of srcMsgs) {
      state.mai_messages.push({
        ...m,
        conversation_id: newId,
        id: nextUuid(),
      });
    }
    return [];
  }

  return [];
}

function makeSqlClient(stateGetter: () => FakeDbState) {
  const sql = (
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): SqlFragment => {
    const { text, params } = flattenSql(strings, values);
    const promise = Promise.resolve().then(() =>
      executeFakeSql(text, params, stateGetter())
    );
    return Object.assign(promise, {
      __isSqlFragment: true as const,
      params,
      text,
    });
  };
  return sql;
}

const sqlClient = makeSqlClient(() => dbState);

async function runWithFakeTransaction<T>(
  fn: (tx: any) => Promise<T>
): Promise<T> {
  const run = async () => {
    const snapshot = structuredClone(dbState);
    const tx = makeSqlClient(() => dbState);
    try {
      return await fn(tx);
    } catch (err) {
      dbState = snapshot;
      throw err;
    }
  };
  const pending = txQueue.then(run, run);
  txQueue = pending.catch(() => {});
  return await pending;
}

vi.mock("@/lib/vibe/server/api/backend/config", () => ({
  extractToken: (req: Request) => {
    const auth = req.headers.get("authorization") || "";
    return auth.startsWith("Bearer ") ? auth.slice(7) : null;
  },
  getDb: () => sqlClient,
  getTierDailyImageLimit: () => Number.MAX_SAFE_INTEGER,
  getTierMaiTokenLimit: () => Number.MAX_SAFE_INTEGER,
  getWeekData: () => ({ weekStart: "2026-12-07" }),
  isPaidTier: (tier?: string | null) =>
    ["plus", "pro", "max"].includes(String(tier || "").toLowerCase()),
  rateLimit: () => true,
  verifyToken: async (token: string) => ({ sub: token.replace("user-", "") }),
  withTransaction: runWithFakeTransaction,
}));

vi.mock("@/lib/vibe/server/api/backend/realtime", () => ({
  pushRealtimeEvent: vi.fn(async () => {}),
}));

describe("Vibe Backend — Sécurité, autorisations & intégrité transactionnelle", () => {
  beforeEach(() => {
    dbState = createEmptyState();
    nextFailureRule = null;
    onAfterLockPause = null;
    txQueue = Promise.resolve();
    idCounter = 1;
  });

  // ───────────────────────────────────────────────────────────────────────────
  // BUG 1 — [BUG-H16] Réhydratation d'une publication citée devenue privée
  // ───────────────────────────────────────────────────────────────────────────
  describe("[BUG-H16] attachQuotedPosts & GET /v1/posts/:id", () => {
    it("masque contenu et médias d'un post cité devenu privé, cercle, planifié ou d'un auteur bloqué", async () => {
      const { attachQuotedPosts } = await import(
        "@/lib/vibe/server/api/backend/vibe-posts-core"
      );
      const { createRegisterMulti } = await import(
        "@/lib/vibe/server/api/backend/vibe-common"
      );
      const { registerPostCrudRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-posts-crud"
      );

      dbState.users = [
        { id: 1, is_verified: false, tier: "Free", username: "alice" },
        { id: 2, is_verified: false, tier: "Free", username: "bob" },
        { id: 3, is_verified: false, tier: "Free", username: "charlie" },
        { id: 4, is_verified: false, tier: "Free", username: "dana" },
      ];

      const privateId = "11111111-1111-4111-8111-111111111111";
      const circleId = "22222222-2222-4222-8222-222222222222";
      const scheduledId = "33333333-3333-4333-8333-333333333333";
      const blockedPublicId = "44444444-4444-4444-8444-444444444444";
      const quotingPublicId = "55555555-5555-4555-8555-555555555555";

      dbState.posts = [
        {
          ai_generated: false,
          author_id: 2,
          bookmarks_count: 0,
          content: "SECRET_PRIVATE",
          created_via: "web",
          format: "text",
          id: privateId,
          likes_count: 0,
          published_at: "2026-12-01T10:00:00.000Z",
          quoted_post_id: null,
          replies_count: 0,
          reposts_count: 0,
          scheduled_at: null,
          status: "published",
          views_count: 0,
          visibility: "private",
        },
        {
          ai_generated: false,
          author_id: 2,
          bookmarks_count: 0,
          content: "SECRET_CIRCLE",
          created_via: "web",
          format: "text",
          id: circleId,
          likes_count: 0,
          published_at: "2026-12-01T10:00:00.000Z",
          quoted_post_id: null,
          replies_count: 0,
          reposts_count: 0,
          scheduled_at: null,
          status: "published",
          views_count: 0,
          visibility: "circle",
        },
        {
          ai_generated: false,
          author_id: 2,
          bookmarks_count: 0,
          content: "SECRET_SCHEDULED",
          created_via: "web",
          format: "text",
          id: scheduledId,
          likes_count: 0,
          published_at: "2026-12-01T10:00:00.000Z",
          quoted_post_id: null,
          replies_count: 0,
          reposts_count: 0,
          scheduled_at: "2027-01-01T10:00:00.000Z",
          status: "scheduled",
          views_count: 0,
          visibility: "public",
        },
        {
          ai_generated: false,
          author_id: 2,
          bookmarks_count: 0,
          content: "BLOCKED_AUTHOR_PUBLIC",
          created_via: "web",
          format: "text",
          id: blockedPublicId,
          likes_count: 0,
          published_at: "2026-12-01T10:00:00.000Z",
          quoted_post_id: null,
          replies_count: 0,
          reposts_count: 0,
          scheduled_at: null,
          status: "published",
          views_count: 0,
          visibility: "public",
        },
        {
          ai_generated: false,
          author_id: 1,
          bookmarks_count: 0,
          content: "Public post quoting private",
          created_via: "web",
          format: "text",
          id: quotingPublicId,
          likes_count: 0,
          published_at: "2026-12-01T11:00:00.000Z",
          quoted_post_id: privateId,
          replies_count: 0,
          reposts_count: 0,
          scheduled_at: null,
          status: "published",
          views_count: 0,
          visibility: "public",
        },
      ];

      dbState.media_assets = [
        {
          alt_text: "secret",
          media_type: "image/png",
          post_id: privateId,
          url: "https://cdn.example/private.png",
        },
        {
          alt_text: "circle",
          media_type: "image/png",
          post_id: circleId,
          url: "https://cdn.example/circle.png",
        },
        {
          alt_text: "scheduled",
          media_type: "image/png",
          post_id: scheduledId,
          url: "https://cdn.example/scheduled.png",
        },
        {
          alt_text: "blocked",
          media_type: "image/png",
          post_id: blockedPublicId,
          url: "https://cdn.example/blocked.png",
        },
      ];

      // Dana (4) est dans le cercle de Bob (2) ; Charlie (3) est bloqué par Bob (2)
      dbState.circle_members = [{ member_user_id: 4, user_id: 2 }];
      dbState.blocked_users = [{ blocked_user_id: 3, user_id: 2 }];

      // 1. Lecteur tiers (3 = charlie, bloqué par 2) et anonyme (null) ne voient aucun des 4 posts cités
      const sampleForCharlie = [
        { quoted_post_id: privateId },
        { quoted_post_id: circleId },
        { quoted_post_id: scheduledId },
        { quoted_post_id: blockedPublicId },
      ];
      await attachQuotedPosts(sampleForCharlie, 3);
      for (const item of sampleForCharlie as any[]) {
        expect(item.quoted_post).toBeNull();
      }

      const sampleForAnon = [
        { quoted_post_id: privateId },
        { quoted_post_id: circleId },
        { quoted_post_id: scheduledId },
      ];
      await attachQuotedPosts(sampleForAnon, null);
      for (const item of sampleForAnon as any[]) {
        expect(item.quoted_post).toBeNull();
      }

      // 2. Dana (membre du cercle) voit uniquement le post cercle, jamais le privé ni le planifié
      const sampleForDana = [
        { quoted_post_id: privateId },
        { quoted_post_id: circleId },
        { quoted_post_id: scheduledId },
      ];
      await attachQuotedPosts(sampleForDana, 4);
      expect((sampleForDana[0] as any).quoted_post).toBeNull();
      expect((sampleForDana[1] as any).quoted_post?.content).toBe(
        "SECRET_CIRCLE"
      );
      expect((sampleForDana[1] as any).quoted_post?.media_assets).toHaveLength(
        1
      );
      expect((sampleForDana[2] as any).quoted_post).toBeNull();

      // 3. Via la route HTTP GET /v1/posts/:id
      const app = new Hono();
      registerPostCrudRoutes(createRegisterMulti(app));
      const res = await app.request(`/v1/posts/${quotingPublicId}`, {
        headers: { Authorization: "Bearer user-3" },
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.post.quoted_post).toBeNull();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // BUG 2 — [BUG-M15] Transfert d'administration de groupe non transactionnel
  // ───────────────────────────────────────────────────────────────────────────
  describe("[BUG-M15] Transfert d'administration transactionnel", () => {
    it("annule toutes les modifications si la 2e ou 3e écriture échoue (groupe DM et Livre)", async () => {
      const { createRegisterMulti } = await import(
        "@/lib/vibe/server/api/backend/vibe-common"
      );
      const { registerDMGroupRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-dms-groups"
      );
      const { transferBookConversationOwnership } = await import(
        "@/lib/vibe/server/api/backend/vibe-books-conversations"
      );

      const groupId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const bookId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      const bookConvId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

      dbState.dm_conversations = [
        {
          book_id: null,
          created_by: 1,
          group_avatar_url: null,
          group_name: "Mon groupe",
          id: groupId,
          is_group: true,
          last_message_at: "2026-12-01T10:00:00.000Z",
          last_message_preview: "",
          participant_one_id: 1,
          participant_two_id: null,
        },
        {
          book_id: bookId,
          created_by: 1,
          group_avatar_url: null,
          group_name: "Mon livre",
          id: bookConvId,
          is_group: true,
          last_message_at: "2026-12-01T10:00:00.000Z",
          last_message_preview: "",
          participant_one_id: 1,
          participant_two_id: null,
        },
      ];
      dbState.dm_group_members = [
        {
          conversation_id: groupId,
          joined_at: "2026-12-01T10:00:00.000Z",
          role: "admin",
          user_id: 1,
        },
        {
          conversation_id: groupId,
          joined_at: "2026-12-01T10:00:00.000Z",
          role: "member",
          user_id: 2,
        },
        {
          conversation_id: bookConvId,
          joined_at: "2026-12-01T10:00:00.000Z",
          role: "admin",
          user_id: 1,
        },
        {
          conversation_id: bookConvId,
          joined_at: "2026-12-01T10:00:00.000Z",
          role: "member",
          user_id: 2,
        },
      ];

      const app = new Hono();
      registerDMGroupRoutes(app, createRegisterMulti(app));

      // Panne simulée sur la 3e écriture (UPDATE dm_conversations SET created_by)
      nextFailureRule = (q) =>
        q.startsWith("UPDATE dm_conversations SET created_by =")
          ? new Error("Simulated failure on 3rd write")
          : null;

      const res = await app.request(
        `/v1/dms/groups/${groupId}/members/2/transfer-admin`,
        {
          headers: { Authorization: "Bearer user-1" },
          method: "POST",
        }
      );
      expect(res.status).toBe(500);
      // Rollback complet : 1 reste admin, 2 reste member, created_by reste 1
      expect(
        dbState.dm_group_members.find(
          (m) => m.conversation_id === groupId && m.user_id === 1
        )?.role
      ).toBe("admin");
      expect(
        dbState.dm_group_members.find(
          (m) => m.conversation_id === groupId && m.user_id === 2
        )?.role
      ).toBe("member");
      expect(
        dbState.dm_conversations.find((c) => c.id === groupId)?.created_by
      ).toBe(1);

      // Panne simulée sur la 2e écriture dans transferBookConversationOwnership
      nextFailureRule = (q) =>
        q.startsWith("UPDATE dm_group_members SET role = 'admin'")
          ? new Error("Simulated failure on 2nd write")
          : null;

      await expect(
        transferBookConversationOwnership(sqlClient, bookId, 1, 2)
      ).rejects.toThrow("Simulated failure on 2nd write");
      expect(
        dbState.dm_conversations.find((c) => c.id === bookConvId)?.created_by
      ).toBe(1);
      expect(
        dbState.dm_group_members.find(
          (m) => m.conversation_id === bookConvId && m.user_id === 1
        )?.role
      ).toBe("admin");
    });

    it("sérialise deux transferts concurrents : un seul réussit (200), l'autre reçoit 403", async () => {
      const { createRegisterMulti } = await import(
        "@/lib/vibe/server/api/backend/vibe-common"
      );
      const { registerDMGroupRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-dms-groups"
      );

      const groupId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
      dbState.dm_conversations = [
        {
          book_id: null,
          created_by: 1,
          group_avatar_url: null,
          group_name: "Concurrence",
          id: groupId,
          is_group: true,
          last_message_at: "2026-12-01T10:00:00.000Z",
          last_message_preview: "",
          participant_one_id: 1,
          participant_two_id: null,
        },
      ];
      dbState.dm_group_members = [
        {
          conversation_id: groupId,
          joined_at: "2026-12-01T10:00:00.000Z",
          role: "admin",
          user_id: 1,
        },
        {
          conversation_id: groupId,
          joined_at: "2026-12-01T10:00:00.000Z",
          role: "member",
          user_id: 2,
        },
        {
          conversation_id: groupId,
          joined_at: "2026-12-01T10:00:00.000Z",
          role: "member",
          user_id: 3,
        },
      ];

      const app = new Hono();
      registerDMGroupRoutes(app, createRegisterMulti(app));

      // Pause après le verrou FOR UPDATE du 1er transfert pour simuler la concurrence réelle
      onAfterLockPause = async () => {
        await new Promise((r) => setTimeout(r, 15));
      };

      const [res1, res2] = await Promise.all([
        app.request(`/v1/dms/groups/${groupId}/members/2/transfer-admin`, {
          headers: { Authorization: "Bearer user-1" },
          method: "POST",
        }),
        app.request(`/v1/dms/groups/${groupId}/members/3/transfer-admin`, {
          headers: { Authorization: "Bearer user-1" },
          method: "POST",
        }),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 403]);
      // Un seul admin final et created_by synchronisé
      const admins = dbState.dm_group_members.filter(
        (m) => m.conversation_id === groupId && m.role === "admin"
      );
      expect(admins).toHaveLength(1);
      expect(
        dbState.dm_conversations.find((c) => c.id === groupId)?.created_by
      ).toBe(admins[0].user_id);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // BUG 3 — [BUG-M18] Interactions Vibe sans vérification de visibilité/blocage
  // ───────────────────────────────────────────────────────────────────────────
  describe("[BUG-M18] Matrice de blocage des interactions sur posts inaccessibles", () => {
    it("refuse votes, feedbacks, bookmarks, vues anonymes et outils mAI sur post privé, cercle, planifié et bloqué", async () => {
      const { createRegisterMulti } = await import(
        "@/lib/vibe/server/api/backend/vibe-common"
      );
      const { registerPostCrudRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-posts-crud"
      );
      const { registerPostEngagementRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-posts-engage"
      );
      const { MAIAgentFleet } = await import(
        "@/lib/vibe/server/api/backend/vibe-mai-fleet"
      );

      const cases: Array<{
        label: string;
        post: PostRow;
        viewerId: number;
      }> = [
        {
          label: "privé",
          post: {
            ai_generated: false,
            author_id: 2,
            bookmarks_count: 0,
            content: "priv",
            created_via: "web",
            format: "text",
            id: "10000000-0000-4000-8000-000000000001",
            likes_count: 0,
            published_at: "2026-12-01T10:00:00.000Z",
            quoted_post_id: null,
            replies_count: 0,
            reposts_count: 0,
            scheduled_at: null,
            status: "published",
            views_count: 0,
            visibility: "private",
          },
          viewerId: 3,
        },
        {
          label: "cercle",
          post: {
            ai_generated: false,
            author_id: 2,
            bookmarks_count: 0,
            content: "circ",
            created_via: "web",
            format: "text",
            id: "10000000-0000-4000-8000-000000000002",
            likes_count: 0,
            published_at: "2026-12-01T10:00:00.000Z",
            quoted_post_id: null,
            replies_count: 0,
            reposts_count: 0,
            scheduled_at: null,
            status: "published",
            views_count: 0,
            visibility: "circle",
          },
          viewerId: 3,
        },
        {
          label: "planifié",
          post: {
            ai_generated: false,
            author_id: 2,
            bookmarks_count: 0,
            content: "sched",
            created_via: "web",
            format: "text",
            id: "10000000-0000-4000-8000-000000000003",
            likes_count: 0,
            published_at: "2026-12-01T10:00:00.000Z",
            quoted_post_id: null,
            replies_count: 0,
            reposts_count: 0,
            scheduled_at: "2027-01-01T10:00:00.000Z",
            status: "scheduled",
            views_count: 0,
            visibility: "public",
          },
          viewerId: 3,
        },
        {
          label: "bloqué",
          post: {
            ai_generated: false,
            author_id: 2,
            bookmarks_count: 0,
            content: "blk",
            created_via: "web",
            format: "text",
            id: "10000000-0000-4000-8000-000000000004",
            likes_count: 0,
            published_at: "2026-12-01T10:00:00.000Z",
            quoted_post_id: null,
            replies_count: 0,
            reposts_count: 0,
            scheduled_at: null,
            status: "published",
            views_count: 0,
            visibility: "public",
          },
          viewerId: 4,
        },
      ];

      dbState.blocked_users = [{ blocked_user_id: 4, user_id: 2 }];
      dbState.posts = cases.map((c) => c.post);

      const optionId = "90000000-0000-4000-8000-000000000001";
      dbState.post_polls = cases.map((c, idx) => ({
        ends_at: "2027-01-01T00:00:00.000Z",
        id: `80000000-0000-4000-8000-00000000000${idx + 1}`,
        post_id: c.post.id,
        question: `Secret poll ${c.label}`,
        total_votes: 1,
      }));
      dbState.post_poll_options = dbState.post_polls.map((poll) => ({
        id: optionId,
        label: "Secret option",
        poll_id: poll.id,
        position: 0,
        votes_count: 1,
      }));

      const app = new Hono();
      const registerMulti = createRegisterMulti(app);
      registerPostCrudRoutes(registerMulti);
      registerPostEngagementRoutes(registerMulti);

      let vuesAnonymesAutorisees = 0;

      for (const { post, viewerId } of cases) {
        const auth = {
          Authorization: `Bearer user-${viewerId}`,
          "Content-Type": "application/json",
        };

        // 1. Vote sondage -> 404 sans divulgation d'options
        const voteRes = await app.request(`/v1/posts/${post.id}/poll/vote`, {
          body: JSON.stringify({ option_id: optionId }),
          headers: auth,
          method: "POST",
        });
        expect(voteRes.status).toBe(404);
        const voteBody = await voteRes.json();
        expect(voteBody.poll).toBeUndefined();

        // 2. Feedback -> 404
        const fbRes = await app.request(`/v1/posts/${post.id}/feedback`, {
          body: JSON.stringify({ value: "more" }),
          headers: auth,
          method: "POST",
        });
        expect(fbRes.status).toBe(404);

        // 3. Bookmark -> 404
        const bmRes = await app.request(`/v1/posts/${post.id}/bookmark`, {
          headers: auth,
          method: "POST",
        });
        expect(bmRes.status).toBe(404);

        // 4. Vue anonyme & authentifiée -> 404
        const anonView = await app.request(`/v1/posts/${post.id}/view`, {
          body: JSON.stringify({ duration_ms: 2000 }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        // La vue anonyme ne porte AUCUNE identité : un post publié et public
        // reste visible par un anonyme, même si l'auteur a bloqué un autre
        // compte. Le blocage est propre au spectateur, pas global.
        const anonCanView =
          post.status === "published" &&
          post.scheduled_at === null &&
          post.visibility === "public";
        if (anonCanView) vuesAnonymesAutorisees += 1;
        expect(anonView.status).toBe(anonCanView ? 200 : 404);

        const authView = await app.request(`/v1/posts/${post.id}/view`, {
          body: JSON.stringify({ duration_ms: 2000 }),
          headers: auth,
          method: "POST",
        });
        expect(authView.status).toBe(404);

        // 5. Outils mAI -> échec opaque
        for (const [tool, toolArgs] of [
          ["like_post", { like: true, post_id: post.id }],
          ["bookmark_post", { bookmark: true, post_id: post.id }],
          ["repost_post", { post_id: post.id, repost: true }],
          ["comment_post", { content: "hi", post_id: post.id }],
          ["get_post_stats", { post_id: post.id }],
        ] as const) {
          const toolRes = await MAIAgentFleet.executeTool(
            tool,
            toolArgs,
            viewerId
          );
          expect(toolRes.success).toBe(false);
          expect(toolRes.error).toBe("Publication introuvable.");
        }

        // Aucun compteur d'engagement incrémenté ; seule la vue anonyme d'un
        // post réellement public compte.
        expect(post.bookmarks_count).toBe(0);
        expect(post.views_count).toBe(anonCanView ? 1 : 0);
        expect(post.likes_count).toBe(0);
        expect(post.reposts_count).toBe(0);
        expect(post.replies_count).toBe(0);
      }

      expect(dbState.post_poll_votes).toHaveLength(0);
      expect(dbState.post_interactions).toHaveLength(0);
      expect(dbState.bookmarks).toHaveLength(0);
      expect(dbState.post_views).toHaveLength(vuesAnonymesAutorisees);
      expect(dbState.comments).toHaveLength(0);
      expect(dbState.notifications).toHaveLength(0);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // BUG 4 — [BUG-M19] Suppression DM unilatérale par participant
  // ───────────────────────────────────────────────────────────────────────────
  describe("[BUG-M19] Suppression DM par participant (deleted_before)", () => {
    it("masque l'historique uniquement pour A, préserve 100% pour B, et réapparaît pour A sur nouveau message", async () => {
      const { createRegisterMulti } = await import(
        "@/lib/vibe/server/api/backend/vibe-common"
      );
      const { registerDMDirectRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-dms-conversations"
      );
      const { registerDMModerationRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-dms-moderation"
      );

      dbState.users = [
        { id: 1, is_verified: false, tier: "Free", username: "alice" },
        { id: 2, is_verified: false, tier: "Free", username: "bob" },
      ];
      const convId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
      dbState.dm_conversations = [
        {
          book_id: null,
          created_by: 1,
          group_avatar_url: null,
          group_name: null,
          id: convId,
          is_group: false,
          last_message_at: "2026-12-01T10:05:00.000Z",
          last_message_preview: "Ancien message 2",
          participant_one_id: 1,
          participant_two_id: 2,
        },
      ];
      dbState.direct_messages = [
        {
          content: "Ancien message 1",
          conversation_id: convId,
          created_at: "2026-12-01T10:00:00.000Z",
          id: "f1111111-1111-4111-8111-111111111111",
          is_read: true,
          read_at: "2026-12-01T10:01:00.000Z",
          recipient_id: 2,
          sender_id: 1,
        },
        {
          content: "Ancien message 2",
          conversation_id: convId,
          created_at: "2026-12-01T10:05:00.000Z",
          id: "f2222222-2222-4222-8222-222222222222",
          is_read: false,
          read_at: null,
          recipient_id: 1,
          sender_id: 2,
        },
      ];

      const app = new Hono();
      const registerMulti = createRegisterMulti(app);
      registerDMDirectRoutes(app, registerMulti);
      registerDMModerationRoutes(app, registerMulti);

      // 1. Alice (1) supprime sa conversation avec Bob (2)
      const delRes = await app.request("/v1/dms/conversations/2", {
        headers: { Authorization: "Bearer user-1" },
        method: "DELETE",
      });
      expect(delRes.status).toBe(200);

      // Les messages existent toujours en base pour Bob
      expect(dbState.direct_messages).toHaveLength(2);

      // Alice ne voit plus la conversation ni les anciens messages
      const convsAlice = await (
        await app.request("/v1/dms/conversations", {
          headers: { Authorization: "Bearer user-1" },
        })
      ).json();
      expect(convsAlice.conversations).toHaveLength(0);

      const msgsAlice = await (
        await app.request("/v1/dms/messages/2", {
          headers: { Authorization: "Bearer user-1" },
        })
      ).json();
      expect(msgsAlice.messages).toHaveLength(0);

      // Bob conserve 100% de son historique et de sa conversation
      const convsBob = await (
        await app.request("/v1/dms/conversations", {
          headers: { Authorization: "Bearer user-2" },
        })
      ).json();
      expect(convsBob.conversations).toHaveLength(1);

      const msgsBob = await (
        await app.request("/v1/dms/messages/1", {
          headers: { Authorization: "Bearer user-2" },
        })
      ).json();
      expect(msgsBob.messages.map((m: any) => m.content)).toEqual([
        "Ancien message 1",
        "Ancien message 2",
      ]);

      // 2. Bob envoie un nouveau message après la suppression d'Alice
      const futureIso = new Date(Date.now() + 5000).toISOString();
      dbState.direct_messages.push({
        content: "Nouveau message après suppression",
        conversation_id: convId,
        created_at: futureIso,
        id: "f3333333-3333-4333-8333-333333333333",
        is_read: false,
        read_at: null,
        recipient_id: 1,
        sender_id: 2,
      });

      // La conversation réapparaît pour Alice avec UNIQUEMENT le nouveau message
      const convsAliceAfter = await (
        await app.request("/v1/dms/conversations", {
          headers: { Authorization: "Bearer user-1" },
        })
      ).json();
      expect(convsAliceAfter.conversations).toHaveLength(1);
      expect(convsAliceAfter.conversations[0].unread_count).toBe(1);

      const msgsAliceAfter = await (
        await app.request("/v1/dms/messages/2", {
          headers: { Authorization: "Bearer user-1" },
        })
      ).json();
      expect(msgsAliceAfter.messages.map((m: any) => m.content)).toEqual([
        "Nouveau message après suppression",
      ]);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // BUG 5 — [BUG-M23] Duplication atomique d'une conversation mAI
  // ───────────────────────────────────────────────────────────────────────────
  describe("[BUG-M23] Duplication atomique d'une conversation mAI", () => {
    it("annule la création si l'INSERT des messages échoue et renvoie 500", async () => {
      const { createRegisterMulti } = await import(
        "@/lib/vibe/server/api/backend/vibe-common"
      );
      const { registerVibeMAIConversationRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-mai-conversations"
      );

      const srcConvId = "77777777-7777-4777-8777-777777777777";
      dbState.mai_conversations = [
        {
          id: srcConvId,
          model_id: "mai-2.5-apex",
          system_prompt: null,
          title: "Discussion source",
          user_id: 1,
        },
      ];
      dbState.mai_messages = [
        {
          content: "Bonjour",
          conversation_id: srcConvId,
          created_at: "2026-12-01T10:00:00.000Z",
          id: "88888888-8888-4888-8888-888888888888",
          sender_role: "user",
          tool_calls: null,
        },
      ];

      const app = new Hono();
      registerVibeMAIConversationRoutes(app, createRegisterMulti(app));

      // Échec simulé sur l'INSERT des messages copiés
      nextFailureRule = (q) =>
        q.startsWith("INSERT INTO mai_messages")
          ? new Error("Simulated insert messages failure")
          : null;

      const res = await app.request(
        `/v1/mai/conversations/${srcConvId}/duplicate`,
        {
          headers: { Authorization: "Bearer user-1" },
          method: "POST",
        }
      );
      expect(res.status).toBe(500);
      // Rollback complet : aucune nouvelle conversation vide créée
      expect(dbState.mai_conversations).toHaveLength(1);
    });

    it("renvoie 500 (et non 404) si la lecture SQL de la source échoue", async () => {
      const { createRegisterMulti } = await import(
        "@/lib/vibe/server/api/backend/vibe-common"
      );
      const { registerVibeMAIConversationRoutes } = await import(
        "@/lib/vibe/server/api/backend/vibe-mai-conversations"
      );

      const srcConvId = "77777777-7777-4777-8777-777777777777";
      const app = new Hono();
      registerVibeMAIConversationRoutes(app, createRegisterMulti(app));

      nextFailureRule = (q) =>
        q.startsWith(
          "SELECT title, model_id, system_prompt FROM mai_conversations"
        )
          ? new Error("Database connection lost")
          : null;

      const res = await app.request(
        `/v1/mai/conversations/${srcConvId}/duplicate`,
        {
          headers: { Authorization: "Bearer user-1" },
          method: "POST",
        }
      );
      expect(res.status).toBe(500);
    });
  });
});
