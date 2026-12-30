import type { PluginDefinition, PluginManifest } from "../../../core/types";
import manifest from "./index.json";
import {
  searchMusicArtists,
  searchMusicRecordings,
  searchMusicReleases,
} from "./musicbrainz";
import {
  getAuthorBooks,
  getBookWork,
  searchBookByIsbn,
  searchBooks,
} from "./open-library";
import {
  getTvSchedule,
  getTvShow,
  listTvEpisodes,
  searchTvShows,
} from "./tvmaze";

export const cultureOeuvresPlugin: PluginDefinition = {
  createTools: () => ({
    getAuthorBooks,
    getBookWork,
    getTvSchedule,
    getTvShow,
    listTvEpisodes,
    searchBookByIsbn,
    searchBooks,
    searchMusicArtists,
    searchMusicRecordings,
    searchMusicReleases,
    searchTvShows,
  }),
  manifest: manifest as PluginManifest,
};

export {
  getAuthorBooks,
  getBookWork,
  getTvSchedule,
  getTvShow,
  listTvEpisodes,
  searchBookByIsbn,
  searchBooks,
  searchMusicArtists,
  searchMusicRecordings,
  searchMusicReleases,
  searchTvShows,
};
