import type {
  Post,
  Profile,
  DirectMessage,
  DMConversation,
  NotificationItem,
  MAIQuotas,
  MAIConversationSummary,
  MaiToolCall,
  UserSettings,
  User,
  Story,
  StoryAuthor,
  StoryQuota,
  StorySticker,
  StoryViewer,
} from "../types/vibe";
import { API_BASE, ApiServiceBase, type TranslateResult } from "./api-base";

export class ApiServiceSocial extends ApiServiceBase {
  // ─────────────────────────────────────────────
  // DIRECT MESSAGES (DMs)
  // ─────────────────────────────────────────────
  public static async getConversations(): Promise<{ conversations: DMConversation[] }> {
    return this.cachedRequest('/v1/dms/conversations', 8000);
  }

  public static async getMessages(partnerId: string | number): Promise<{ messages: DirectMessage[]; pinned_messages?: DirectMessage[] }> {
    return this.cachedRequest(`/v1/dms/messages/${partnerId}`, 5000);
  }

  public static async sendMessage(recipient_id: string | number, content: string, reply_to_id?: string, send_at?: string, conversation_id?: string, forwarded_from?: { message_id: string } | null, attached_post_id?: string): Promise<{ success: boolean; message: DirectMessage; scheduled?: boolean }> {
    this.invalidateCache('/dms/');
    const body = JSON.stringify({ recipient_id, content, reply_to_id, send_at, conversation_id, forwarded_from, attached_post_id });
    return this.request('/v1/dms/messages', { method: 'POST', body });
  }

  // ─────────────────────────────────────────────
  // MESSAGES DE GROUPE (migration 019)
  // ─────────────────────────────────────────────
  /** Crée un groupe dont le créateur devient admin. */
  public static async createGroup(name: string, memberIds: Array<string | number>): Promise<{ success: boolean; conversation_id: string; name: string; member_count: number }> {
    this.invalidateCache('/dms/');
    return this.request('/v1/dms/groups', {
      method: 'POST',
      body: JSON.stringify({ name, member_ids: memberIds }),
    });
  }

