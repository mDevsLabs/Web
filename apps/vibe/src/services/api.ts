export {
  API_BASE,
  browserToDeepLCode,
  type CreatorSeriesPoint,
  type CreatorStats,
  type PostStats,
  type StatsPeriod,
  TRANSLATION_LANGUAGES,
  type TranslateResult,
} from "./api-base";
import { ApiServiceSocial } from "./api-social";

export class ApiService extends ApiServiceSocial {}
