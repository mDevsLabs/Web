// @ts-nocheck
export function formatToolReply(
  toolName: string,
  result: any,
  _username: string
): string {
  if (toolName === "generate_vibe_image") {
    return ` Voici l'image générée avec mAI:\n\n![Image générée](${result.imageUrl})\n\n*Prompt: « ${result.prompt}»*`;
  }
  if (toolName === "search_web") {
    return ` **Recherche Web mAI**:\n\n${result.snippet}`;
  }
  if (toolName === "fact_check") {
    return ` **Vérification Factuelle mAI**:\n• Affirmation: « ${result.statement}»\n• Résultat: **${result.verdict}** (Indice de confiance: ${result.confidence})\n\n${result.analysis}`;
  }
  if (toolName === "rewrite_post") {
    return ` **Texte reformulé (${result.style})**:\n\n${result.rewritten}`;
  }
  if (toolName === "translate") {
    return ` **Traduction (${result.targetLanguage})**:\n\n${result.translated}`;
  }
  if (toolName === "create_post") {
    return ` Votre publication a été publiée avec succès sur Vibe:\n\n« ${result.post.content}»`;
  }
  if (toolName === "delete_post") {
    return ` ${result.message}`;
  }
  if (toolName === "analyze_trends") {
    const trendsList = result.trendingTopics
      .map(
        (t: any) =>
          `• **${t.name}** (${t.postsCount} publications) — ${t.sentiment}`
      )
      .join("\n");
    return trendsList
      ? ` **Tendances actuelles sur Vibe**:\n\n${trendsList}`
      : " Pas encore de tendances détectées cette semaine. Publiez avec des hashtags pour lancer la vague!";
  }
  if (toolName === "suggest_post") {
    return ` **Idées de publications Vibe** (thème: ${result.topic}):\n\n${result.suggestions}\n\n*Utilisez /publish suivi du texte choisi pour publier.*`;
  }
  if (toolName === "get_account_stats") {
    return ` **Statistiques du compte @${result.user.username}**:\n• Publications: **${result.totalPosts}**\n• Score de réputation: **${
      result.profile?.reputation_score || 100
    } pts**\n• Forfait: **${result.user.tier || "Free"}**`;
  }
  if (toolName === "check_quotas") {
    const q = result;
    return ` **Vos quotas réels (${q.tier})**:\n• Tokens mAI: **${q.weeklyTokens.used.toLocaleString()}** / ${q.weeklyTokens.limit.toLocaleString()} (${q.weeklyTokens.percent}%)\n• Images quotidiennes: **${q.dailyImages.used}** / ${q.dailyImages.limit} (${q.dailyImages.percent}%)\n• Réinitialisation: ${new Date(
      q.resetAt
    ).toLocaleDateString("fr-FR")}`;
  }
  if (toolName === "update_profile") {
    return ` ${result.message}\n\n• Nom affiché: **${result.profile.display_name}**\n• Bio: ${
      result.profile.bio || "_(vide)_"
    }`;
  }
  if (toolName === "follow_user") {
    return ` ${result.message}`;
  }
  if (toolName === "get_notifications") {
    if (result.count === 0) return " Aucune notification récente.";
    const list = result.notifications
      .slice(0, 10)
      .map(
        (n: any) =>
          `• **${n.type}** — ${n.message || (n.actor_username ? `@${n.actor_username}` : "")}`
      )
      .join("\n");
    return ` **Vos ${result.count} dernières notifications**:\n\n${list}`;
  }
  if (toolName === "like_post") {
    return result.liked
      ? ` ${result.message}\n\n• Post: \`${result.post_id}\`\n• Total likes: **${result.likes_count}**`
      : ` ${result.message}`;
  }
  if (toolName === "send_message") {
    return ` ${result.message}\n\n• Destinataire: **@${result.username}**\n• Aperçu: « ${result.preview}»`;
  }
  if (toolName === "update_settings") {
    const keys = Object.keys(result.patched || {}).join(", ");
    return ` ${result.message}\n\n• Modifiés: \`${keys}\``;
  }
  if (toolName === "bookmark_post") {
    return result.bookmarked ? ` ${result.message}` : ` ${result.message}`;
  }
  if (toolName === "repost_post") {
    return result.reposted ? ` ${result.message}` : ` ${result.message}`;
  }
  if (toolName === "comment_post") {
    return ` ${result.message}\n\n• Commentaire: \`${result.comment_id}\``;
  }
  if (toolName === "get_post_stats") {
    return ` **Analyse du post @${result.author}**:\n• ${result.likes} · ${result.reposts} · ${result.replies} · ${result.views} · ${result.bookmarks}\n• Engagement: **${result.engagement}** (taux ${result.engagement_rate_percent}%)\n\n« ${result.content}»`;
  }
  if (toolName === "search_posts") {
    if (!result.resultsCount) {
      return ` Aucune publication trouvée pour « ${result.query}».`;
    }
    const list = (result.posts || [])
      .slice(0, 5)
      .map(
        (p: any) =>
          `• @${p.username} — « ${String(p.content || "")
            .replace(/\s+/g, " ")
            .slice(0, 90)}»`
      )
      .join("\n");
    return ` **${result.resultsCount} publication(s) pour « ${result.query}»**:\n\n${list}`;
  }
  if (toolName === "analyze_creator_stats") {
    const t = result.totals || {};
    const reco = (result.recommendations || [])
      .map((r: string) => `• ${r}`)
      .join("\n");
    return ` **Analyse créateur (${result.period_days} j)**:\n• Vues: **${
      t.views ?? "—"
    }** · ${t.likes ?? "—"} · ${t.reposts ?? "—"} · ${
      t.replies ?? "—"
    }\n• Taux d'engagement: **${result.engagement_rate_percent ?? "—"}%**${
      reco ? `\n\n**Recommandations:**\n${reco}` : ""
    }`;
  }
  if (toolName === "analyze_audience") {
    const src = (result.sources || [])
      .map((s: any) => `• ${s.source}: **${s.views}** vues (${s.percent}%)`)
      .join("\n");
    const hours = (result.peak_hours || [])
      .slice(0, 3)
      .map((h: any) => `${String(h.hour).padStart(2, "0")}h`)
      .join(", ");
    const fans = (result.top_engaged_followers || [])
      .slice(0, 3)
      .map((f: any) => `@${f.username} (${f.views})`)
      .join(", ");
    return ` **Audience (${result.period_days} j)**:\n• Vues: **${result.total_views}** · Visiteurs uniques: **${result.unique_viewers}**\n${src}${
      hours ? `\n• Heures de pointe: ${hours}` : ""
    }${fans ? `\n• Top followers engagés: ${fans}` : ""}`;
  }
  if (toolName === "best_time_to_post") {
    const slots = (result.best_slots || [])
      .map(
        (s: any) =>
          `• **${s.weekday} ${String(s.hour).padStart(
            2,
            "0"
          )}h** — ${s.avg_views} vues moy., ${s.avg_engagement} engagement`
      )
      .join("\n");
    return ` **Meilleurs créneaux (${result.period_days} j, ${result.analyzed_posts} posts analysés)**:\n${
      slots || "• Pas assez de données."
    }\n\n*Confiance: ${result.confidence}*`;
  }
  if (toolName === "compare_periods") {
    const fmt = (label: string, m: any) =>
      `• ${label}: **${m.current}** vs ${m.previous} (${m.delta >= 0 ? "+" : ""}${m.delta}, ${
        m.percent >= 0 ? "+" : ""
      }${m.percent}%)`;
    return ` **Comparaison (${result.period_days} j vs les ${result.period_days} précédents)**:\n${fmt(
      "Vues",
      result.views
    )}\n${fmt("Likes", result.likes)}\n${fmt("Reposts", result.reposts)}\n${fmt(
      "Réponses",
      result.replies
    )}\n${fmt("Followers gagnés", result.followers_gained)}\n${fmt(
      "Vues du profil",
      result.profile_views
    )}`;
  }
  if (toolName === "predict_post_performance") {
    const tips = (result.breakdown || [])
      .filter((b: any) => b.tip)
      .map((b: any) => `• ${b.tip}`)
      .join("\n");
    return ` **Prévision du brouillon: ${result.score}/100**${
      result.cold_start ? " (historique insuffisant)" : ""
    }\n• Portée estimée: **${result.estimated_reach}** vues\n• Engagement estimé: **${result.estimated_engagement}**${
      tips ? `\n\n**Conseils:**\n${tips}` : ""
    }`;
  }
  if (toolName === "analyze_content_performance") {
    const formats = (result.formats || [])
      .map(
        (f: any) =>
          `• **${f.format}**: ${f.posts} posts · ${f.avg_views} vues moy. · ${f.avg_engagement} engagement`
      )
      .join("\n");
    const tags = (result.top_hashtags || [])
      .slice(0, 5)
      .map((t: any) => `${t.tag} (${t.avg_views} vues)`)
      .join(", ");
    return ` **Performance par format (${result.period_days} j)**:\n${
      formats || "• Aucun post sur la période."
    }${tags ? `\n\n**Top hashtags:** ${tags}` : ""}`;
  }
  if (toolName === "analyze_dm_activity") {
    const top = (result.top_correspondents || [])
      .slice(0, 3)
      .map((c: any) => `@${c.username} (${c.messages})`)
      .join(", ");
    return ` **Activité messages (${result.period_days} j)**:\n• Total: **${result.messages_total}** (${result.sent} envoyés, ${result.received} reçus)\n• Conversations actives: **${result.active_conversations}** · Groupes: ${result.groups}${
      result.avg_reply_minutes === null
        ? ""
        : `\n• Temps de réponse moyen: **${result.avg_reply_minutes} min**`
    }${top ? `\n• Top correspondants: ${top}` : ""}`;
  }
  if (toolName === "analyze_book_stats") {
    const books = (result.books || [])
      .map(
        (b: any) =>
          `• **${b.title}**: ${b.items_count} Vibes · ${b.members_count} membres · ${b.contributors_count} contributeurs`
      )
      .join("\n");
    return ` **Vos Livres (${result.books_count})**:\n${books || "• Aucun Livre."}`;
  }
  if (toolName === "analyze_hashtags") {
    const tags = (result.hashtags || [])
      .slice(0, 5)
      .map(
        (t: any) =>
          `• **${t.tag}** — ${t.avg_views} vues moy., ${t.avg_likes} likes moy.`
      )
      .join("\n");
    const sugg = (result.suggestions || [])
      .slice(0, 4)
      .map((t: any) => `${t.tag} (${t.platform_posts_7d})`)
      .join(", ");
    return `⃣ **Hashtags (${result.period_days} j)**:\n${
      tags || "• Aucun hashtag utilisé sur la période."
    }${sugg ? `\n\n**Suggestions tendance:** ${sugg}` : ""}`;
  }
  if (toolName === "analyze_sentiment") {
    const a = result.analysis || {};
    const terms = (a.key_terms || []).map((t: string) => `\`${t}\``).join(", ");
    const score = typeof a.score === "number" ? a.score.toFixed(2) : "—";
    return ` **Sentiment des commentaires** (${result.commentCount} commentaires):\n• Polarité: **${a.polarity || "—"}** (score ${score})\n• Termes clés: ${terms || "—"}\n\n${a.summary || ""}`;
  }
  if (toolName === "summarize_thread") {
    const a = result.analysis || {};
    const points = (a.key_points || []).map((p: string) => `• ${p}`).join("\n");
    const clashes = (a.disagreements || [])
      .map((p: string) => `• ${p}`)
      .join("\n");
    return ` **Résumé du fil** (${result.commentCount} commentaires):\n\n${
      a.summary || ""
    }${points ? `\n\n**Points clés:**\n${points}` : ""}${
      clashes ? `\n\n**Désaccords:**\n${clashes}` : ""
    }`;
  }
  if (toolName === "adapt_post") {
    const limit = result.withinLimit
      ? `${result.characterCount} caractères`
      : ` ${result.characterCount} caractères (max ${result.maxLength})`;
    return ` **Version ${result.networkName}** (${limit}):\n\n${result.adapted}`;
  }
  if (toolName === "generate_variants") {
    const list = (result.variants || [])
      .map(
        (v: any, i: number) =>
          `**${i + 1}.** ${v.hook}${v.angle ? `\n _Angle: ${v.angle}_` : ""}`
      )
      .join("\n\n");
    return ` **3 accroches alternatives** (style ${result.tone}):\n\n${list}`;
  }
  if (toolName === "generate_caption") {
    const tags = (result.hashtags || []).join(" ");
    return ` **Légende proposée**:\n\n${result.caption}${
      result.callToAction ? `\n\n${result.callToAction}` : ""
    }${tags ? `\n\n${tags}` : ""}`;
  }
  if (toolName === "compare_models") {
    const a = result.modelA || {};
    const b = result.modelB || {};
    return ` **Comparaison sur le même prompt**:\n\n**${a.model}** — ${a.latencyMs} ms · ${a.responseLength} caractères\n${a.response || "(vide)"}\n\n---\n\n**${b.model}** — ${b.latencyMs} ms · ${b.responseLength} caractères\n${b.response || "(vide)"}`;
  }
  return " Action effectuée.";
}

// ── Contexte de post joint à une question mAI ────────────────────────────
// Le post est transmis avec ses statistiques, ses premiers commentaires et
// ses médias. Les images sont jointes comme FICHIERS (octets récupérés puis
// encodés en base64 data-URL), jamais comme simples URLs.
