import type { InferSelectModel } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Commentaires publiés sur les articles `/site/news/[slug]`.
 *
 * Les adresses e-mail ne sont JAMAIS stockées ni exposées ici : la propriété
 * repose exclusivement sur `userId` (identifiant canonique `users.id`).
 * L'imbrication est limitée à un niveau (`parentId` pointe vers une racine).
 */
export const siteArticleComment = pgTable(
  "SiteArticleComment",
  {
    articleSlug: varchar("articleSlug", { length: 160 }).notNull(),
    authorAvatar: text("authorAvatar"),
    authorName: varchar("authorName", { length: 80 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    editedAt: timestamp("editedAt", { withTimezone: true }),
    helpfulCount: integer("helpfulCount").notNull().default(0),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    message: text("message").notNull(),
    parentId: uuid("parentId"),
    rating: integer("rating"),
    unhelpfulCount: integer("unhelpfulCount").notNull().default(0),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    articleCreatedIdx: index("SiteArticleComment_slug_createdAt_idx").on(
      table.articleSlug,
      table.createdAt
    ),
    parentIdx: index("SiteArticleComment_parentId_idx").on(table.parentId),
    userIdx: index("SiteArticleComment_userId_idx").on(table.userId),
  })
);

export type SiteArticleComment = InferSelectModel<typeof siteArticleComment>;

/**
 * Votes « Utile » / « Inutile » d'un utilisateur connecté sur un commentaire.
 * La clé primaire composite empêche les doublons côté base.
 */
export const siteArticleCommentVote = pgTable(
  "SiteArticleCommentVote",
  {
    commentId: uuid("commentId")
      .notNull()
      .references(() => siteArticleComment.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
    vote: varchar("vote", {
      enum: ["helpful", "unhelpful"],
      length: 16,
    }).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.commentId, table.userId] }),
    userIdx: index("SiteArticleCommentVote_userId_idx").on(table.userId),
  })
);

export type SiteArticleCommentVote = InferSelectModel<
  typeof siteArticleCommentVote
>;
