// JWT verification for OAuth mode.
//
// jose's createRemoteJWKSet handles cache refresh and key rotation for us.
// We keep one RemoteJWKSet per issuer URL so every request does not rebuild
// the JWKS client.

import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
} from "jose";
import type { OAuthTokenClaims } from "./types.ts";

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function getRemoteJwks(issuerUrl: string): ReturnType<typeof createRemoteJWKSet> {
  const issuer = trimTrailingSlash(issuerUrl);
  const cached = jwksCache.get(issuer);
  if (cached) return cached;

  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  jwksCache.set(issuer, jwks);
  return jwks;
}

// OAuth providers commonly encode scope as either "read trade" or
// ["read", "trade"]. Normalize once at the boundary.
function normalizeScope(scope: unknown): string[] {
  if (Array.isArray(scope)) {
    return scope.filter((item): item is string => typeof item === "string");
  }
  if (typeof scope === "string") {
    return scope.split(/\s+/).map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

// The SDK and tools need a few custom claims (agent, agent_id), but token
// validity still depends on standard iss/aud/exp checks performed by jwtVerify.
function toClaims(payload: JWTPayload): OAuthTokenClaims {
  if (
    typeof payload.sub !== "string" ||
    typeof payload.iss !== "string" ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    (typeof payload.aud !== "string" && !Array.isArray(payload.aud))
  ) {
    throw new Error("OAuth token is missing required standard claims");
  }

  const clientId = payload.client_id;
  if (typeof clientId !== "string") {
    throw new Error("OAuth token is missing client_id claim");
  }

  const agent = payload.agent;
  const agentId = payload.agent_id;
  const owner = payload.owner;

  return {
    sub: payload.sub,
    client_id: clientId,
    scope: normalizeScope(payload.scope),
    agent: typeof agent === "string" ? agent : undefined,
    agent_id: typeof agentId === "string" ? agentId : undefined,
    owner: typeof owner === "string" ? owner : undefined,
    iss: payload.iss,
    aud: payload.aud,
    iat: payload.iat,
    exp: payload.exp,
  };
}

export async function verifyJwt(args: {
  token: string;
  issuerUrl: string;
  audience: string;
}): Promise<OAuthTokenClaims> {
  const issuer = trimTrailingSlash(args.issuerUrl);
  const { payload } = await jwtVerify(args.token, getRemoteJwks(issuer), {
    issuer,
    audience: args.audience,
  });

  return toClaims(payload);
}
