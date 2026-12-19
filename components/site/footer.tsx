import Link, { HostLink } from "@/components/site/router";
import { StatusWidget } from "@/components/site/status-widget";
import {
  COMMUNITY_LINKS,
  LEGAL_SITE_LINKS,
  SITE_BRAND,
  SITE_LABELS,
} from "@/lib/site/site-config";

/**
 * Pied de page structuré en colonnes, avec liens légaux directs,
 * liens communautaires issus de la source unique et pastille de statut
 * intégrée (ne recouvre plus le contenu ni les boutons d'action).
 */
export function SiteFooter() {
  return (
    <footer className="relative z-10 mt-auto w-full border-t border-zinc-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 md:px-8">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-5">
          {/* Marque */}
          <div className="col-span-2 space-y-3 md:col-span-1">
            <Link className="inline-flex items-center gap-2" href="/">
              <img
                alt="mAI"
                className="h-8 w-auto object-contain"
                height={32}
                src="/site/logo.png"
                width={106}
              />
            </Link>
            <p className="text-xs leading-relaxed text-zinc-600">
              Plateforme d&apos;intelligence artificielle conçue par mDevsLabs.
            </p>
            <HostLink
              className="inline-flex min-h-[44px] items-center rounded-full bg-zinc-950 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
              href={SITE_BRAND.ctaPrimaryHref}
            >
              {SITE_BRAND.ctaPrimaryLabel}
            </HostLink>
          </div>

          {/* Navigation */}
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-950">
              Site
            </h2>
            <ul className="space-y-2 text-sm text-zinc-600">
              <li>
                <Link className="hover:text-zinc-950" href="/">
                  {SITE_LABELS.home}
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/news">
                  {SITE_LABELS.news}
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/pricing">
                  {SITE_LABELS.pricing}
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/downloads">
                  {SITE_LABELS.downloads}
                </Link>
              </li>
            </ul>
          </div>

          {/* Modèles */}
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-950">
              {SITE_LABELS.models}
            </h2>
            <ul className="space-y-2 text-sm text-zinc-600">
              <li>
                <Link className="hover:text-zinc-950" href="/models">
                  Tous les modèles
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/models#mai-3">
                  Série mAI-3
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/models#mai-2.5">
                  Série mAI-2.5
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/docs">
                  {SITE_LABELS.docs}
                </Link>
              </li>
            </ul>
          </div>

          {/* Assistance */}
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-950">
              {SITE_LABELS.support}
            </h2>
            <ul className="space-y-2 text-sm text-zinc-600">
              <li>
                <Link className="hover:text-zinc-950" href="/support">
                  Centre d&apos;assistance
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/support/new">
                  Créer un ticket
                </Link>
              </li>
              <li>
                <Link className="hover:text-zinc-950" href="/changelog">
                  {SITE_LABELS.changelog}
                </Link>
              </li>
            </ul>
          </div>

          {/* Communauté */}
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-950">
              Communauté
            </h2>
            <ul className="space-y-2 text-sm text-zinc-600">
              {COMMUNITY_LINKS.map((item) => (
                <li key={item.id}>
                  <a
                    className="hover:text-zinc-950"
                    href={item.href}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {item.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Barre inférieure : Copyright, Liens légaux directs, État des services */}
        <div className="mt-10 flex flex-col gap-4 border-t border-zinc-200 pt-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2">
            <p className="text-xs font-medium text-zinc-600">
              {SITE_BRAND.copyright}
            </p>
            <nav
              aria-label="Informations légales"
              className="flex flex-wrap items-center gap-x-4 gap-y-2"
            >
              {LEGAL_SITE_LINKS.map((item) => (
                <Link
                  className="text-xs text-zinc-600 underline-offset-4 hover:text-zinc-950 hover:underline"
                  href={item.href}
                  key={item.href}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="shrink-0">
            <StatusWidget inline />
          </div>
        </div>
      </div>
    </footer>
  );
}

export function Footer() {
  return <SiteFooter />;
}
