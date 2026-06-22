// OAuth protected-resource metadata for this MCP server.
//
// The `resource` value must match the URL Cursor is configured to connect to
// (for this project: `${MCP_BASE_URL}/mcp`) and must also be allowed by the
// OAuth server.

import type { ServerConfig } from "../config.ts";

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

export function mcpBaseUrl(config: ServerConfig): string {
  return trimTrailingSlash(config.mcpBaseUrl ?? `http://localhost:${config.port}`);
}

export function protectedResourceMetadataUrl(config: ServerConfig): string {
  return `${mcpBaseUrl(config)}/.well-known/oauth-protected-resource`;
}

export function protectedResourceMetadata(config: ServerConfig): Record<string, unknown> {
  const baseUrl = mcpBaseUrl(config);

  return {
    resource: config.mcpResourceUri ?? `${baseUrl}/mcp`,
    resource_name: "hotstuff-mcp",
    authorization_servers: config.oauthIssuerUrl ? [trimTrailingSlash(config.oauthIssuerUrl)] : [],
    bearer_methods_supported: ["header"],
    scopes_supported: ["read", "trade"],
  };
}
