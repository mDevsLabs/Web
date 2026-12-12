"use server";

import { requireUser } from "@/lib/auth/require-user";
import { getSuggestionsByDocumentId } from "@/lib/db/queries";

export async function getSuggestions({ documentId }: { documentId: string }) {
  const auth = await requireUser();
  if (!auth) {
    return [];
  }
  const suggestions = await getSuggestionsByDocumentId({
    documentId,
    email: auth.user.email,
    userId: auth.userId,
  });
  return suggestions ?? [];
}
