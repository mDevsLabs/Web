import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  getGitlabProjectSummary,
  listGitlabIssues,
  listGitlabReleases,
  readGitlabFile,
} from "./gitlab-public";
import { getHackerNewsFrontPage, searchHackerNews } from "./hackernews";
import manifest from "./index.json";
import { getCratesPackage, getPypiPackage } from "./pypi";
import {
  getStackExchangeQuestion,
  searchStackExchange,
} from "./stack-exchange";

export const devOpensourcePlugin: PluginDefinition = {
  createTools: () => ({
    getCratesPackage,
    getGitlabProjectSummary,
    getHackerNewsFrontPage,
    getPypiPackage,
    getStackExchangeQuestion,
    listGitlabIssues,
    listGitlabReleases,
    readGitlabFile,
    searchHackerNews,
    searchStackExchange,
  }),
  manifest: manifest as PluginManifest,
};

export {
  getCratesPackage,
  getGitlabProjectSummary,
  getHackerNewsFrontPage,
  getPypiPackage,
  getStackExchangeQuestion,
  listGitlabIssues,
  listGitlabReleases,
  readGitlabFile,
  searchHackerNews,
  searchStackExchange,
};
