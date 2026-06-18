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
  import { createWalletClient, http } from "viem";          
  import { mainnet } from "viem/chains";                    
  import type { ServerConfig, CredentialOverrides } from "./config.ts";
  import { parsePrivateKey } from "./config.ts";
  
  // ── Context type ───────────────────────────────────────────────────────────
  
  /**
   * Everything a tool handler needs to call the Hotstuff SDK.
   * Passed as a getter (not direct reference) so it can be swapped
   * per-call via withCredentialOverrides without rebuilding the server.
   */
  export interface HotstuffContext {
    config: ServerConfig;                   // The config that produced this context
    transport: HttpTransport;               // Shared HTTP transport
    info: InfoClient;                       // Read-only Hotstuff API client
    exchange: ExchangeClient | undefined;   // Write client — undefined if no signing key
    signerAddress: string | undefined;      // Derived from agentprivate key 
  }
  
  // ── Internal builders ─────────────────────────────────────────────────────
  
  /**
   * Build the endpoint object for HttpTransport.
   * Starts from SDK's mainnet defaults, then applies any env overrides.
   * This prevents a single override from wiping all other endpoint fields.
   */
  function buildEndpoints(cfg: ServerConfig) {
    // ENDPOINTS_URLS.mainnet is the complete mainnet endpoint config from the SDK
    const base = ENDPOINTS_URLS.mainnet;
    return {
      ...base,                                                           // Keep all SDK defaults
      ...(cfg.endpoints.apiUrl ? { apiBase: cfg.endpoints.apiUrl } : {}), // Override REST base if set
      ...(cfg.endpoints.rpcUrl ? { rpc:     cfg.endpoints.rpcUrl } : {}), // Override RPC if set
      ...(cfg.endpoints.wsUrl  ? { ws:      cfg.endpoints.wsUrl  } : {}), // Override WS if set
    };
  }
  
  /**
   * Build a viem WalletClient from a raw agent private key.
   * The WalletClient is what ExchangeClient uses internally to sign EIP-712 payloads.
   *
   * Returns: { account (for address extraction), client (for ExchangeClient) }
   */
  function buildWalletClient(key: `0x${string}`) {
    // privateKeyToAccount turns a 0x hex key into a viem LocalAccount with signTypedData
    const account = privateKeyToAccount(key);
  
    // createWalletClient wraps the account in a transport-aware signing interface
    // mainnet chain is required for EIP-712 domain — Hotstuff uses chainId=1
    const client = createWalletClient({
      account,
      chain: mainnet,
      transport: http(),   // Uses default fetch-based HTTP (signing is done locally, no RPC needed)
    });
  
    return { account, client };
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
   *   4. If signing key present → create WalletClient → create ExchangeClient
   */
  export function createContext(config: ServerConfig): HotstuffContext {
    // Step 1: resolve final endpoint config (SDK defaults + any overrides)
    const endpoints = buildEndpoints(config);
  
    // Step 2: shared HTTP transport — both InfoClient and ExchangeClient use this
    // isTestnet: false → mainnet. timeoutMs: from config (default 3000ms).
    const transport = new HttpTransport({
      isTestnet: false,
      timeoutMs: config.httpTimeoutMs,
      endpoints,
    });
  
    // Step 3: InfoClient — handles all read-only SDK calls (ticker, instruments, etc.)
    const info = new InfoClient({ transport });
  
    // Step 4: ExchangeClient — optional, built only if a signing key is available
    let exchange: ExchangeClient | undefined;
    let signerAddress: string | undefined;
  
    // Prefer agentPrivateKey (trading key)
    const signingKey = config.agentPrivateKey;
  
    if (signingKey) {
      try {
        // Build viem WalletClient from the agent private key
        const { account, client } = buildWalletClient(signingKey);
  
        // Record the derived address for preflight checks
        signerAddress = account.address;
  
        // ExchangeClient wraps the SDK exchange endpoint + signing.
        // SDK constructor signature (IExchangeClientParameters): { transport, wallet }.
        // The trading account is derived from the signing wallet — it is NOT
        // a constructor parameter, and exchange methods do not take accountAddress.
        exchange = new ExchangeClient({
          transport,
          wallet: client,
        });
      } catch (err) {
        // Non-fatal: bad key format that slipped past parsePrivateKey, or SDK version mismatch
        console.warn("[context] ⚠️  ExchangeClient failed to initialise:", err);
        // exchange stays undefined — write tools will fail gracefully
      }
    }
  
    return { config, transport, info, exchange, signerAddress };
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
    return createContext(newConfig);
  }
  
  // ── Guard helpers (used inside tool handlers) ─────────────────────────────
  
  /**
   * Assert exchange client exists and return it.
   * Throws a clear, user-facing error if no signing key is configured.
   * Tools call this before any write operation.
   */
  export function requireExchange(ctx: HotstuffContext): ExchangeClient {
    if (!ctx.exchange) {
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
      throw new Error(
        "Account address is required for this tool. " +
        "Pass accountAddress as a tool argument, " +
        "or set x-hotstuff-account-address header in .cursor/mcp.json."
      );
    }
    return addr;
  }