  /** Ajoute des membres (admin) — les ajoutés récupèrent tout l'historique. */
  public static async addGroupMembers(groupId: string, memberIds: Array<string | number>): Promise<{ success: boolean; added: number }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/groups/${groupId}/members`, {
      method: 'POST',
      body: JSON.stringify({ member_ids: memberIds }),
    });
  }

  /** Retire un membre (admin) ou quitte le groupe soi-même. */
  public static async removeGroupMember(groupId: string, userId: string | number): Promise<{ success: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/groups/${groupId}/members/${userId}`, { method: 'DELETE' });
  }

  /** Détails d'un groupe (nom, membres, rôle admin). */
  public static async getGroup(groupId: string): Promise<{ group: { id: string; group_name: string; group_avatar_url?: string; created_by: string; is_admin: boolean; members: Array<{ user_id: string; username: string; display_name?: string; avatar_url?: string; role: string; joined_at: string }> } }> {
    return this.request(`/v1/dms/groups/${groupId}`);
  }

  /** Met à jour le groupe (admin) : nom et/ou photo. */
  public static async updateGroup(groupId: string, data: { name?: string; avatar_url?: string | null }): Promise<{ success: boolean; group?: { group_name: string; group_avatar_url: string | null } }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/groups/${groupId}`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Supprime définitivement le groupe (admin). */
  public static async deleteGroup(groupId: string): Promise<{ success: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/groups/${groupId}`, { method: 'DELETE' });
  }

  /** Transfère le rôle d'administrateur du groupe à un membre. */
  public static async transferGroupAdmin(groupId: string, userId: string | number): Promise<{ success: boolean; new_admin: number }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/groups/${groupId}/members/${userId}/transfer-admin`, { method: 'POST' });
  }

  /** Masque un message pour soi uniquement (« supprimer pour moi »). */
  public static async hideMessage(messageId: string): Promise<{ success: boolean; hidden: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/messages/${messageId}/hide`, { method: 'POST' });
  }

  /** Mémorise côté serveur une traduction de message (max 3 langues). */
  public static async saveMessageTranslation(messageId: string, lang: string, text: string, detected?: string | null): Promise<{ success: boolean; translations: Record<string, { text: string; detected?: string | null; at?: string }> }> {
    return this.request(`/v1/dms/messages/${messageId}/translations`, {
      method: 'POST',
      body: JSON.stringify({ lang, text, detected }),
    });
  }

  /** Catalogue des outils mAI (lib/tools/index.json, filtré par réglages). */
  public static async getMAITools(): Promise<{ tools: Array<{ id: string; name: string; slash_command: string; mention_tag: string; description: string; icon_name: string; category: string; sensitive: boolean }> }> {
    return this.request('/v1/mai/tools');
  }

  /** Enregistre la liste des outils mAI activés (Paramètres → Outils mAI). */
  public static async updateMAITools(enabledToolIds: string[]): Promise<{ success: boolean; enabled_tool_ids: string[] }> {
    return this.request('/v1/mai/tools', {
      method: 'POST',
      body: JSON.stringify({ enabled_tool_ids: enabledToolIds }),
    });
  }

  public static async reactToMessage(messageId: string, emoji: string): Promise<{ success: boolean; reacted: boolean; reactions: { emoji: string; count: number; mine: boolean }[] }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/messages/${messageId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  }

  public static async generateDMReply(
    partnerId: string | number,
    draft?: string,
    preset: 'improve' | 'shorten' | 'extend' | 'tone' | 'custom' = 'improve',
    customPrompt?: string,
    tone?: string
  ): Promise<{ success: boolean; suggestion: string }> {
    const payload: Record<string, unknown> = { partner_id: partnerId, draft: draft || '', preset };
    if (preset === 'custom' && customPrompt) payload.custom_prompt = customPrompt;
    if (preset === 'tone' && tone) payload.tone = tone;
    try {
      return await this.request('/v1/dms/suggest-reply', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (error: any) {
      // Une ancienne route de génération n'est essayée que si la première a
      // réellement disparu ; jamais après un 401/429/500 ou une erreur réseau.
      if (!this.shouldRetryVibeAlias(error)) throw error;
      return this.request(`/v1/dms/generate-reply/${partnerId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
  }

  // ─────────────────────────────────────────────
  // DMs — MODÉRATION : blocage, signalement, suppression, renommage
  // ─────────────────────────────────────────────
  public static async blockUser(userId: string | number): Promise<{ success: boolean }> {
    return this.request('/v1/dms/block', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId }),
    });
  }

  public static async unblockUser(userId: string | number): Promise<{ success: boolean }> {
    return this.request('/v1/dms/unblock', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId }),
    });
  }

  public static async getBlockedUsers(): Promise<{ blocked: Array<{ id: string; blocked_user_id: string; blocked_username?: string; blocked_display_name?: string; blocked_avatar_url?: string; created_at: string }> }> {
    return this.request('/v1/dms/blocked');
  }

  // ─────────────────────────────────────────────
  // MUTE — masquage silencieux (posts + notifications, invisible pour l'autre)
  // ─────────────────────────────────────────────
  public static async muteUser(username: string, muted: boolean): Promise<{ success: boolean; muted: boolean }> {
    const clean = username.trim().replace(/^@/, '');
    return this.request(`/v1/users/${encodeURIComponent(clean)}/mute`, {
      method: 'POST',
      body: JSON.stringify({ muted }),
    });
  }

  public static async getMutedUsers(): Promise<{ muted: Array<{ id: string; muted_user_id: string; muted_username?: string; muted_display_name?: string; muted_avatar_url?: string; created_at: string }> }> {
    return this.request('/v1/users/muted');
  }

  public static async reportConversation(
    partnerId: string | number,
    reason: string,
    messageId?: string
  ): Promise<{ success: boolean }> {
    return this.request('/v1/dms/report', {
      method: 'POST',
      body: JSON.stringify({ reported_user_id: partnerId, reason, message_id: messageId }),
    });
  }

  public static async renameConversation(partnerId: string | number, customName: string): Promise<{ success: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/conversations/${partnerId}/rename`, {
      method: 'POST',
      body: JSON.stringify({ name: customName }),
    });
  }

  public static async deleteConversation(partnerId: string | number): Promise<{ success: boolean }> {
    return this.request(`/v1/dms/conversations/${partnerId}`, { method: 'DELETE' });
  }

  public static async deleteMessage(messageId: string): Promise<{ success: boolean }> {
    return this.request(`/v1/dms/messages/${messageId}`, { method: 'DELETE' });
  }

  public static async editMessage(messageId: string, content: string): Promise<{ success: boolean; message: DirectMessage }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    });
  }

  /** Heartbeat « en train d'écrire » d'un DM (throttlé côté appelant). */
  public static async sendTyping(partnerId: string | number, typing: boolean = true): Promise<void> {
    const payload = JSON.stringify({ partner_id: partnerId, typing });
    await this.request('/v1/dms/typing', { method: 'POST', body: payload });
  }

  // ─────────────────────────────────────────────
  // AUDIENCE — CERCLE PRIVÉ (visibilité des posts)
  // ─────────────────────────────────────────────
  public static async getCircle(): Promise<{ members: Array<{ id: string | number; username: string; display_name?: string; avatar_url?: string; is_verified?: boolean; added_at?: string }> }> {
    return this.cachedRequest('/v1/circle', 20000);
  }

  public static async addToCircle(username: string): Promise<{ success: boolean }> {
    this.invalidateCache('/circle');
    return this.request(`/v1/circle/${encodeURIComponent(username)}`, { method: 'POST' });
  }

  public static async removeFromCircle(username: string): Promise<{ success: boolean }> {
    this.invalidateCache('/circle');
    return this.request(`/v1/circle/${encodeURIComponent(username)}`, { method: 'DELETE' });
  }

  /** @username est-il dans mon cercle ? (état du bouton sur les profils) */
  public static async checkCircle(username: string): Promise<{ in_circle: boolean }> {
    return this.request(`/v1/circle/check/${encodeURIComponent(username)}`);
  }

  // ─────────────────────────────────────────────
  // AI TEXT TOOLS (composer : continuation Tab, orthographe, allonger, ton)
  // ─────────────────────────────────────────────
  public static async aiTransformText(
    text: string,
    action: 'complete' | 'fix_spelling' | 'lengthen' | 'shorten' | 'tone',
    tone?: string
  ): Promise<{ success: boolean; text: string }> {
    const payload = JSON.stringify({ text, action, tone });
    return this.request('/v1/ai/text', { method: 'POST', body: payload });
  }

  /** Traduction d'une publication (DeepL, repli mAI côté serveur, cache inclus). */
  public static async translatePost(postId: string, targetLang: string): Promise<TranslateResult> {
    const payload = JSON.stringify({ post_id: postId, target_lang: targetLang });
    return this.request('/v1/translate', { method: 'POST', body: payload });
  }

  /** Traduction d'un commentaire/réponse (DeepL, repli mAI côté serveur). */
  public static async translateComment(commentId: string, targetLang: string): Promise<TranslateResult> {
    const payload = JSON.stringify({ comment_id: commentId, target_lang: targetLang });
    return this.request('/v1/translate', { method: 'POST', body: payload });
  }

  // ─────────────────────────────────────────────
  // SPEECH — lecture vocale des posts/fils (mini-lecteur audio flottant)
  // ─────────────────────────────────────────────
  public static async getSpeechVoices(): Promise<{ voices: Array<{ id: string; name: string; gender?: string; languages?: string[] }> }> {
    const extract = (res: any) => ({ voices: res?.voices || res?.data || (Array.isArray(res) ? res : []) });
    return extract(await this.request('/v1/speech/voices'));
  }

  /** Synthèse vocale d'un texte → URL de lecture (data URL audio). */
  public static async textToSpeech(text: string, voice?: string): Promise<{ url: string }> {
    const payload = JSON.stringify({
      input: text,
      model: 'deepgram/flux-tts:free',
      voice: voice || undefined,
      return_json: true,
    });

    // Les alias /api/vibe sont ajoutés par request() après un 404/405.
    const endpoints = ['/v1/speech', '/speech', '/v1/audio/speech'];
    let lastError: any = null;

    for (const ep of endpoints) {
      try {
        const json = await this.request<any>(ep, {
          method: 'POST',
          body: payload,
        });
        const audioUrl = json?.audio_url || json?.audioContent;
        if (audioUrl) {
          return { url: audioUrl };
        }
      } catch (err: any) {
        // Les variantes TTS ne sont essayées que si la route précédente a
        // disparu ; ne pas rejouer une génération après une erreur métier/réseau.
        if (!this.shouldRetryVibeAlias(err)) throw err;
        lastError = err;
      }
    }
    throw lastError || new Error('Réponse audio invalide.');
  }

  // ─────────────────────────────────────────────
  // mAI & AI MODELS
  // ─────────────────────────────────────────────
  public static async getModels(): Promise<{ models: Array<{ id: string; name: string; description: string; contextWindow?: number; provider?: string }> }> {
    try {
      const res = await this.request<{ data?: any[]; models?: any[] }>('/v1/models');
      const list = res.data || res.models || [];
      if (Array.isArray(list) && list.length > 0) {
        const formatted = list.map((m: any) => {
          const rawName = m.name || m.id;
          // Nettoyer le nom si format "Fournisseur: Nom"
          const cleanName = rawName.includes(': ') ? rawName.split(': ')[1] : rawName;
          return {
            id: m.id,
            name: cleanName,
            description: m.description || '',
            contextWindow: m.maxContext || m.context_length || m.contextWindow || 128000,
            provider: m.owned_by || m.provider || (m.id.includes('/') ? m.id.split('/')[0] : 'mAI'),
          };
        });
        const lagunaIdx = formatted.findIndex((m) => m.id === 'poolside/laguna-xs-2.1:free');
        if (lagunaIdx > 0) {
          const [laguna] = formatted.splice(lagunaIdx, 1);
          formatted.unshift(laguna);
        } else if (lagunaIdx === -1) {
          formatted.unshift({
            id: 'poolside/laguna-xs-2.1:free',
            name: 'Laguna XS 2.1',
            description: 'Modèle IA par défaut haute performance',
            contextWindow: 128000,
            provider: 'Poolside',
          });
        }
        return { models: formatted };
      }
      return {
        models: [
          { id: 'poolside/laguna-xs-2.1:free', name: 'Laguna XS 2.1', description: 'Modèle IA par défaut haute performance', provider: 'Poolside' },
          { id: 'mai-1.5-apex', name: 'mAI 1.5 Apex', description: 'Modèle IA d\'élite mAI — Raisonnement profond & Vision', provider: 'mDevsLabs' },
          { id: 'mai-1.5-light', name: 'mAI 1.5 Light', description: 'Modèle agile mAI ultra-rapide', provider: 'mDevsLabs' },
          { id: 'google/gemini-2.5-flash:free', name: 'Gemini 2.5 Flash', description: 'Vitesse instantanée et compréhension multimodale', provider: 'Google' },
          { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B Instruct', description: 'Compétences avancées de logique et programmation', provider: 'Meta' },
          { id: 'deepseek/deepseek-r1:free', name: 'DeepSeek R1', description: 'Raisonnement mathématique et logique complexe', provider: 'DeepSeek' },
          { id: 'qwen/qwen-2.5-coder-32b-instruct:free', name: 'Qwen 2.5 Coder 32B', description: 'Modèle de code spécialisé de haute précision', provider: 'Qwen' },
        ],
      };
    } catch {
      return {
        models: [
          { id: 'poolside/laguna-xs-2.1:free', name: 'Laguna XS 2.1', description: 'Modèle IA par défaut haute performance', provider: 'Poolside' },
          { id: 'mai-1.5-apex', name: 'mAI 1.5 Apex', description: 'Modèle IA d\'élite mAI — Raisonnement profond & Vision', provider: 'mDevsLabs' },
          { id: 'mai-1.5-light', name: 'mAI 1.5 Light', description: 'Modèle agile mAI ultra-rapide', provider: 'mDevsLabs' },
          { id: 'google/gemini-2.5-flash:free', name: 'Gemini 2.5 Flash', description: 'Vitesse instantanée et compréhension multimodale', provider: 'Google' },
          { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B Instruct', description: 'Compétences avancées de logique et programmation', provider: 'Meta' },
          { id: 'deepseek/deepseek-r1:free', name: 'DeepSeek R1', description: 'Raisonnement mathématique et logique complexe', provider: 'DeepSeek' },
          { id: 'qwen/qwen-2.5-coder-32b-instruct:free', name: 'Qwen 2.5 Coder 32B', description: 'Modèle de code spécialisé de haute précision', provider: 'Qwen' },
        ],
      };
    }
  }

  public static async chatMAI(
    message: string,
    execute_tool?: { name: string; args: any },
    model?: string,
    context?: { post_id?: string },
    conversationId?: string
  ): Promise<{
    reply: string;
    toolExecuted?: any;
    toolCalls?: MaiToolCall[];
    modelUsed?: string;
    requiresApproval?: boolean;
    pendingTool?: { name: string; args: any };
    conversation_id?: string | null;
    user_message_id?: string | null;
    assistant_message_id?: string | null;
  }> {
    const payload = { message, execute_tool, model, context, conversation_id: conversationId };
    return this.request('/v1/mai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Régénère la dernière réponse mAI de la conversation (sans rejouer tout le fil). */
  public static async regenerateMAI(opts?: { model?: string; postId?: string; conversationId?: string }): Promise<{ success: boolean; reply: string; message_id: string | null; modelUsed?: string; conversation_id?: string | null }> {
    const payload = JSON.stringify({
      model: opts?.model,
      context: opts?.postId ? { post_id: opts.postId } : undefined,
      conversation_id: opts?.conversationId,
    });
    return this.request('/v1/mai/regenerate', { method: 'POST', body: payload });
  }

  /** Historique d'une conversation mAI (persistance serveur, multi-conversations). */
  public static async getMAIHistory(conversationId?: string, limit?: number, offset?: number): Promise<{
    conversation_id: string | null;
    messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; tool_calls?: MaiToolCall[]; created_at: string }>;
    has_more?: boolean;
  }> {
    const params = new URLSearchParams();
    if (conversationId) params.set('conversation_id', conversationId);
    if (limit) params.set('limit', String(limit));
    if (offset) params.set('offset', String(offset));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request(`/v1/mai/history${qs}`);
  }

  /** Démarre une nouvelle conversation mAI (vide l'historique actif). */
  public static async newMAIConversation(): Promise<{ success: boolean; conversation_id: string }> {
    return this.request('/v1/mai/history/new', { method: 'POST' });
  }

  /** Liste des conversations mAI de l'utilisateur (page Studio). */
  public static async getMAIConversations(): Promise<{ success: boolean; conversations: MAIConversationSummary[] }> {
    return this.request('/v1/mai/conversations');
  }

  /** Renomme une conversation mAI. */
  public static async renameMAIConversation(conversationId: string, title: string): Promise<{ success: boolean; conversation: { id: string; title: string } }> {
    const body = JSON.stringify({ title });
    return this.request(`/v1/mai/conversations/${conversationId}/rename`, { method: 'POST', body });
  }

  /** Supprime une conversation mAI (messages en cascade). */
  public static async deleteMAIConversation(conversationId: string): Promise<{ success: boolean; deleted: string }> {
    return this.request(`/v1/mai/conversations/${conversationId}`, { method: 'DELETE' });
  }

  /** Duplique une conversation mAI (messages copiés). */
  public static async duplicateMAIConversation(conversationId: string): Promise<{ success: boolean; conversation_id: string }> {
    return this.request(`/v1/mai/conversations/${conversationId}/duplicate`, { method: 'POST' });
  }

  /** Exécute un outil mAI explicitement approuvé par l'utilisateur. */
  public static async executeMAITool(
    name: string,
    args: any = {},
    model?: string,
    approve: boolean = false,
    conversationId?: string
  ): Promise<{
    reply: string;
    toolExecuted?: any;
    toolCalls?: MaiToolCall[];
    modelUsed?: string;
    requiresApproval?: boolean;
    pendingTool?: { name: string; args: any };
    conversation_id?: string | null;
    assistant_message_id?: string | null;
  }> {
    const body = JSON.stringify({ name, args, model, approve, conversation_id: conversationId });
    return this.request('/v1/mai/execute-tool', { method: 'POST', body });
  }

  /** Refuse l'exécution d'un outil sensible (flux d'approbation persisté). */
  public static async refuseMAITool(
    name: string,
    args: any = {},
    conversationId?: string
  ): Promise<{ success: boolean; reply: string; toolCalls?: MaiToolCall[]; conversation_id?: string | null; message_id?: string | null }> {
    const body = JSON.stringify({ name, args, conversation_id: conversationId });
    return this.request('/v1/mai/tool-refused', { method: 'POST', body });
  }

  public static async getMAIQuotas(): Promise<MAIQuotas> {
    return this.request('/v1/mai/quotas');
  }

  public static async modulateText(text: string, tone: string = 'executive'): Promise<{ success: boolean; modulated: string }> {
    return this.request('/v1/mai/modulate', {
      method: 'POST',
      body: JSON.stringify({ text, tone }),
    });
  }

  // ─────────────────────────────────────────────
  // PROFILES & AVATAR SYNC
  // ─────────────────────────────────────────────
  public static async getProfile(username: string): Promise<{ profile: Profile; posts: Post[] }> {
    const cleanUser = username.trim().replace(/^@/, '');
    const endpoint = `/v1/profiles/${encodeURIComponent(cleanUser)}`;
    return this.cachedRequest(endpoint, 30000);
  }

  public static async updateProfile(data: Partial<Profile>): Promise<{ success: boolean }> {
    // Sans invalidation, le profil GET en cache (30 s) réaffichait l'ancien pseudo/tags après save
    this.invalidateCache('/profiles/');
    return this.request('/v1/profile/update', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public static async uploadAvatar(file: File): Promise<{ avatarUrl: string; success: boolean }> {
    return this.uploadWithFallback<{ avatarUrl: string; success: boolean }>(
      '/v1/upload-avatar',
      '/upload-avatar',
      'avatar',
      file,
      "Erreur lors de l'upload de l'avatar."
    );
  }

  public static async uploadFile(file: File): Promise<{ url: string; pathname: string; contentType: string }> {
    return this.uploadWithFallback<{ url: string; pathname: string; contentType: string }>(
      '/v1/upload-file',
      '/upload-file',
      'file',
      file,
      "Erreur lors de l'upload du fichier."
    );
  }

  public static async updateAvatar(avatarUrl: string): Promise<{ success: boolean; avatarUrl: string }> {
    return this.request('/v1/profile/avatar', {
      method: 'POST',
      body: JSON.stringify({ avatarUrl }),
    });
  }

  public static async toggleFollow(username: string): Promise<{ success: boolean; following: boolean }> {
    const cleanUser = username.trim().replace(/^@/, '');
    return this.request(`/v1/profiles/${encodeURIComponent(cleanUser)}/follow`, { method: 'POST' });
  }

  /** Statut de l'abonnement aux notifications de posts d'un compte. */
  public static async getPostSubscription(username: string): Promise<{ success: boolean; subscribed: boolean }> {
    const cleanUser = username.trim().replace(/^@/, '');
    return this.request(`/v1/profiles/${encodeURIComponent(cleanUser)}/subscribe`);
  }

  /** S'abonner / se désabonner aux notifications de posts d'un compte (toggle). */
  public static async togglePostSubscription(username: string): Promise<{ success: boolean; subscribed: boolean }> {
    const cleanUser = username.trim().replace(/^@/, '');
    return this.request(`/v1/profiles/${encodeURIComponent(cleanUser)}/subscribe`, { method: 'POST' });
  }

  // ─────────────────────────────────────────────
  // NOTIFICATIONS & SETTINGS
  // ─────────────────────────────────────────────
  public static async getNotifications(): Promise<{ notifications: NotificationItem[] }> {
    return this.request('/v1/notifications');
  }

  /** Badges légers : un seul appel, aucune liste chargée. */
  public static async getUnreadCounts(): Promise<{ unread_notifications: number; unread_messages: number }> {
    return this.request('/v1/notifications/unread_count');
  }

  public static async markNotificationsRead(): Promise<{ success: boolean }> {
    return this.request('/v1/notifications/read', { method: 'POST' });
  }

  public static async markNotificationRead(id: string, isRead = true): Promise<{ success: boolean }> {
    const payload = JSON.stringify({ id, is_read: isRead });
    try {
      return await this.request(`/v1/notifications/${encodeURIComponent(id)}/read`, {
        method: 'POST',
        body: payload,
      });
    } catch (error: any) {
      if (!this.shouldRetryVibeAlias(error)) throw error;
      return this.request('/v1/notifications/read', {
        method: 'POST',
        body: payload,
      });
    }
  }

  public static async deleteNotification(id: string): Promise<{ success: boolean }> {
    const payload = JSON.stringify({ id });
    try {
      return await this.request(`/v1/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (error: any) {
      if (!this.shouldRetryVibeAlias(error)) throw error;
      return this.request('/v1/notifications/delete', {
        method: 'POST',
        body: payload,
      });
    }
  }

  public static async clearAllNotifications(): Promise<{ success: boolean }> {
    try {
      return await this.request('/v1/notifications', { method: 'DELETE' });
    } catch (error: any) {
      if (!this.shouldRetryVibeAlias(error)) throw error;
      return this.request('/v1/notifications/delete', {
        method: 'POST',
        body: JSON.stringify({ all: true }),
      });
    }
  }

  public static async getSettings(): Promise<{ settings: UserSettings }> {
    return this.request('/v1/settings');
  }

  public static async updateSettings(settings: Partial<UserSettings>): Promise<{ success: boolean }> {
    return this.request('/v1/settings/update', {
      method: 'POST',
      body: JSON.stringify(settings),
    });
  }

  public static async exportData(): Promise<any> {
    return this.request('/v1/privacy/export');
  }

  // ─────────────────────────────────────────────
  // STORIES (v1/stories)
  // ─────────────────────────────────────────────
  public static storiesTrayEndpoint(): string {
    return '/v1/stories/tray';
  }

  public static async getStoriesTray(): Promise<{
    stories: StoryAuthor[];
    success: boolean;
  }> {
    return this.cachedRequest(this.storiesTrayEndpoint(), 15000);
  }

  public static async getStoryQuota(): Promise<StoryQuota> {
    return this.cachedRequest('/v1/stories/quota', 15000);
  }

  public static async getActiveStories(): Promise<{
    stories: Story[];
    success: boolean;
  }> {
    return this.cachedRequest('/v1/stories/active', 15000);
  }

  public static async getStoriesArchive(): Promise<{
    stories: Story[];
    success: boolean;
  }> {
    return this.cachedRequest('/v1/stories/archive', 60000);
  }

  public static async createStory(payload: {
    caption?: string;
    items: Array<{
      alt_text?: string;
      height?: number | null;
      media_type: 'image' | 'video';
      pathname: string;
      url: string;
      width?: number | null;
    }>;
    poll?: { options: string[]; question: string } | null;
    stickers?: StorySticker[];
    visibility?: 'followers' | 'public' | 'private';
  }): Promise<{ id: string; quota: StoryQuota; success: boolean }> {
    this.invalidateCache('/v1/stories');
    return this.request('/v1/stories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public static async patchStory(
    id: string,
    payload: { archived?: boolean; caption?: string; visibility?: string }
  ): Promise<{ id: string; success: boolean }> {
    this.invalidateCache('/v1/stories');
    return this.request(`/v1/stories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  public static async deleteStory(
    id: string
  ): Promise<{ id: string; success: boolean }> {
    this.invalidateCache('/v1/stories');
    return this.request(`/v1/stories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public static async viewStory(id: string): Promise<void> {
    try {
      await this.request(`/v1/stories/${encodeURIComponent(id)}/view`, {
        method: 'POST',
      });
    } catch {}
  }

  public static async reactStory(
    id: string,
    emoji: string
  ): Promise<{ emoji: string; success: boolean }> {
    return this.request(`/v1/stories/${encodeURIComponent(id)}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  }

  public static async voteStory(
    id: string,
    optionIndex: number
  ): Promise<{
    counts: number[];
    myVote: number;
    success: boolean;
    total: number;
  }> {
    this.invalidateCache('/v1/stories');
    return this.request(`/v1/stories/${encodeURIComponent(id)}/vote`, {
      method: 'POST',
      body: JSON.stringify({ option_index: optionIndex }),
    });
  }

  public static async getStoryViews(id: string): Promise<{
    count: number;
    success: boolean;
    viewers: StoryViewer[];
  }> {
    return this.cachedRequest(
      `/v1/stories/${encodeURIComponent(id)}/views`,
      10000
    );
  }
}
