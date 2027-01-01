"use client";

import {
  FacebookIcon as Facebook,
  InstagramIcon as Instagram,
  LinkedinIcon as Linkedin,
  Share2Icon as Share2,
  XBrandIcon,
  YoutubeIcon as Youtube,
} from "@mdevs/icons";
import { toast } from "@/components/site/ui/toast-provider";

export { CommentSection } from "@/components/site/news/comment-section";

interface ShareButtonsProps {
  description?: string;
  title: string;
  /** URL absolue de l'article, calculée par la page serveur. */
  url: string;
}

export function ShareButtons({ title, description, url }: ShareButtonsProps) {
  return (
    <div className="mt-12 border-t border-black/5 pt-8 dark:border-zinc-800">
      <h3 className="mb-4 text-lg font-semibold text-slate-900 dark:text-zinc-100">
        Partager cet article
      </h3>
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all hover:text-slate-900 hover:shadow-md dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:text-zinc-200 dark:hover:text-white"
          onClick={async () => {
            if (navigator.share) {
              try {
                await navigator.share({ text: description, title, url });
              } catch {
                // Partage annulé par l'utilisateur : rien à signaler.
              }
            } else {
              toast.error("Partage non pris en charge sur cet appareil");
            }
          }}
          type="button"
        >
          <Share2 className="h-4 w-4 shrink-0" />
          Partager
        </button>
        <a
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all hover:text-slate-950 hover:shadow-md dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:text-zinc-200 dark:hover:text-white"
          href={`https://x.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`}
          rel="noopener noreferrer"
          target="_blank"
        >
          <XBrandIcon className="h-4 w-4 shrink-0" />X
        </a>
        <a
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all hover:text-[#1877F2] hover:shadow-md dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:text-zinc-200"
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}
          rel="noopener noreferrer"
          target="_blank"
        >
          <Facebook className="h-4 w-4 shrink-0" />
          Facebook
        </a>
        <a
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all hover:text-[#0A66C2] hover:shadow-md dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:text-zinc-200"
          href={`https://www.linkedin.com/sharing/share-plugin/?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}&summary=${encodeURIComponent(description || "")}`}
          rel="noopener noreferrer"
          target="_blank"
        >
          <Linkedin className="h-4 w-4 shrink-0" />
          LinkedIn
        </a>
        <a
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all hover:text-[#E4405F] hover:shadow-md dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:text-zinc-200"
          href={`https://www.instagram.com/share?url=${encodeURIComponent(url)}`}
          rel="noopener noreferrer"
          target="_blank"
        >
          <Instagram className="h-4 w-4 shrink-0" />
          Instagram
        </a>
        <a
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all hover:text-[#FF0000] hover:shadow-md dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:text-zinc-200"
          href={`https://www.youtube.com/share?url=${encodeURIComponent(url)}`}
          rel="noopener noreferrer"
          target="_blank"
        >
          <Youtube className="h-4 w-4 shrink-0" />
          YouTube
        </a>
        <button
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/60 bg-white/40 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur-md transition-all hover:text-slate-900 hover:shadow-md dark:border-zinc-700/60 dark:bg-zinc-900/60 dark:text-zinc-200 dark:hover:text-white"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              toast.success("Lien copié !");
            } catch {
              toast.error("Copie impossible sur cet appareil");
            }
          }}
          type="button"
        >
          <Share2 className="h-4 w-4 shrink-0" />
          Copier le lien
        </button>
      </div>
    </div>
  );
}
