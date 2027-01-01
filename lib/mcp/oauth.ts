import "server-only";

export {
  discoverMcpOAuthMetadata,
  exchangeMcpOAuthCode,
  resolveMcpOAuthClient,
} from "./oauth/client-and-exchange";
export {
  assertAllowedOAuthUrl,
  createPkcePair,
  getMcpOAuthProvider,
  isAllowedProviderHost,
  isMcpOAuthTemplateSupported,
  MCP_OAUTH_PROVIDERS,
  MCP_OAUTH_SECRET_KEYS,
  type McpOAuthClientCredentials,
  type McpOAuthConnectionStatus,
  McpOAuthError,
  type McpOAuthMetadata,
  type McpOAuthProviderConfig,
  type McpOAuthTokenBundle,
} from "./oauth/shared";
export {
  deriveMcpOAuthStatusFromDescriptors,
  ensureFreshMcpOAuthAccessToken,
  getMcpOAuthStatus,
  revokeMcpOAuthConnection,
  storeMcpOAuthTokens,
} from "./oauth/tokens";
