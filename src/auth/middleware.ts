// Mode-aware HTTP auth for MCP transport routes.
//
// In OAuth mode, missing/invalid tokens return an RFC 9728-style bearer
// challenge with resource_metadata so MCP clients can discover the OAuth server.
// In explicit no-auth mode, auth is skipped for local development.

import type http from "node:http";
import type { ServerConfig } from "../config.ts";
import { protectedResourceMetadataUrl } from "./discovery.ts";
import { verifyJwt } from "./jwks.ts";
import type { AuthResult } from "./types.ts";

function escapeHeaderValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function bearerChallenge(
  config: ServerConfig,
  error?: string,
  errorDescription?: string
): string {
  // Cursor reads resource_metadata from this challenge before loading the
  // protected-resource document. Keep the resource URL aligned with MCP_BASE_URL.
  const parts = [
    'realm="hotstuff-mcp"',
    `resource_metadata="${escapeHeaderValue(protectedResourceMetadataUrl(config))}"`,
    'scope="read trade"',
  ];

  if (error) parts.push(`error="${escapeHeaderValue(error)}"`);
  if (errorDescription) {
    parts.push(`error_description="${escapeHeaderValue(errorDescription)}"`);
  }

  return `Bearer ${parts.join(", ")}`;
}

function bearerToken(req: http.IncomingMessage): string | undefined {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  const match = value?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim();
}

export async function handleAuth(
  req: http.IncomingMessage,
  config: ServerConfig
): Promise<AuthResult> {
  if (config.authMode === "no-auth") {
    return { ok: true };
  }

  if (!config.oauthIssuerUrl || !config.mcpResourceUri) {
    return {
      ok: false,
      status: 500,
      message:
        "OAuth mode is enabled but OAUTH_ISSUER_URL or MCP_RESOURCE_URI is not configured.",
    };
  }

  const token = bearerToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: missing Bearer token.",
      wwwAuthenticate: bearerChallenge(config, "invalid_token", "Missing Bearer token"),
    };
  }

  try {
    const claims = await verifyJwt({
      token,
      issuerUrl: config.oauthIssuerUrl,
      audience: config.mcpResourceUri,
    });

    return { ok: true, session: { claims, rawToken: token } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: invalid Bearer token.",
      wwwAuthenticate: bearerChallenge(config, "invalid_token", message),
    };
  }
}
