import { ListIcon as List } from "@mdevs/icons";
import type { ArticleHeading } from "@/lib/site/article-toc";

function HeadingList({
  headings,
  compact = false,
}: {
  headings: ArticleHeading[];
  compact?: boolean;
}) {
  return (
    <ul className={compact ? "space-y-1.5" : "space-y-2"}>
      {headings.map((heading, index) => (
        <li
          className={heading.level === 3 ? "pl-3" : ""}
          key={`${heading.id}-${index}`}
        >
          <a
            className="block text-sm leading-snug text-slate-600 transition-colors hover:text-zinc-800"
            href={`#${heading.id}`}
          >
            {heading.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ArticleToc({ headings }: { headings: ArticleHeading[] }) {
  if (headings.length === 0) return null;

  return (
    <>
      <details className="rounded-2xl border border-white/60 bg-white/40 p-4 shadow-sm backdrop-blur-md lg:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold text-slate-900">
          <List className="h-4 w-4" />
          Sommaire
        </summary>
        <nav className="mt-3">
          <HeadingList compact headings={headings} />
        </nav>
      </details>

      <nav className="hidden rounded-2xl border border-white/60 bg-white/40 p-4 shadow-sm backdrop-blur-md lg:block">
        <p className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          <List className="h-4 w-4" />
          Sommaire
        </p>
        <HeadingList headings={headings} />
      </nav>
    </>
  );
}
