// ═══════════════════════════════════════════════════════════════════════════
// src/config.ts
//
// PURPOSE: Single source of truth for all runtime configuration.
//          Reads from environment variables at startup.
//          Per-request credential headers are merged on top in index.ts.
//          Private keys are validated and redacted before any logging.
//
// DATA FLOW: .env → loadBaseConfig() → ServerConfig
//            request headers → mergeCredentials(base, headers) → ServerConfig
// ═══════════════════════════════════════════════════════════════════════════

import type { AuthMode } from "./auth/types.ts";

// Which Hotstuff venue the server talks to. Selected via HOTSTUFF_NETWORK.
export type Network = "mainnet" | "testnet";

// ── Types ──────────────────────────────────────────────────────────────────

/**
 * Full server configuration. One instance created at startup from env.
 * A fresh copy (with overrides) is created per SSE session from headers.
 */
  export interface ServerConfig {
    port: number;                              // HTTP listen port (default 3100)
    authToken: undefined;             
    authMode: AuthMode;                        // "oauth" by default; "no-auth" only when explicitly disabled
    network: Network;                          // "mainnet" (default) or "testnet" — selects venue + signing source
    oauthIssuerUrl: string | undefined;        // OAuth authorization server base URL
    mcpResourceUri: string | undefined;        // JWT audience/resource identifier
    mcpBaseUrl: string | undefined;            // Public base URL for metadata links
    accountAddress: string | undefined;        // Default Hotstuff account (0x...)
    agentPrivateKey: `0x${string}` | undefined;    // Trading signer key (agent)
    httpTimeoutMs: number;                     // SDK HTTP timeout (default 3000ms)
    cacheMaxMb: number;                        // Process cache memory budget
    endpoints: EndpointOverrides;              // Optional venue URL overrides (per active network)
  }
  
  /**
   * Optional Hotstuff API endpoint overrides. Applied on top of the SDK's
   * defaults for the active network (see HOTSTUFF_NETWORK). Set these to point
   * at a specific venue — e.g. testnet REST is https://testnet-api.hotstuff.trade.
   * Leave all undefined to use the SDK's built-in defaults.
   */
  export interface EndpointOverrides {
    apiUrl?: string;    // REST API base URL
    rpcUrl?: string;    // JSON-RPC node URL (defaults to apiUrl when unset)
    wsUrl?: string;     // WebSocket URL (future use)
  }
  
  /**
   * Subset of credentials used for per-call context rebuilding.
   * Passed to withCredentialOverrides() in context.ts.
   */
  export interface CredentialOverrides {
    accountAddress?: string;
    agentPrivateKey?: string;
  }
  
  // ── Private helpers ────────────────────────────────────────────────────────
  
  /**
   * Read an env var and trim whitespace.
   * Returns undefined if the var is missing or blank — never returns "".
   * This prevents silent failures from empty strings being treated as valid values.
   */
  function envStr(key: string): string | undefined {
    const v = process.env[key];          // Bun exposes process.env identically to Node
    return v && v.trim() ? v.trim() : undefined;
  }
  
  /**
   * Read an env var as an integer with a fallback.
   * parseInt with radix 10 so "3100abc" → 3100 (we rely on it being a pure number).
   */
  function envNum(key: string, fallback: number): number {
    const v = envStr(key);
    if (!v) return fallback;
    const n = parseInt(v, 10);
    return isNaN(n) ? fallback : n;     // If garbled, use fallback rather than crash
  }

  function envAuthMode(): AuthMode {
    const raw = envStr("OAUTH_MODE")?.toLowerCase();
    if (raw === "off") return "no-auth";
    if (!raw || raw === "on") return "oauth";

    console.warn(`[config] Invalid OAUTH_MODE="${raw}". Expected "off" or "on"; defaulting to OAuth.`);
    return "oauth";
  }

  /**
   * Resolve the target venue from HOTSTUFF_NETWORK.
   * Accepts "mainnet" | "testnet" (case-insensitive). Defaults to mainnet.
   * Exported so the display label in constants.ts stays in sync.
   */
  export function resolveNetwork(): Network {
    const raw = envStr("HOTSTUFF_NETWORK")?.toLowerCase();
    if (raw === "testnet") return "testnet";
    if (!raw || raw === "mainnet") return "mainnet";

    console.warn(`[config] Invalid HOTSTUFF_NETWORK="${raw}". Expected "mainnet" or "testnet"; defaulting to mainnet.`);
    return "mainnet";
  }
  
  // ── Public helpers ─────────────────────────────────────────────────────────
  
  /**
   * Validate and normalise a raw private key string.
   *
   * Rules:
   *   - Must be exactly 64 hex characters
   *   - May be supplied with or without "0x" prefix
   *   - Returns undefined and logs a warning if invalid (never throws)
   *
   * Returning undefined (instead of throwing) means a bad key in env won't
   * crash the whole server — read tools still work, write tools will fail
   * gracefully with a "no exchange client" message.
   */
  export function parsePrivateKey(raw: string | undefined): `0x${string}` | undefined {
    if (!raw) return undefined;
  
    // Normalise: ensure 0x prefix
    const s = raw.trim().startsWith("0x") ? raw.trim() : `0x${raw.trim()}`;
  
    // Must be exactly 0x + 64 hex chars = 66 chars total
    if (!/^0x[0-9a-fA-F]{64}$/.test(s)) {
      console.warn(
        `[config] ⚠️  Ignoring malformed private key. ` +
        `Expected 0x-prefixed 64 hex chars, got length ${s.length - 2}.`
      );
      return undefined;
    }
  
    return s as `0x${string}`;
  }
  
  // ── Main exports ───────────────────────────────────────────────────────────
  
  /**
   * Load the base server config from environment variables.
   * Called once at startup in index.ts.
   */

  export function loadBaseConfig(): ServerConfig {
    return {
      port: envNum("PORT", envNum("HOTSTUFF_MCP_PORT", 3100)),

      authToken: undefined,

      authMode: envAuthMode(),
      network: resolveNetwork(),
      oauthIssuerUrl: envStr("OAUTH_ISSUER_URL"),
      mcpResourceUri: envStr("MCP_RESOURCE_URI"),
      mcpBaseUrl: envStr("MCP_BASE_URL"),

      // Account address: 0x-prefixed Ethereum address
      accountAddress: envStr("HOTSTUFF_ACCOUNT_ADDRESS"),
  
      // Agent key: used for signing trade orders.
      agentPrivateKey: parsePrivateKey(
        envStr("HOTSTUFF_AGENT_PRIVATE_KEY") 
      ),
  
      // SDK HTTP timeout in milliseconds. 3s is aggressive — bump to 6000 on slow networks.
      httpTimeoutMs: envNum("HOTSTUFF_HTTP_TIMEOUT_MS", 3000),

      cacheMaxMb: envNum("HOTSTUFF_CACHE_MAX_MB", 64),
  
      // Venue URL overrides for the active network. Network-neutral keys are
      // preferred; the legacy HOTSTUFF_MAINNET_* keys are still read as a
      // fallback. Undefined → SDK uses its built-in defaults for the network.
      // Testnet REST API: https://testnet-api.hotstuff.trade
      endpoints: {
        apiUrl: envStr("HOTSTUFF_API_URL") ?? envStr("HOTSTUFF_MAINNET_API_URL"),
        rpcUrl: envStr("HOTSTUFF_RPC_URL") ?? envStr("HOTSTUFF_MAINNET_RPC_URL"),
        wsUrl:  envStr("HOTSTUFF_WS_URL")  ?? envStr("HOTSTUFF_MAINNET_WS_URL"),
      },
    };
  }
  
  /**
   * Merge per-request credential headers on top of the base config.
   *
   * Why: Cursor passes credentials as HTTP headers in .cursor/mcp.json.
   *      This lets each user supply their own account without restarting the server.
   *
   * Header names (lowercase as per HTTP spec):
   *   x-hotstuff-account-address      → accountAddress
   *   x-hotstuff-agent-private-key    → agentPrivateKey
   *
   * Spread order: base config first, then overrides — so env is always the fallback.
   */
  export function mergeCredentials(
    base: ServerConfig,
    headers: Record<string, string | string[] | undefined>
  ): ServerConfig {
    // Helper: extract single string value from header (handles multi-value arrays)
    function hdr(key: string): string | undefined {
      const v = headers[key];
      return Array.isArray(v) ? v[0] : v;  // Take first value if header repeated
    }
  
    return {
      ...base,   // Start from base config
  
      // Override accountAddress if provided in header
      accountAddress:
        hdr("x-hotstuff-account-address") ?? base.accountAddress,

      // Prefer server-side env when set; stale MCP clients can keep old headers
      // alive across reconnects, but the local server key should be authoritative.
      agentPrivateKey:
        base.agentPrivateKey ?? parsePrivateKey(hdr("x-hotstuff-agent-private-key")),
        
    };
  }
  
  /**
   * Return a safe copy of config for logging.
   * Replaces private key values with "[REDACTED]" — never log raw keys.
   */
  export function redactConfig(cfg: ServerConfig): Record<string, unknown> {
    return {
      port:             cfg.port,
      authMode:         cfg.authMode,
      network:          cfg.network,
      oauthIssuerUrl:   cfg.oauthIssuerUrl,
      mcpResourceUri:   cfg.mcpResourceUri,
      mcpBaseUrl:       cfg.mcpBaseUrl,
      accountAddress:   cfg.accountAddress,
      agentPrivateKey:  cfg.agentPrivateKey  ? "0x[REDACTED]" : "(not set)",
      httpTimeoutMs:    cfg.httpTimeoutMs,
      cacheMaxMb:       cfg.cacheMaxMb,
      endpoints:        cfg.endpoints,
    };
  }
