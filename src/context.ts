// ═══════════════════════════════════════════════════════════════════════════
// src/context.ts
//
// PURPOSE: Build and expose the Hotstuff SDK clients for a session.
//          One context per SSE session. Can be rebuilt per-call when
//          credential overrides arrive inside tool arguments.
//
// SDK CLASSES USED:
//   HttpTransport   — shared HTTP layer (info + exchange share it)
//   InfoClient      — all read-only market/account methods
//   ExchangeClient  — all write/signing methods (optional — needs private key)
//
// DATA FLOW:
//   ServerConfig → createContext() → HotstuffContext
//   HotstuffContext + CredentialOverrides → withCredentialOverrides() → new HotstuffContext
// ═══════════════════════════════════════════════════════════════════════════

import {
    HttpTransport,
    InfoClient,
    ExchangeClient,
    ENDPOINTS_URLS,
  } from "@hotstuff-labs/ts-sdk";
  import { privateKeyToAccount } from "viem/accounts";
  import type { LocalAccount } from "viem";
  import type { ServerConfig, CredentialOverrides } from "./config.ts";
  import { parsePrivateKey } from "./config.ts";
  import { createCustodiedWallet, type CustodiedWallet } from "./auth/custody.ts";
  import type { OAuthSession } from "./auth/types.ts";

  type ExchangeWallet = LocalAccount | CustodiedWallet;
  export type HotstuffExchange = ExchangeClient<HttpTransport, ExchangeWallet>;
  
  // ── Context type ───────────────────────────────────────────────────────────
  
  /**
   * Everything a tool handler needs to call the Hotstuff SDK.
   * Passed as a getter (not direct reference) so it can be swapped
   * per-call via withCredentialOverrides without rebuilding the server.
   */
  export interface HotstuffContext {
    config: ServerConfig;
    oauthSession?: OAuthSession;
    transport: HttpTransport;
    info: InfoClient<HttpTransport>;
    exchange: HotstuffExchange | undefined;
    signerAddress: string | undefined;
  }
  
  // ── Internal builders ─────────────────────────────────────────────────────
  
  /**
   * Build the endpoint object for HttpTransport.
   * Starts from SDK's mainnet defaults, then applies any env overrides.
   * This prevents a single override from wiping all other endpoint fields.
   */
  function buildEndpoints(cfg: ServerConfig) {
    // Start from the SDK's defaults for the selected network, then apply any
    // env overrides on top. The key (mainnet/testnet) must match isTestnet so
    // HttpTransport reads the block we populated.
    const base = ENDPOINTS_URLS[cfg.network];
    const block = {
      api: cfg.endpoints.apiUrl ?? base.api,
      // Hotstuff serves REST + RPC from the same host; when only the API URL is
      // overridden, reuse it for RPC instead of falling back to the SDK default.
      rpc: cfg.endpoints.rpcUrl ?? cfg.endpoints.apiUrl ?? base.rpc,
    };
    return cfg.network === "testnet" ? { testnet: block } : { mainnet: block };
  }
  
  /**
   * Build a LocalAccount from an agent private key and wrap signTypedData with
   * diagnostics. The SDK's ExchangeClient accepts any object with signTypedData —
   * LocalAccount (from privateKeyToAccount) is the simplest and what the official
   * SDK examples use. Wrapping in a WalletClient is unnecessary and can mask issues.
   *
   * Diagnostics logged per call:
   *   [wallet] source | hash | txType — exactly what the exchange will re-hash
   *   [wallet] account | recovered    — confirms our local recovery
   */
  function buildSignerAccount(key: `0x${string}`) {
    return privateKeyToAccount(key);
  }

  /**
   * Fresh trading ExchangeClient — mirrors SDK setupTradingClient().
   * Uses its own HttpTransport so info reads cannot share fetch state with signing.
   */
  export function createTradingExchange(
    config: ServerConfig,
    oauthSession?: OAuthSession
  ): HotstuffExchange {
    const transport = new HttpTransport({
      isTestnet: config.network === "testnet",
      timeout: config.httpTimeoutMs,
      server: buildEndpoints(config),
    });
    const wallet = buildExchangeWallet(config, oauthSession);
    return new ExchangeClient({
      transport,
      wallet,
    });
  }

  function hasScope(session: OAuthSession | undefined, scope: string): boolean {
    return Boolean(session?.claims.scope.includes(scope));
  }

  function buildExchangeWallet(
    config: ServerConfig,
    oauthSession?: OAuthSession
  ): ExchangeWallet {
    if (oauthSession) {
      if (!hasScope(oauthSession, "trade")) {
        throw new Error("OAuth trade scope is required for trading");
      }
      if (!config.oauthIssuerUrl) {
        throw new Error("OAUTH_ISSUER_URL is required for OAuth trading");
      }
      if (!oauthSession.claims.agent || !oauthSession.claims.agent_id) {
        throw new Error("OAuth token must include agent and agent_id claims for trading");
      }
      console.log(
        `[context] building OAuth custodied wallet | agent: ${oauthSession.claims.agent}` +
        ` | agent_id: ${oauthSession.claims.agent_id} | sub: ${oauthSession.claims.sub}`
      );
      return createCustodiedWallet({
        agentAddress: oauthSession.claims.agent,
        agentId: oauthSession.claims.agent_id,
        accessToken: oauthSession.rawToken,
        issuerUrl: config.oauthIssuerUrl,
      });
    }

    const signingKey = config.agentPrivateKey;
    if (!signingKey) {
      throw new Error("agentPrivateKey is required for trading");
    }
    return buildSignerAccount(signingKey);
  }
  
  // ── Main factory ───────────────────────────────────────────────────────────
  
  /**
   * Create a full HotstuffContext from a ServerConfig.
   *
   * Called once per SSE session in index.ts.
   * If no agent private key is configured, exchange is undefined — read tools still work.
   *
   * Construction order matters:
   *   1. Build endpoints from config
   *   2. Create HttpTransport (shared by both clients)
   *   3. Create InfoClient with the transport
   *   4. If signing key present → build LocalAccount → create ExchangeClient
   */
  export function createContext(config: ServerConfig, oauthSession?: OAuthSession): HotstuffContext {
    const effectiveConfig: ServerConfig = {
      ...config,
      // Read account = the funded exchange account (main wallet / delegator),
      // carried in the token's `owner` claim. The `agent` is only the signer,
      // so reads against it return $0. Fall back to agent then env for older
      // tokens that predate the owner claim.
      accountAddress:
        oauthSession?.claims.owner ??
        oauthSession?.claims.agent ??
        config.accountAddress,
    };

    // Step 1: resolve final endpoint config (SDK defaults + any overrides)
    const server = buildEndpoints(effectiveConfig);
  
    // Step 2: shared HTTP transport — both InfoClient and ExchangeClient use this
    // isTestnet flows from HOTSTUFF_NETWORK. timeoutMs: from config (default 3000ms).
    const transport = new HttpTransport({
      isTestnet: effectiveConfig.network === "testnet",
      timeout: effectiveConfig.httpTimeoutMs,
      server,
    });
  
    // Step 3: InfoClient — handles all read-only SDK calls (ticker, instruments, etc.)
    const info = new InfoClient({ transport });
  
    // Step 4: ExchangeClient — optional, built only if a signing key is available
    let exchange: HotstuffExchange | undefined;
    let signerAddress: string | undefined;
  
    // Prefer agentPrivateKey (trading key)
    const signingKey = effectiveConfig.agentPrivateKey;
  
    if (oauthSession) {
      signerAddress = oauthSession.claims.agent;
      if (hasScope(oauthSession, "trade")) {
        try {
          const wallet = buildExchangeWallet(effectiveConfig, oauthSession);
          signerAddress = wallet.address;
          exchange = new ExchangeClient({
            transport,
            wallet,
          });
        } catch (err) {
          console.warn("[context] OAuth ExchangeClient failed to initialise:", err);
        }
      }
    } else if (signingKey) {
      try {
        // Build LocalAccount directly — this is what the official SDK examples use.
        // ExchangeClient accepts any wallet with signTypedData; LocalAccount is the
        // simplest path and avoids any WalletClient middleware differences.
        const signer = buildSignerAccount(signingKey);

        // Record the derived address for preflight checks
        signerAddress = signer.address;
  
        exchange = new ExchangeClient({
          transport,
          wallet: signer,
        });
      } catch (err) {
        // Non-fatal: bad key format that slipped past parsePrivateKey, or SDK version mismatch
        console.warn("[context] ⚠️  ExchangeClient failed to initialise:", err);
        // exchange stays undefined — write tools will fail gracefully
      }
    }
  
    return { config: effectiveConfig, oauthSession, transport, info, exchange, signerAddress };
  }
  
  // ── Per-call credential override ──────────────────────────────────────────
  
  /**
   * Re-create context with credential overrides from tool arguments.
   *
   * Why: Some tools accept accountAddress / agentPrivateKey as inline args
   *      (e.g. execute_order). This lets the user supply creds per-call
   *      without restarting the session or changing Cursor headers.
   *
   * Optimisation: if nothing actually changed, return the same ctx object
   *               to avoid unnecessary client construction.
   */
  export function withCredentialOverrides(
    ctx: HotstuffContext,
    overrides: CredentialOverrides
  ): HotstuffContext {
    if (ctx.oauthSession) {
      return ctx;
    }

    // Check whether any override is different from what's already in ctx
    const changed =
      (overrides.accountAddress    && overrides.accountAddress    !== ctx.config.accountAddress) ||
      (overrides.agentPrivateKey   && overrides.agentPrivateKey   !== ctx.config.agentPrivateKey)  ;
  
    // Nothing changed → reuse same context (no new SDK clients created)
    if (!changed) return ctx;
  
    // Build a new config merging overrides on top of the existing config
    const newConfig: ServerConfig = {
      ...ctx.config,
      accountAddress:    overrides.accountAddress    ?? ctx.config.accountAddress,
      agentPrivateKey:   parsePrivateKey(overrides.agentPrivateKey)   ?? ctx.config.agentPrivateKey,
    };
  
    // Full rebuild — new transport, new info client, new exchange client
    return createContext(newConfig, ctx.oauthSession);
  }
  
  // ── Guard helpers (used inside tool handlers) ─────────────────────────────
  
  /**
   * Assert exchange client exists and return it.
   * Throws a clear, user-facing error if no signing key is configured.
   * Tools call this before any write operation.
   */
  export function requireExchange(ctx: HotstuffContext): HotstuffExchange {
    if (!ctx.exchange) {
      if (ctx.config.authMode === "oauth") {
        const hasTradeScope = ctx.oauthSession?.claims.scope.includes("trade") ?? false;
        if (!hasTradeScope) {
          throw new Error(
            "This tool requires OAuth trade scope. " +
            "Re-authorize with scope including 'trade'."
          );
        }
        throw new Error(
          "This tool requires OAuth trading access with agent and agent_id claims."
        );
      }
      throw new Error(
        "This tool requires a trading signing key. " +
        "Set HOTSTUFF_AGENT_PRIVATE_KEY in .env, " +
        "or pass x-hotstuff-agent-private-key as a header in .cursor/mcp.json."
      );
    }
    return ctx.exchange;  // Type-narrowed: guaranteed non-undefined
  }
  
  /**
   * Assert account address exists and return it.
   * fromArgs takes precedence — allows tools to accept inline address.
   * Throws a clear user-facing error if neither source has an address.
   */
  export function requireAccount(ctx: HotstuffContext, fromArgs?: string): string {
    const addr = fromArgs ?? ctx.config.accountAddress;
    if (!addr) {
      if (ctx.config.authMode === "oauth") {
        throw new Error(
          "Account address is required for this tool. " +
          "In OAuth mode, authorize with a token containing an agent claim."
        );
      }
      throw new Error(
        "Account address is required for this tool. " +
        "Pass accountAddress as a tool argument, " +
        "or set x-hotstuff-account-address header in .cursor/mcp.json."
      );
    }
    return addr;
  }
