// @ts-nocheck
/** Période optionnelle en fin de commande ("/audience 90d", "/hashtags 7j", "... 12m"). */
export function parsePeriodArg(raw: string): "7d" | "30d" | "90d" | "12m" {
  const m = String(raw)
    .toLowerCase()
    .match(/(?:^|\s)(7d|30d|90d|12m|7j|30j|90j|1an|an)\s*$/);
  if (!m) return "30d";
  const v = m[1];
  if (v === "7d" || v === "7j") return "7d";
  if (v === "90d" || v === "90j") return "90d";
  if (v === "12m" || v === "1an" || v === "an") return "12m";
  return "30d";
}

export function detectTool(
  cleanMsg: string
): { toolToRun: string; toolArgs: any } | null {
  const lower = cleanMsg.toLowerCase();
  if (
    lower.startsWith("/image") ||
    lower.startsWith("@image") ||
    lower.startsWith("/draw") ||
    lower.startsWith("@draw") ||
    lower.startsWith("@generate_image") ||
    lower.startsWith("génère une image")
  ) {
    const prompt = cleanMsg
      .replace(
        /^([/@](image|draw|generate_image)|(génère|crée)\s*(une image|l'image)?)\s*:?\s*/i,
        ""
      )
      .trim();
    return {
      toolArgs: {
        prompt: prompt || "Création artistique numérique minimaliste",
      },
      toolToRun: "generate_vibe_image",
    };
  }
  if (
    lower.startsWith("/search") ||
    lower.startsWith("@search") ||
    lower.startsWith("/recherche") ||
    lower.startsWith("@recherche") ||
    lower.startsWith("@web")
  ) {
    const q = cleanMsg
      .replace(/^[/@](search|recherche|web)\s*:?\s*/i, "")
      .trim();
    return {
      toolArgs: { query: q || "Intelligence artificielle 2026" },
      toolToRun: "search_web",
    };
  }
  if (
    lower.startsWith("/fact_check") ||
    lower.startsWith("@fact_check") ||
    lower.startsWith("/verifier") ||
    lower.startsWith("@verifier")
  ) {
    const s = cleanMsg
      .replace(/^[/@](fact_check|verifier)\s*:?\s*/i, "")
      .trim();
    return { toolArgs: { statement: s || cleanMsg }, toolToRun: "fact_check" };
  }
  if (
    lower.startsWith("/rewrite") ||
    lower.startsWith("@rewrite") ||
    lower.startsWith("/reformuler") ||
    lower.startsWith("@reformuler") ||
    lower.startsWith("@style")
  ) {
    const words = cleanMsg
      .replace(/^[/@](rewrite|reformuler|style)\s*:?\s*/i, "")
      .trim()
      .split(/\s+/);
    const style = ["viral", "pro", "humour", "concis", "poétique"].includes(
      words[0]?.toLowerCase()
    )
      ? words.shift()
      : "viral";
    return {
      toolArgs: { style, text: words.join(" ") || cleanMsg },
      toolToRun: "rewrite_post",
    };
  }
  if (
    lower.startsWith("/translate") ||
    lower.startsWith("@translate") ||
    lower.startsWith("/traduire") ||
    lower.startsWith("@traduire")
  ) {
    const words = cleanMsg
      .replace(/^[/@](translate|traduire)\s*:?\s*/i, "")
      .trim()
      .split(/\s+/);
    const lang = words[0] || "anglais";
    words.shift();
    return {
      toolArgs: { target_language: lang, text: words.join(" ") || cleanMsg },
      toolToRun: "translate",
    };
  }
  if (
    lower.startsWith("/publish") ||
    lower.startsWith("@publish") ||
    lower.startsWith("/publier") ||
    lower.startsWith("@publier") ||
    lower.startsWith("@post") ||
    lower.startsWith("publie ")
  ) {
    const textMatch = cleanMsg
      .replace(/^([/@](publish|publier|post)|(publie|poste))\s*:?\s*/i, "")
      .trim();
    return {
      toolArgs: { content: textMatch || cleanMsg },
      toolToRun: "create_post",
    };
  }
  if (
    lower.startsWith("/delete_post") ||
    lower.startsWith("@delete_post") ||
    lower.startsWith("/supprimer")
  ) {
    const raw = cleanMsg
      .replace(/^[/@](delete_post|supprimer)\s*:?\s*/i, "")
      .trim();
    const m = raw.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
    if (m) return { toolArgs: { post_id: m[0] }, toolToRun: "delete_post" };
    return null;
  }
  if (
    lower.startsWith("/find") ||
    lower.startsWith("@find") ||
    lower.includes("cherche des posts") ||
    lower.includes("recherche des posts")
  ) {
    const q = cleanMsg.replace(/^[/@]find\s*:?\s*/i, "").trim();
    return { toolArgs: { query: q || cleanMsg }, toolToRun: "search_posts" };
  }
  if (
    lower.startsWith("/profile") ||
    lower.startsWith("@profile") ||
    lower.includes("modifie mon profil") ||
    lower.includes("change ma bio")
  ) {
    const raw = cleanMsg.replace(/^[/@]profile\s*:?\s*/i, "").trim();
    // Format: /profile display_name: X bio: Y (approbation requise côté chat)
    const dn = raw.match(/display_name\s*:\s*([^,;]+)/i);
    const bio = raw.match(/bio\s*:\s*([\s\S]+)/i);
    const args: Record<string, string> = {};
    if (dn) args.display_name = dn[1].trim();
    if (bio) args.bio = bio[1].trim();
    if (args.display_name || args.bio) {
      return { toolArgs: args, toolToRun: "update_profile" };
    }
    return null;
  }
  if (
    lower.startsWith("/follow") ||
    lower.startsWith("@follow") ||
    lower.startsWith("/suivre") ||
    lower.startsWith("@suivre")
  ) {
    const target = cleanMsg
      .replace(/^[/@](follow|suivre)\s*:?\s*/i, "")
      .trim()
      .replace(/^@/, "");
    if (target) {
      return { toolArgs: { username: target }, toolToRun: "follow_user" };
    }
  }
  if (
    lower.startsWith("/trends") ||
    lower.startsWith("@trends") ||
    lower.startsWith("/tendances") ||
    lower.startsWith("@tendances")
  ) {
    return { toolArgs: {}, toolToRun: "analyze_trends" };
  }
  // ── Outils d'analyse avancée ─────────────────────────────────────────────
  // Blocs placés AVANT /dm et /analyze: leurs préfixes (/dmstats, /analyze_stats)
  // commencent par /dm et /analyze et seraient capturés par les blocs plus bas.
  if (
    lower.startsWith("/analyze_stats") ||
    lower.startsWith("@analyze_stats") ||
    lower.includes("analyse mes stats") ||
    lower.includes("mes statistiques créateur")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "analyze_creator_stats",
    };
  }
  if (
    lower.startsWith("/audience") ||
    lower.startsWith("@audience") ||
    lower.includes("mon audience") ||
    lower.includes("qui me regarde")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "analyze_audience",
    };
  }
  if (
    lower.startsWith("/besttime") ||
    lower.startsWith("@besttime") ||
    lower.includes("meilleur moment") ||
    lower.includes("quand publier")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "best_time_to_post",
    };
  }
  // `/comparer` est placé AVANT `/compare`: le préfixe `/compare` est plus
  // court et le capturerait sinon (comparaison de modèles vs comparaison de
  // périodes).
  if (
    lower.startsWith("/comparer") ||
    lower.startsWith("@comparer") ||
    lower.startsWith("/compare_modeles") ||
    lower.startsWith("/compare_models")
  ) {
    const raw = cleanMsg
      .replace(/^[/@](comparer|compare_modeles|compare_models)\s*:?\s*/i, "")
      .trim();
    // Deux modèles séparés par `|`, puis le prompt.
    //
    // Le séparateur est volontairement le seul `|`: un identifiant de
    // modèle contient lui-même `/` et `:` (ex. `poolside/laguna-xs-2.1:free`),
    // et les confondre avec le séparateur rendrait l'analyse impossible.
    const parts = raw.split("|");
    if (parts.length >= 2) {
      const modelA = parts[0].trim();
      const modelB = parts[1].trim();
      const prompt = parts.slice(2).join("|").trim() || raw;
      if (modelA && modelB) {
        return {
          toolArgs: {
            model_a: modelA,
            model_b: modelB,
            prompt,
          },
          toolToRun: "compare_models",
        };
      }
    }
    return null;
  }
  if (
    lower.startsWith("/compare") ||
    lower.startsWith("@compare") ||
    lower.includes("compare mes") ||
    lower.includes("vs la période")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "compare_periods",
    };
  }
  if (
    lower.startsWith("/predict") ||
    lower.startsWith("@predict") ||
    lower.includes("prédis") ||
    lower.includes("prévision")
  ) {
    const content = cleanMsg.replace(/^[/@]predict\s*:?\s*/i, "").trim();
    return {
      toolArgs: { content: content || cleanMsg },
      toolToRun: "predict_post_performance",
    };
  }
  if (
    lower.startsWith("/formats") ||
    lower.startsWith("@formats") ||
    lower.includes("mes formats") ||
    lower.includes("performance par format")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "analyze_content_performance",
    };
  }
  if (
    lower.startsWith("/dmstats") ||
    lower.startsWith("@dmstats") ||
    lower.includes("activité de messagerie")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "analyze_dm_activity",
    };
  }
  if (
    lower.startsWith("/bookstats") ||
    lower.startsWith("@bookstats") ||
    lower.includes("stats de mes livres")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "analyze_book_stats",
    };
  }
  if (
    lower.startsWith("/hashtags") ||
    lower.startsWith("@hashtags") ||
    lower.includes("mes hashtags")
  ) {
    return {
      toolArgs: { period: parsePeriodArg(cleanMsg) },
      toolToRun: "analyze_hashtags",
    };
  }
  if (
    lower.startsWith("/inspire") ||
    lower.startsWith("@inspire") ||
    lower.startsWith("/idee") ||
    lower.startsWith("@idee") ||
    lower.startsWith("/idée")
  ) {
    const topic = cleanMsg
      .replace(
        /^[/@](inspire|idee|idée)(-?moi)?\s*(sur|à propos de|about)?\s*:?\s*/i,
        ""
      )
      .trim();
    return {
      toolArgs: { style: "viral", topic: topic || "sujets d'actualité" },
      toolToRun: "suggest_post",
    };
  }
  if (
    lower.startsWith("/stats") ||
    lower.startsWith("@stats") ||
    lower.startsWith("/compte") ||
    lower.startsWith("@compte") ||
    lower.includes("mes stats") ||
    lower.includes("mon compte")
  ) {
    return { toolArgs: {}, toolToRun: "get_account_stats" };
  }
  if (
    lower.startsWith("/quotas") ||
    lower.startsWith("@quotas") ||
    lower.startsWith("/limites") ||
    lower.includes("mes quotas") ||
    lower.includes("mes limites")
  ) {
    return { toolArgs: {}, toolToRun: "check_quotas" };
  }
  if (
    lower.startsWith("/notifications") ||
    lower.startsWith("@notifications") ||
    lower.startsWith("/notifs") ||
    lower.startsWith("@notifs")
  ) {
    return { toolArgs: {}, toolToRun: "get_notifications" };
  }
  if (
    lower.startsWith("/like") ||
    lower.startsWith("@like") ||
    lower.startsWith("/liker") ||
    lower.startsWith("@liker") ||
    lower.startsWith("/unlike") ||
    lower.startsWith("@unlike")
  ) {
    const isUnlike = lower.startsWith("/unlike") || lower.startsWith("@unlike");
    const raw = cleanMsg
      .replace(/^[/@](like|liker|unlike)\s*:?\s*/i, "")
      .trim();
    const m = raw.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
    if (m) {
      return {
        toolArgs: { like: !isUnlike, post_id: m[0] },
        toolToRun: "like_post",
      };
    }
    if (raw) {
      return {
        toolArgs: { like: !isUnlike, post_id: raw.split(/\s+/)[0] },
        toolToRun: "like_post",
      };
    }
    return null;
  }
  if (
    lower.startsWith("/dm") ||
    lower.startsWith("@dm") ||
    lower.startsWith("/message") ||
    lower.startsWith("@message") ||
    lower.startsWith("/envoyer")
  ) {
    const raw = cleanMsg
      .replace(/^[/@](dm|message|envoyer)\s*:?\s*/i, "")
      .trim();
    const um = raw.match(/^@?([a-z0-9_]{1,30})\s+([\s\S]+)/i);
    if (um) {
      return {
        toolArgs: { content: um[2].trim(), username: um[1] },
        toolToRun: "send_message",
      };
    }
    return null;
  }
  if (
    lower.startsWith("/settings") ||
    lower.startsWith("@settings") ||
    lower.startsWith("/parametres") ||
    lower.startsWith("@parametres") ||
    lower.startsWith("/paramètres") ||
    lower.startsWith("/reglage")
  ) {
    const raw = cleanMsg
      .replace(
        /^[/@](settings|parametres|paramètres|reglage|reglages)\s*:?\s*/i,
        ""
      )
      .trim();
    // Format simple: /settings theme dark /settings langue fr /settings fil trending
    const parts = raw.split(/\s+/);
    const key = (parts[0] || "").toLowerCase();
    const valRaw = parts.slice(1).join(" ").trim();
    const map: Record<string, string> = {
      dark: "dark",
      fil: "feed_default_mode",
      lang: "ui_language",
      langue: "ui_language",
      light: "light",
      mode: "feed_default_mode",
      theme: "theme_preference",
    };
    if (map[key]) {
      const field = map[key];
      let v: any = valRaw;
      if (
        field === "theme_preference" &&
        ["dark", "light", "auto"].includes(valRaw.toLowerCase())
      ) {
        v = valRaw.toLowerCase();
      } else if (
        field === "feed_default_mode" &&
        ["for_you", "following", "trending"].includes(valRaw.toLowerCase())
      ) {
        v = valRaw.toLowerCase();
      }
      if (v) return { toolArgs: { [field]: v }, toolToRun: "update_settings" };
    }
    if (
      raw.toLowerCase().includes("auto_approve") ||
      raw.toLowerCase().includes("approbation")
    ) {
      const on = /on|oui|true|activer/i.test(raw);
      return {
        toolArgs: { mai_auto_approve_tools: on },
        toolToRun: "update_settings",
      };
    }
    return null;
  }
  if (
    lower.startsWith("/bookmark") ||
    lower.startsWith("@bookmark") ||
    lower.startsWith("/favori") ||
    lower.startsWith("@favori") ||
    lower.startsWith("/save")
  ) {
    const raw = cleanMsg
      .replace(/^[/@](bookmark|favori|favoris|save)\s*:?\s*/i, "")
      .trim();
    const m = raw.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
    if (m) return { toolArgs: { post_id: m[0] }, toolToRun: "bookmark_post" };
    if (raw) {
      return {
        toolArgs: { post_id: raw.split(/\s+/)[0] },
        toolToRun: "bookmark_post",
      };
    }
    return null;
  }
  if (
    lower.startsWith("/repost") ||
    lower.startsWith("@repost") ||
    lower.startsWith("/republier")
  ) {
    const raw = cleanMsg.replace(/^[/@](repost|republier)\s*:?\s*/i, "").trim();
    const m = raw.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
    if (m) return { toolArgs: { post_id: m[0] }, toolToRun: "repost_post" };
    if (raw) {
      return {
        toolArgs: { post_id: raw.split(/\s+/)[0] },
        toolToRun: "repost_post",
      };
    }
    return null;
  }
  if (
    lower.startsWith("/comment") ||
    lower.startsWith("@comment") ||
    lower.startsWith("/commenter") ||
    lower.startsWith("/reply")
  ) {
    const raw = cleanMsg
      .replace(/^[/@](comment|commenter|commentaire|reply)\s*:?\s*/i, "")
      .trim();
    const m = raw.match(
      /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+([\s\S]+)/i
    );
    if (m) {
      return {
        toolArgs: { content: m[2].trim(), post_id: m[1] },
        toolToRun: "comment_post",
      };
    }
    return null;
  }
  if (
    lower.startsWith("/analyze") ||
    lower.startsWith("@analyze") ||
    lower.startsWith("/analyse") ||
    lower.startsWith("/poststats") ||
    lower.startsWith("/vues")
  ) {
    const m = cleanMsg.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
    if (m) return { toolArgs: { post_id: m[0] }, toolToRun: "get_post_stats" };
    return null;
  }

  // ── Outils créatifs & analytiques (vibe-mai-creative.ts) ──────────────
  // Placés en fin de fonction: leurs préfixes (`/sentiment`, `/resume`,
  // `/adapter`, `/variantes`, `/legende`) ne sont capturés par aucun bloc
  // précédent, à l'exception de `/comparer` traité plus haut.

  // `/sentiment`: UUID du post → analyse de sentiment des commentaires.
  if (lower.startsWith("/sentiment") || lower.startsWith("@sentiment")) {
    const m = cleanMsg.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
    if (m) {
      return { toolArgs: { post_id: m[0] }, toolToRun: "analyze_sentiment" };
    }
    return null;
  }

  // `/resume`: UUID du post → synthèse du fil de commentaires.
  if (
    lower.startsWith("/resume") ||
    lower.startsWith("@resume") ||
    lower.startsWith("/resumer") ||
    lower.startsWith("@resumer")
  ) {
    const m = cleanMsg.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
    if (m) {
      return { toolArgs: { post_id: m[0] }, toolToRun: "summarize_thread" };
    }
    return null;
  }

  // `/adapter x <texte>`: réécrit le post pour un réseau.
  if (lower.startsWith("/adapter") || lower.startsWith("@adapter")) {
    const raw = cleanMsg.replace(/^[/@]adapter\s*:?\s*/i, "").trim();
    const words = raw.split(/\s+/);
    const known = ["x", "twitter", "instagram", "insta", "linkedin"];
    const chosen = known.includes(words[0]?.toLowerCase())
      ? words.shift()
      : undefined;
    const network = chosen ?? "x";
    const text = words.join(" ").trim();
    if (!text) return null;
    return {
      toolArgs: { network: network.toLowerCase(), text },
      toolToRun: "adapt_post",
    };
  }

  // `/variantes <texte>`: 3 accroches alternatives.
  if (lower.startsWith("/variantes") || lower.startsWith("@variantes")) {
    const raw = cleanMsg.replace(/^[/@]variantes\s*:?\s*/i, "").trim();
    const words = raw.split(/\s+/);
    const tones = ["viral", "pro", "humour", "concis", "poétique"];
    const tone = tones.includes(words[0]?.toLowerCase())
      ? words.shift()?.toLowerCase() || "viral"
      : "viral";
    const text = words.join(" ").trim();
    if (!text) return null;
    return { toolArgs: { text, tone }, toolToRun: "generate_variants" };
  }

  // `/legende <visuel>`: légende + hashtags.
  if (lower.startsWith("/legende") || lower.startsWith("@legende")) {
    const raw = cleanMsg.replace(/^[/@]legende\s*:?\s*/i, "").trim();
    if (!raw) return null;
    return {
      toolArgs: { text: raw },
      toolToRun: "generate_caption",
    };
  }
  return null;
}

