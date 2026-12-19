/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — NOTIFICATIONS PAGE (src/pages/NotificationsPage.tsx)
 * Real-time notification center: dedicated Likes tab, post navigation & unread states
 * ============================================================================
 */

import {
  AlertCircleIcon as AlertCircle,
  BellIcon as Bell,
  BellOffIcon as BellOff,
  CheckIcon as Check,
  CheckCheckIcon as CheckCheck,
  FileTextIcon as FileText,
  HeartIcon as Heart,
  Loader2Icon as Loader2,
  MessageCircleIcon as MessageCircle,
  MessageSquareIcon as MessageSquare,
  QuoteIcon,
  RepeatIcon as Repeat,
  RotateCcwIcon as RotateCcw,
  SparklesIcon as Sparkles,
  Trash2Icon as Trash2,
  UserPlusIcon as UserPlus,
} from "@mdevs/icons";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { VerifiedBadge } from "@/components/vibe/common/VerifiedBadge";
import {
  DEFAULT_IDLE_DELAY_MS,
  useIdle,
  usePageVisible,
} from "@/hooks/use-idle";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import { useRealtimeConnected } from "@/lib/vibe/hooks/useRealtimeConnected";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import { AppStorage } from "@/lib/vibe/services/storageAdapter";
import type { NotificationItem } from "@/lib/vibe/types/vibe";
import { useNavigate } from "../router";

type PermissionState = "unsupported" | "default" | "granted" | "denied";

// Clés de persistance locale pour empêcher toute réapparition après suppression ou modification
const STORAGE_KEY_DELETED = "vibe_deleted_notifications";
const STORAGE_KEY_CLEARED_AT = "vibe_notifications_cleared_at";
const STORAGE_KEY_READ_OVERRIDES = "vibe_notifications_read_overrides";
const STORAGE_KEY_READ_ALL_AT = "vibe_notifications_read_all_at";

function getDeletedIds(): Set<string> {
  const list = AppStorage.getJSON<string[]>(STORAGE_KEY_DELETED, []);
  return new Set(Array.isArray(list) ? list : []);
}

function saveDeletedId(id: string) {
  const current = getDeletedIds();
  current.add(String(id));
  AppStorage.setJSON(STORAGE_KEY_DELETED, Array.from(current).slice(-500));
}

function getClearedAt(): number {
  const val = AppStorage.getItem(STORAGE_KEY_CLEARED_AT);
  return val ? Number.parseInt(val, 10) || 0 : 0;
}

function saveClearedAt(timestamp: number) {
  AppStorage.setItem(STORAGE_KEY_CLEARED_AT, String(timestamp));
}

function getReadOverrides(): Record<string, boolean> {
  return (
    AppStorage.getJSON<Record<string, boolean>>(
      STORAGE_KEY_READ_OVERRIDES,
      {}
    ) || {}
  );
}

function saveReadOverride(id: string, isRead: boolean) {
  const current = getReadOverrides();
  current[String(id)] = isRead;
  AppStorage.setJSON(STORAGE_KEY_READ_OVERRIDES, current);
}

function getReadAllAt(): number {
  const val = AppStorage.getItem(STORAGE_KEY_READ_ALL_AT);
  return val ? Number.parseInt(val, 10) || 0 : 0;
}

function saveReadAllAt(timestamp: number) {
  AppStorage.setItem(STORAGE_KEY_READ_ALL_AT, String(timestamp));
}

