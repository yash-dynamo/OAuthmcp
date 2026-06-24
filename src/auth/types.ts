// Shared auth contracts used by HTTP routing and Hotstuff context creation.
// Keep token claims normalized here so the rest of the app does not need to
// care whether the OAuth server encoded scope as a string or string array.

export type AuthMode = "no-auth" | "oauth";

export interface OAuthTokenClaims {
  sub: string;
  client_id: string;
  scope: string[];
  agent?: string;
  agent_id?: string;
  owner?: string;
  iss: string;
  aud: string | string[];
  iat: number;
  exp: number;
}

export interface OAuthSession {
  claims: OAuthTokenClaims;
  rawToken: string;
}

export type AuthResult =
  | { ok: true; session?: OAuthSession }
  | { ok: false; status: number; message: string; wwwAuthenticate?: string };
