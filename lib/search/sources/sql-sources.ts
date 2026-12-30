import "server-only";

import type { SourceResolver } from "./helpers";
import {
  chatSource,
  docSource,
  messageSource,
  pageSource,
  projectSource,
} from "./sql/conversations-and-projects";
import {
  audioSource,
  imageSource,
  musicSource,
  statsSource,
} from "./sql/media-and-stats";
import {
  alertSource,
  botSource,
  commandSource,
  deviceSource,
  mcpSource,
  memorySource,
  planningSource,
  runSource,
  skillSource,
} from "./sql/workspace-tools";

/** Sources interrogées en base : une requête chacune, total compris. */
export const SQL_SOURCES: SourceResolver[] = [
  chatSource,
  messageSource,
  projectSource,
  pageSource,
  docSource,
  musicSource,
  skillSource,
  mcpSource,
  botSource,
  memorySource,
  commandSource,
  planningSource,
  alertSource,
  deviceSource,
  runSource,
  statsSource,
  imageSource,
  audioSource,
];
