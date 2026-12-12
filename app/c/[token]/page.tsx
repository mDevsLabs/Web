import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getPublicChatByToken } from "@/lib/chat/public-share";

export const metadata: Metadata = {
  description: "Conversation partagée en lecture seule sur mAI.",
  robots: { follow: false, index: false },
  title: "Conversation partagée",
};

async function PublicChatContent({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const snapshot = await getPublicChatByToken(token);
  if (!snapshot) {
    notFound();
  }

  return (
    <main className="min-h-screen bg-background text-foreground px-4 py-10">
      <div className="mx-auto max-w-3xl flex flex-col gap-6">
        <header className="surface-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Conversation partagée · Lecture seule
            </p>
            <h1 className="text-xl font-semibold text-foreground mt-1">
              {snapshot.title}
            </h1>
          </div>
          <Link
            className="rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
            href="/site"
          >
            Découvrir mAI
          </Link>
        </header>

        <section
          aria-label="Messages de la conversation"
          className="flex flex-col gap-3"
        >
          {snapshot.messages.length === 0 ? (
            <div className="surface-muted text-sm text-muted-foreground">
              Aucun message public dans cette conversation.
            </div>
          ) : (
            snapshot.messages.map((msg) => (
              <article
                className={
                  msg.role === "user"
                    ? "surface-muted ml-auto max-w-[85%] text-sm whitespace-pre-wrap leading-relaxed"
                    : "surface-card max-w-full text-sm whitespace-pre-wrap leading-relaxed"
                }
                key={msg.id}
              >
                <p className="text-[11px] font-medium text-muted-foreground mb-1.5">
                  {msg.role === "user" ? "Utilisateur" : "mAI"}
                </p>
                <div>{msg.text}</div>
              </article>
            ))
          )}
        </section>

        <footer className="text-center text-xs text-muted-foreground pt-4 border-t border-border/50">
          Les outils internes, la mémoire du compte et les pièces jointes
          privées ne sont jamais exposés dans un lien public.
        </footer>
      </div>
    </main>
  );
}

/**
 * Page publique lecture seule `/c/[token]` (aucune session requise, `noindex`,
 * aucun appel API privé ni données de compte exposées).
 */
export default async function PublicChatPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
          Chargement de la conversation partagée...
        </main>
      }
    >
      <PublicChatContent params={params} />
    </Suspense>
  );
}
