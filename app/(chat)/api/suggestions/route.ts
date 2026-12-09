import { readIdentityCandidates } from "@/lib/auth/identity-scope";
import { getMaiUser } from "@/lib/auth/session";
import { getSuggestionsByDocumentId } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const documentId = searchParams.get("documentId");

  if (!documentId) {
    return new ChatbotError(
      "bad_request:api",
      "Parameter documentId is required."
    ).toResponse();
  }

  const maiUser = await getMaiUser();

  if (!maiUser) {
    return new ChatbotError("unauthorized:suggestions").toResponse();
  }

  const suggestions = await getSuggestionsByDocumentId({
    documentId,
  });

  const [suggestion] = suggestions;

  if (!suggestion) {
    return Response.json([], { status: 200 });
  }

  const userId = maiUser.id || maiUser.email;
  // Variante e-mail limitée au drapeau legacy : elle faisait fuiter les
  // suggestions d'un ancien titulaire à qui récupérait son adresse.
  if (
    !readIdentityCandidates({ email: maiUser.email, userId }).includes(
      suggestion.userId
    )
  ) {
    return new ChatbotError("forbidden:api").toResponse();
  }

  return Response.json(suggestions, { status: 200 });
}
