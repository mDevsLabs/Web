/**
 * Filtre et classe les médias d'une publication (images, vidéos, image citée).
 * Extrait de `PostCard.tsx` pour garder le composant dédié au rendu.
 */
import {
  isAllowedVibeMediaUrl,
  resolveVibeMediaHosts,
} from "@/lib/vibe/media-url";
import type { PostCardProps } from "./PostCardBottom";

/**
 * Filtre les médias autorisés d'une publication et les classe en images et
 * vidéos, avec l'image citée éventuelle.
 */
export function resolvePostCardMedia(post: PostCardProps["post"]) {
  const rawMedia: Array<{
    url: string;
    media_type?: string;
    alt_text?: string;
  }> =
    post.media_assets && post.media_assets.length > 0
      ? post.media_assets
      : post.media_url
        ? [
            {
              alt_text: "Média joint",
              media_type: post.media_url.endsWith(".mp4") ? "video" : "image",
              url: post.media_url,
            },
          ]
        : [];

  // Une URL média n'est rendue que si elle pointe vers notre stockage : une
  // image unique, une vidéo ou un post cité contournerait le carrousel.
  const mediaHosts = resolveVibeMediaHosts(
    process.env.NEXT_PUBLIC_VIBE_MEDIA_HOSTS
  );
  const allMedia = rawMedia.filter((media) =>
    isAllowedVibeMediaUrl(media.url, mediaHosts)
  );

  // Classification fiable : MIME "video/*" ou extension vidéo
  const isVideoMedia = (m: { url: string; media_type?: string }) =>
    String(m.media_type || "").startsWith("video") ||
    /\.(mp4|webm|mov)(\?|$)/i.test(m.url);

  const images = allMedia.filter((m) => !isVideoMedia(m));
  const videos = allMedia.filter(isVideoMedia);

  const quotedPost = post.quoted_post;
  const quotedImage = quotedPost?.media_assets?.find(
    (m) => !isVideoMedia(m) && isAllowedVibeMediaUrl(m.url, mediaHosts)
  );

  return { images, quotedImage, quotedPost, videos };
}
