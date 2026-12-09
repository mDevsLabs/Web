import { PageWorkspace } from "@/components/pages/page-workspace";

export default async function PageEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const mode = Array.isArray(query.mode) ? query.mode[0] : query.mode;
  return (
    <PageWorkspace
      initialMode={mode === "lecture" ? "lecture" : "edition"}
      pageId={id}
    />
  );
}