export const NotificationsPage: React.FC<{
  hydration?: import("@/lib/vibe/types/vibe").VibeHydrationSeed<unknown>;
}> = ({ hydration }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { confirm, confirmDialog } = useConfirmDialog();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<
    "all" | "messages" | "likes" | "mentions" | "verified"
  >("all");
  const [isLoading, setIsLoading] = useState(true);
  const [permission, setPermission] = useState<PermissionState>(() => {
    const state = NotificationService.getPermissionState();
    return state === "unsupported" ? "unsupported" : (state as PermissionState);
  });
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  // Filtrage client de secours : comptes masqués/bloqués (le serveur filtre
  // déjà, ce set protège contre un backend pas encore à jour)
  const [hiddenUsernames, setHiddenUsernames] = useState<Set<string>>(
    new Set()
  );

  useEffect(() => {
    Promise.all([
      ApiService.getMutedUsers().catch(() => ({ muted: [] })),
      ApiService.getBlockedUsers().catch(() => ({ blocked: [] })),
    ]).then(([mutedRes, blockedRes]) => {
      const names = new Set<string>();
      for (const m of mutedRes?.muted || []) {
        if ((m as any).muted_username)
          names.add(String((m as any).muted_username).toLowerCase());
      }
      for (const b of blockedRes?.blocked || []) {
        if (b.blocked_username)
          names.add(String(b.blocked_username).toLowerCase());
      }
      setHiddenUsernames(names);
    });
  }, []);

  // La liste a été lue en base par la page serveur ? On l'applique une seule
  // fois (premier écran) ; les rappels — SSE, intervalle, mark-read — doivent
  // voir l'autorité serveur, pas la graine.
  const seedConsumedRef = useRef(false);
  const notificationsSeed = useCallback((): {
    notifications: NotificationItem[];
  } | null => {
    if (!hydration?.data) {
      return null;
    }
    if (hydration.as !== null) {
      if (user && String(hydration.as) !== String(user.id ?? "")) {
        return null;
      }
    } else if (user) {
      return null;
    }
    const d = hydration.data as { notifications?: NotificationItem[] };
    return Array.isArray(d.notifications)
      ? { notifications: d.notifications }
      : null;
  }, [hydration, user]);

  const fetchNotifications = useCallback(async () => {
    try {
      let data: { notifications: NotificationItem[] } | null = null;
      if (!seedConsumedRef.current) {
        const seed = notificationsSeed();
        if (seed) {
          seedConsumedRef.current = true;
          data = seed;
        }
      }
      if (!data) {
        data = await ApiService.getNotifications();
      }
      const rawList: NotificationItem[] = Array.isArray(data?.notifications)
        ? data.notifications
        : [];

      const deletedIds = getDeletedIds();
      const clearedAt = getClearedAt();
      const readOverrides = getReadOverrides();
      const readAllAt = getReadAllAt();

      const filtered = rawList
        .filter((n) => {
          if (!n?.id) return false;
          if (deletedIds.has(String(n.id))) return false;
          if (clearedAt > 0 && new Date(n.created_at).getTime() <= clearedAt)
            return false;
          return true;
        })
        .map((n) => {
          const override = readOverrides[String(n.id)];
          if (override !== undefined) {
            return { ...n, is_read: override };
          }
          if (readAllAt > 0 && new Date(n.created_at).getTime() <= readAllAt) {
            return { ...n, is_read: true };
          }
          return n;
        });

      setNotifications(filtered);
    } catch {
      // Préserver l'état en cas de micro-coupure réseau
    } finally {
      setIsLoading(false);
    }
  }, [notificationsSeed]);

  const isVisible = usePageVisible();
  const isIdle = useIdle(DEFAULT_IDLE_DELAY_MS);
  const isRealtimeConnected = useRealtimeConnected();
  const canPoll = isVisible && !isIdle && !isRealtimeConnected;
  const wasActiveRef = useRef(isVisible && !isIdle);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    const active = isVisible && !isIdle;
    if (!wasActiveRef.current && active) {
      fetchNotifications();
    }
    wasActiveRef.current = active;
  }, [isVisible, isIdle, fetchNotifications]);

  useEffect(() => {
    // Temps réel via SSE : chaque notification est poussée par le serveur et
    // rediffusée en 'vibe:notification_received' (realtimeService).
    // Le filet de sécurité est coupé si SSE est connecté, onglet masqué ou inactif.
    const handleNotif = () => {
      if (!document.hidden) {
        fetchNotifications();
      }
    };
    window.addEventListener("vibe:notification_received", handleNotif);
    window.addEventListener("vibe:feed_refresh", handleNotif);

    const interval = canPoll
      ? setInterval(() => {
          if (!document.hidden) {
            fetchNotifications();
          }
        }, 300_000)
      : undefined;

    return () => {
      if (interval !== undefined) {
        clearInterval(interval);
      }
      window.removeEventListener("vibe:notification_received", handleNotif);
      window.removeEventListener("vibe:feed_refresh", handleNotif);
    };
  }, [canPoll, fetchNotifications]);

  const handleEnableNotifications = async () => {
    setIsRequestingPermission(true);
    try {
      const result = await NotificationService.requestPermission();
      setPermission(result as PermissionState);
    } finally {
      setIsRequestingPermission(false);
    }
  };

  const handleMarkAllAsRead = async () => {
    haptics.success();
    saveReadAllAt(Date.now());
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    window.dispatchEvent(
      new CustomEvent("vibe:realtime_unread", {
        detail: { unread_notifications: 0 },
      })
    );
    NotificationService.showInAppToast(
      "Notifications lues",
      "Toutes les notifications sont marquées comme lues.",
      "info"
    );
    try {
      await ApiService.markNotificationsRead();
    } catch (err) {
      console.warn("[Notifications] Error markAllRead:", err);
    }
  };

  const handleToggleRead = async (
    e: React.MouseEvent,
    notif: NotificationItem
  ) => {
    e.stopPropagation();
    haptics.light();
    const newStatus = !notif.is_read;
    saveReadOverride(notif.id, newStatus);
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, is_read: newStatus } : n))
    );
    try {
      await ApiService.markNotificationRead(notif.id, newStatus);
    } catch (err) {
      console.warn("[Notifications] Error markNotificationRead:", err);
    }
  };

  const handleDeleteOne = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    haptics.medium();
    saveDeletedId(id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    NotificationService.showInAppToast(
      "Notification supprimée",
      "La notification a bien été effacée.",
      "info"
    );
    try {
      await ApiService.deleteNotification(id);
    } catch (err) {
      console.warn("[Notifications] Error deleteNotification:", err);
    }
  };

  const handleClearAll = async () => {
    const ok = await confirm({
      confirmLabel: "Tout supprimer",
      message: "Votre liste de notifications sera vidée.",
      title: "Supprimer toutes les notifications ?",
      tone: "danger",
    });
    if (!ok) return;
    haptics.medium();
    saveClearedAt(Date.now());
    notifications.forEach((n) => saveDeletedId(n.id));
    setNotifications([]);
    window.dispatchEvent(
      new CustomEvent("vibe:realtime_unread", {
        detail: { unread_notifications: 0 },
      })
    );
    NotificationService.showInAppToast(
      "Notifications effacées",
      "Toutes les notifications ont été supprimées.",
      "info"
    );
    try {
      await ApiService.clearAllNotifications();
    } catch (err) {
      console.warn("[Notifications] Error clearAllNotifications:", err);
    }
  };

  const handleNotificationClick = (notif: NotificationItem) => {
    if (!notif.is_read) {
      saveReadOverride(notif.id, true);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      );
      ApiService.markNotificationRead(notif.id, true).catch(() => {});
    }
    // Cette page reste la vue Vibe de la liste : elle lit la source Vibe, pas
    // la table unifiée de l'hôte. Les deux restent COHÉRENTES parce que la
    // cloche mAI propage le « lu » à la source (route PATCH
    // /api/notifications/:id) — marquer lu ici, ou là, produit le même
    // état des deux côtés.
    if (notif.type === "dm") {
      navigate("/messages");
    } else if (notif.post_id) {
      navigate(`/post/${notif.post_id}`);
    } else if (notif.actor_username) {
      navigate(`/@${notif.actor_username}`);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case "dm":
        return <MessageCircle className="w-4 h-4 text-white" />;
      case "like":
      case "reaction":
        return <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />;
      case "repost":
        return <Repeat className="w-4 h-4 text-emerald-400" />;
      case "quote":
        return <QuoteIcon className="w-4 h-4 text-emerald-400" />;
      case "reply":
      case "mention":
        return <MessageSquare className="w-4 h-4 text-sky-400" />;
      case "follow":
      case "follow_request":
      case "follow_accept":
        return <UserPlus className="w-4 h-4 text-violet-400" />;
      case "ai_digest":
        return <Sparkles className="w-4 h-4 text-amber-400" />;
      case "post":
        return <FileText className="w-4 h-4 text-sky-400" />;
      default:
        return <Bell className="w-4 h-4 text-zinc-400" />;
    }
  };

  const filteredNotifications = notifications.filter((n) => {
    // Secours client : aucun contenu d'un compte masqué ou bloqué
    if (
      n.actor_username &&
      hiddenUsernames.has(String(n.actor_username).toLowerCase())
    )
      return false;
    // Messages privés
    if (filter === "messages") return n.type === "dm";
    // Mentions = uniquement les citations et réponses directes (+ mentions @)
    if (filter === "mentions")
      return n.type === "quote" || n.type === "reply" || n.type === "mention";
    if (filter === "likes") return n.type === "like" || n.type === "reaction";
    // Comptes vérifiés : filtre anti-spam ne montrant que les comptes certifiés
    if (filter === "verified") return Boolean((n as any).actor_verified);
    return true;
  });

  // Regroupement par jour (Aujourd'hui / Hier / date)
  const grouped = useMemo(() => {
    const groups: { label: string; items: NotificationItem[] }[] = [];
    const now = new Date();
    const today = now.toDateString();
    const yesterdayDate = new Date(now);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = yesterdayDate.toDateString();

    for (const n of filteredNotifications) {
      const d = new Date(n.created_at).toDateString();
      const label =
        d === today
          ? "Aujourd'hui"
          : d === yesterday
            ? "Hier"
            : new Date(n.created_at).toLocaleDateString("fr-FR", {
                day: "numeric",
                month: "long",
              });
      const last = groups.at(-1);
      if (last && last.label === label) last.items.push(n);
      else groups.push({ items: [n], label });
    }
    return groups;
  }, [filteredNotifications]);

  const likesCount = notifications.filter(
    (n) => n.type === "like" || n.type === "reaction"
  ).length;
  const messagesCount = notifications.filter((n) => n.type === "dm").length;

  return (
    <div className="flex-1 min-h-screen border-r border-zinc-800 bg-black pb-8 select-none">
      {/* Header */}
      <header className="sticky top-0 z-20 backdrop-blur-md bg-black/80 border-b border-zinc-800 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-white tracking-tight">
            Notifications
          </h1>
          <p className="text-xs text-zinc-500">
            Activités, mentions et mentions J'aime
          </p>
          <p className="text-[11px] text-zinc-600 mt-1">
            Cette page montre l'activité Vibe. La cloche mAI regroupe aussi les
            alertes de mAI : marquer lu ici ou là produit le même état des deux
            côtés.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {notifications.some((n) => !n.is_read) && (
            <button
              className="flex items-center gap-1.5 py-1 px-3 rounded-full bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
              onClick={handleMarkAllAsRead}
              title="Tout marquer comme lu"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tout marquer lu</span>
            </button>
          )}
          {notifications.length > 0 && (
            <button
              className="flex items-center gap-1.5 py-1 px-3 rounded-full bg-zinc-900 border border-zinc-800 text-xs text-zinc-400 hover:text-red-400 hover:bg-zinc-800 transition-colors"
              onClick={handleClearAll}
              title="Supprimer toutes les notifications"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tout effacer</span>
            </button>
          )}
        </div>
      </header>

      {/* Bandeau d'activation des notifications appareil */}
      {permission !== "granted" && (
        <div className="mx-4 mt-4 p-4 rounded-2xl bg-zinc-950 border border-zinc-800 flex items-start gap-3">
          {permission === "denied" ? (
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <BellOff className="w-5 h-5 text-zinc-400 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 space-y-2">
            <p className="text-xs font-bold text-white">
              {permission === "denied"
                ? "Notifications bloquées sur cet appareil"
                : permission === "unsupported"
                  ? "Notifications non supportées sur cet appareil"
                  : "Activez les notifications Vibe"}
            </p>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              {permission === "denied"
                ? "Pour les réactiver, autorisez les notifications pour ce site dans les réglages de votre navigateur."
                : permission === "unsupported"
                  ? "Votre navigateur ne prend pas encore en charge les notifications système."
                  : "Recevez les likes, réponses, abonnements et messages en direct sur votre appareil."}
            </p>
            {(permission === "default" || permission === "denied") && (
              <button
                className="mt-1 py-2 px-4 rounded-full bg-white text-black text-xs font-bold hover:bg-zinc-200 transition-colors disabled:opacity-40 flex items-center gap-2"
                disabled={isRequestingPermission || permission === "denied"}
                onClick={handleEnableNotifications}
              >
                {isRequestingPermission && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {permission === "denied"
                    ? "Bloqué — modifiez les réglages navigateur"
                    : isRequestingPermission
                      ? "Demande en cours…"
                      : "Autoriser les notifications"}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter Tabs : Toutes / Chat / Mentions / J'aime / Comptes vérifiés */}
      <div className="flex border-b border-zinc-800 bg-zinc-950 mt-4 overflow-x-auto scrollbar-none">
        {[
          { id: "all", label: "Toutes" },
          {
            id: "messages",
            label: messagesCount > 0 ? `Chat (${messagesCount})` : "Chat",
          },
          { id: "mentions", label: "Mentions" },
          {
            id: "likes",
            label: likesCount > 0 ? `J'aime (${likesCount})` : "J'aime",
          },
          { id: "verified", label: "Vérifiés" },
        ].map((t) => (
          <button
            className={`flex-1 py-3 text-xs font-semibold uppercase tracking-wider relative transition-colors ${
              filter === t.id
                ? "text-white"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
            key={t.id}
            onClick={() => {
              haptics.light();
              setFilter(t.id as any);
            }}
          >
            <span>{t.label}</span>
            {filter === t.id && (
              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 bg-white rounded-full" />
            )}
          </button>
        ))}
      </div>

      {/* Notification Stream, groupée par jour */}
      {isLoading && (
        <div className="p-16 text-center text-zinc-400 text-sm flex flex-col items-center gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
          <span>Chargement…</span>
        </div>
      )}

      {!isLoading && (
        <>
          {grouped.map((group) => (
            <div key={group.label}>
              <div className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-zinc-600 bg-zinc-950/80 sticky top-[60px] backdrop-blur-md">
                {group.label}
              </div>
              <div className="divide-y divide-zinc-900">
                {group.items.map((notif) => (
                  <div
                    className={`p-4 flex gap-3.5 items-start hover:bg-zinc-950 transition-colors cursor-pointer ${
                      notif.is_read
                        ? ""
                        : "bg-zinc-950/60 border-l-2 border-rose-500"
                    }`}
                    key={notif.id}
                    onClick={() => handleNotificationClick(notif)}
                  >
                    <div className="mt-1 shrink-0">{getIcon(notif.type)}</div>

                    <div className="flex-1 space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div
                          onClick={(e) => {
                            if (notif.actor_username) {
                              e.stopPropagation();
                              navigate(`/@${notif.actor_username}`);
                            }
                          }}
                        >
                          <ProfileAvatar
                            alt={notif.actor_username || "user"}
                            className="border border-zinc-800"
                            fallbackName={notif.actor_username}
                            size="xs"
                            src={notif.actor_avatar_url}
                          />
                        </div>
                        {notif.actor_username && (
                          <span
                            className="text-xs font-bold text-white hover:underline cursor-pointer flex items-center gap-1"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/@${notif.actor_username}`);
                            }}
                          >
                            <span>@{notif.actor_username}</span>
                            <VerifiedBadge
                              isVerified={Boolean(
                                (notif as any).actor_verified
                              )}
                              size="xs"
                            />
                          </span>
                        )}
                        <span className="text-xs text-zinc-300">
                          {notif.message}
                        </span>
                      </div>

                      <span className="text-[11px] text-zinc-600 block font-mono">
                        {new Date(notif.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>

                    {/* Actions individuelles (Marquer comme lu / non lu + Supprimer) */}
                    <div className="flex items-center gap-1 shrink-0 ml-1">
                      <button
                        className={`p-1.5 rounded-full transition-colors ${
                          notif.is_read
                            ? "text-zinc-600 hover:text-zinc-300 hover:bg-zinc-800/60"
                            : "text-zinc-400 hover:text-white hover:bg-zinc-800"
                        }`}
                        onClick={(e) => handleToggleRead(e, notif)}
                        title={
                          notif.is_read
                            ? "Marquer comme non lu"
                            : "Marquer comme lu"
                        }
                      >
                        {notif.is_read ? (
                          <RotateCcw className="w-3.5 h-3.5" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        className="p-1.5 rounded-full text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition-colors"
                        onClick={(e) => handleDeleteOne(e, notif.id)}
                        title="Supprimer cette notification"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      {!notif.is_read && (
                        <div className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          {filteredNotifications.length === 0 && (
            <div className="p-16 text-center text-zinc-500 text-xs space-y-2">
              {filter === "messages" ? (
                <MessageCircle className="w-6 h-6 mx-auto text-zinc-600" />
              ) : (
                <Bell className="w-6 h-6 mx-auto text-zinc-600" />
              )}
              <p className="font-semibold text-zinc-400">
                {filter === "messages"
                  ? "Aucune notification de message pour le moment"
                  : filter === "likes"
                    ? "Aucune mention J'aime pour le moment"
                    : filter === "mentions"
                      ? "Aucune mention pour le moment"
                      : filter === "verified"
                        ? "Aucune notification de comptes vérifiés"
                        : "Aucune notification pour le moment"}
              </p>
              <p className="text-[11px] text-zinc-600">
                {filter === "messages"
                  ? "Vos notifications de messages privés apparaîtront ici dès réception."
                  : "Vos likes, repartages et mentions apparaîtront ici dès leur réception."}
              </p>
            </div>
          )}
        </>
      )}

      {confirmDialog}
    </div>
  );
};
