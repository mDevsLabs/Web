"use client";

import {
  ArrowRightIcon as ArrowRight,
  GithubIcon as Github,
  InstagramIcon as Instagram,
  TwitterIcon as Twitter,
  YoutubeIcon as Youtube,
} from "@mdevs/icons";
import { HostLink } from "@/components/site/router";
import { SiteReveal } from "@/components/site/ui/reveal";
import {
  COMMUNITY_LINKS,
  type CommunityLinkId,
  SITE_BRAND,
} from "@/lib/site/site-config";

function CommunityIcon({ id }: { id: CommunityLinkId }) {
  switch (id) {
    case "github":
      return <Github aria-hidden="true" className="h-4 w-4" />;
    case "x":
      return <Twitter aria-hidden="true" className="h-4 w-4" />;
    case "instagram":
      return <Instagram aria-hidden="true" className="h-4 w-4" />;
    case "youtube":
      return <Youtube aria-hidden="true" className="h-4 w-4" />;
    case "discord":
      return (
        <svg
          aria-hidden="true"
          className="h-4 w-4"
          fill="currentColor"
          viewBox="0 0 24 24"
        >
          <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
        </svg>
      );
    case "ollama":
      return (
        <svg
          aria-hidden="true"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
        >
          <rect height="14" rx="5" width="14" x="5" y="6" />
          <path d="M9 6V4a1 1 0 0 1 2 0v2M13 6V4a1 1 0 0 1 2 0v2" />
          <circle cx="9.5" cy="12.5" fill="currentColor" r="1" stroke="none" />
          <circle cx="14.5" cy="12.5" fill="currentColor" r="1" stroke="none" />
        </svg>
      );
    case "huggingface":
      return (
        <svg
          aria-hidden="true"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
        >
          <circle cx="12" cy="12" r="8.5" />
          <path
            d="M8.5 14.2c1 1.6 2.2 2.3 3.5 2.3s2.5-.7 3.5-2.3"
            strokeLinecap="round"
          />
          <circle cx="9.2" cy="10.2" fill="currentColor" r="1" stroke="none" />
          <circle cx="14.8" cy="10.2" fill="currentColor" r="1" stroke="none" />
        </svg>
      );
  }
}

export function CommunitySection() {
  return (
    <section
      aria-labelledby="community-heading"
      className="w-full space-y-10 pb-4"
    >
      <SiteReveal>
        <div className="space-y-6 text-center">
          <div className="mx-auto max-w-2xl space-y-1.5">
            <h2
              className="text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl"
              id="community-heading"
            >
              Rejoignez la communauté
            </h2>
            <p className="text-sm text-zinc-600 sm:text-base">
              Posez vos questions, suivez les annonces et retrouvez nos modèles
              sur les plateformes officielles.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {COMMUNITY_LINKS.map((social) => (
              <a
                className="site-card-interactive inline-flex min-h-[44px] items-center gap-2 rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:border-zinc-950 hover:bg-zinc-950 hover:text-white"
                href={social.href}
                key={social.id}
                rel="noreferrer"
                target="_blank"
              >
                <CommunityIcon id={social.id} />
                <span>{social.name}</span>
              </a>
            ))}
          </div>
        </div>
      </SiteReveal>

      {/* CTA final unique */}
      <SiteReveal delayMs={80}>
        <div className="site-cta-surface flex flex-col items-center rounded-3xl border border-zinc-900 bg-zinc-950 px-6 py-12 text-center text-white sm:px-10 dark:border-white/10 dark:bg-[#111115]">
          <h2 className="relative max-w-xl text-2xl font-bold tracking-tight sm:text-3xl">
            Prêt à découvrir mAI ?
          </h2>
          <p className="relative mt-3 max-w-lg text-sm leading-relaxed text-zinc-300 sm:text-base">
            Créez un compte gratuitement et commencez à discuter dès maintenant.
          </p>
          <HostLink
            className="group relative mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-white px-8 py-3 text-sm font-semibold text-zinc-950 transition-all hover:bg-zinc-200 active:scale-[0.98] dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
            href={SITE_BRAND.ctaPrimaryHref}
          >
            {SITE_BRAND.ctaPrimaryLabel}
            <ArrowRight
              aria-hidden="true"
              className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
            />
          </HostLink>
        </div>
      </SiteReveal>
    </section>
  );
}
