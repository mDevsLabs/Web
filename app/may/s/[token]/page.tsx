import { ExternalLinkIcon } from "@mdevs/icons";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getPublicMayMessageByToken } from "@/lib/may/share";

export const metadata: Metadata = {
  description: "Message partagé en lecture seule depuis May (mAI).",
  robots: { follow: false, index: false },
  title: "Message de May partagé",
};

async function PublicMayMessageContent({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const snapshot = await getPublicMayMessageByToken(token);
  if (!snapshot) {
    notFound();
  }

  const formattedDate = new Date(snapshot.createdAt).toLocaleString("fr-FR", {
    dateStyle: "long",
    timeStyle: "short",
  });

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <header className="surface-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Message partagé · Lecture seule
            </p>
            <h1 className="mt-1 text-lg font-semibold text-foreground">
              {snapshot.role === "user" ? "Extrait partagé" : "Réponse de May"}
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {formattedDate}
            </p>
          </div>
          <Link
            className="rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            href="/site"
          >
            Découvrir mAI
          </Link>
        </header>

        <article className="surface-card space-y-4">
          <div className="prose prose-sm dark:prose-invert max-w-none break-words leading-relaxed text-foreground [overflow-wrap:anywhere]">
            <ReactMarkdown
              components={{
                a: ({ children, href }) => (
                  <a
                    className="font-medium text-info underline underline-offset-2 hover:opacity-80"
                    href={href}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {children}
                  </a>
                ),
              }}
              remarkPlugins={[remarkGfm]}
            >
              {snapshot.text}
            </ReactMarkdown>
          </div>

          {snapshot.sources.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 border-t border-border/50 pt-3">
              {snapshot.sources.map((src) => (
                <a
                  className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/30 px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                  href={src.url}
                  key={src.url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <span className="max-w-[200px] truncate">{src.title}</span>
                  <ExternalLinkIcon className="size-3 shrink-0" />
                </a>
              ))}
            </div>
          ) : null}
        </article>

        <footer className="border-t border-border/50 pt-4 text-center text-xs text-muted-foreground">
          Aucune donnée de compte, aucun outil interne et aucune pièce jointe
          privée ne sont exposés par ce lien public.
        </footer>
      </div>
    </main>
  );
}

/**
 * Page publique lecture seule `/may/s/[token]` (aucune session requise,
 * `noindex, nofollow`).
 */
export default async function PublicMayMessagePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
          Chargement du message partagé…
        </main>
      }
    >
      <PublicMayMessageContent params={params} />
    </Suspense>
  );
}
