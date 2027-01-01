import type { PluginDefinition, PluginManifest } from "../../../core/types";
import { arxivGetPaper, arxivSearchPapers } from "./arxiv";
import {
  getPublicationByDoi,
  searchAuthorPublications,
  searchJournals,
  searchPublications,
} from "./crossref";
import manifest from "./index.json";
import {
  getOpenAlexAuthor,
  getOpenAlexWork,
  searchOpenAlexAuthors,
  searchOpenAlexWorks,
} from "./openalex";
import {
  getPubmedArticle,
  getPubmedRelatedArticles,
  searchPubmedArticles,
} from "./pubmed";
import {
  getSemanticScholarCitations,
  getSemanticScholarPaper,
  searchSemanticScholarPapers,
} from "./semantic-scholar";

export const rechercheScientifiquePlugin: PluginDefinition = {
  createTools: () => ({
    arxivGetPaper,
    arxivSearchPapers,
    getOpenAlexAuthor,
    getOpenAlexWork,
    getPublicationByDoi,
    getPubmedArticle,
    getPubmedRelatedArticles,
    getSemanticScholarCitations,
    getSemanticScholarPaper,
    searchAuthorPublications,
    searchJournals,
    searchOpenAlexAuthors,
    searchOpenAlexWorks,
    searchPublications,
    searchPubmedArticles,
    searchSemanticScholarPapers,
  }),
  manifest: manifest as PluginManifest,
};

export {
  arxivGetPaper,
  arxivSearchPapers,
  getOpenAlexAuthor,
  getOpenAlexWork,
  getPublicationByDoi,
  getPubmedArticle,
  getPubmedRelatedArticles,
  getSemanticScholarCitations,
  getSemanticScholarPaper,
  searchAuthorPublications,
  searchJournals,
  searchOpenAlexAuthors,
  searchOpenAlexWorks,
  searchPublications,
  searchPubmedArticles,
  searchSemanticScholarPapers,
};
