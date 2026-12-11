"use client";

import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useMemo } from "react";
import { pageEditorExtensions } from "@/components/pages/extensions";
import { pageMarkdownOutline } from "@/lib/pages/outline";
import type { PageFont } from "@/lib/pages/style";
import { cn } from "@/lib/utils";

/**
 * Aperçu de lecture d'une page.
 *
 * L'éditeur TipTap est monté en lecture seule pour conserver exactement le
 * rendu des marques et formes, mais les identifiants de titre sont posés sur
 * le DOM après le rendu : le sommaire peut ainsi défiler vers la bonne
 * section sans réécrire le Markdown ni ajouter un attribut au document.
 */
export function PageReading({
  content,
  defaultFont = "sans",
  title,
}: {
  content: string;
  defaultFont?: PageFont;
  title: string;
}) {
  const outline = useMemo(() => pageMarkdownOutline(content), [content]);
  const editor = useEditor({
    content,
    contentType: "markdown",
    editable: false,
    editorProps: {
      attributes: {
        "aria-label": "Page en lecture",
        class:
          "prose prose-neutral dark:prose-invert max-w-none rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
      },
    },
    extensions: pageEditorExtensions(),
    immediatelyRender: false,
  });

  useEffect(() => {
    if (!editor) {
      return;
    }
    editor.commands.setContent(content, {
      contentType: "markdown",
      emitUpdate: false,
    });
    // Le contenu est reposé avant la pose des identifiants : un titre recréé
    // par TipTap ne doit pas perdre l'ancre du sommaire.
    const frame = requestAnimationFrame(() => {
      const headings = editor.view.dom.querySelectorAll("h1, h2, h3");
      headings.forEach((heading, index) => {
        const id = outline[index]?.id;
        if (id) {
          heading.id = id;
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [content, editor, outline]);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-border/50 px-4 py-6 lg:block">
        <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Sommaire
        </p>
        {outline.length > 0 ? (
          <ol className="mt-3 flex flex-col gap-1 text-sm">
            {outline.map((item) => (
              <li key={item.id}>
                <button
                  className={cn(
                    "w-full rounded-lg py-1 text-left text-muted-foreground hover:text-foreground",
                    item.level === 1 && "font-medium",
                    item.level === 2 && "pl-3",
                    item.level === 3 && "pl-6 text-xs"
                  )}
                  onClick={() => {
                    document
                      .getElementById(item.id)
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  type="button"
                >
                  {item.text}
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-xs text-muted-foreground">
            Aucun titre dans cette page.
          </p>
        )}
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <article className="mx-auto max-w-3xl px-4 py-8 sm:px-8 sm:py-10">
          {outline.length > 0 ? (
            <details className="mb-6 rounded-xl border border-border/60 bg-card/40 px-3 py-2 lg:hidden">
              <summary className="cursor-pointer text-sm font-medium">
                Sommaire
              </summary>
              <ol className="mt-2 flex flex-col gap-1 text-sm">
                {outline.map((item) => (
                  <li key={item.id}>
                    <button
                      className={cn(
                        "text-left text-muted-foreground",
                        item.level === 2 && "pl-3",
                        item.level === 3 && "pl-6 text-xs"
                      )}
                      onClick={() => {
                        document.getElementById(item.id)?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        });
                      }}
                      type="button"
                    >
                      {item.text}
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
          <h1 className="text-balance text-3xl font-bold tracking-tight">
            {title}
          </h1>
          <div
            className={cn(
              "mt-6",
              defaultFont === "sans" && "[&_.ProseMirror]:font-sans",
              defaultFont === "serif" && "[&_.ProseMirror]:font-serif",
              defaultFont === "mono" && "[&_.ProseMirror]:font-mono"
            )}
          >
            <EditorContent editor={editor} />
          </div>
        </article>
      </div>
    </div>
  );
}
