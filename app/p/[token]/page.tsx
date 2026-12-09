import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPageSharePublique } from "@/lib/pages/public";
import { renderPageMarkdown } from "@/lib/pages/render";
import { pageExcerpt } from "@/lib/pages/text";

type Params = { params: Promise<{ token: string }> };

const JETON = /^[A-Za-z0-9_-]{20,64}$/;

async function lirePartage(token: string) {
  if (!JETON.test(token)) {
    return null;
  }
  return getPageSharePublique(token);
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { token } = await params;
  const page = await lirePartage(token);
  if (!page) {
    return {
      robots: { follow: false, index: false },
      title: "Page introuvable",
    };
  }
  return {
    description: pageExcerpt(page.content, 160),
    robots: { follow: false, index: false },
    title: page.title,
  };
}

export default async function PagePublique({ params }: Params) {
  const { token } = await params;
  const page = await lirePartage(token);
  if (!page) {
    notFound();
  }

  return (
    <main className="min-h-dvh bg-background px-4 py-10 text-foreground sm:py-16">
      <article className="mx-auto max-w-3xl">
        <h1 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">
          {page.title}
        </h1>
        <div
          className="prose prose-neutral mt-8 max-w-none dark:prose-invert prose-headings:scroll-mt-6 prose-pre:overflow-x-auto prose-img:max-w-full"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: "Le HTML vient de markdown-it avec html:false ; il est échappé, puis seules les marques de page connues sont révélées."
          dangerouslySetInnerHTML={{
            __html: renderPageMarkdown(page.content),
          }}
        />
      </article>
    </main>
  );
}
