// PURPOSE: HTTP server entry point. Handles SSE session lifecycle.
//
// ROUTES:
//   GET  /health                              — uptime probe (no auth required)
//   GET  /.well-known/oauth-protected-resource — OAuth protected-resource metadata
//   GET  /mcp                                 — open MCP SSE session
//   POST /mcp                                 — OAuth-protected Streamable HTTP probe
//   POST /messages?sessionId=                 — deliver JSON-RPC payload to session
//
// WHY node:http (not Bun.serve):
//   @modelcontextprotocol/sdk's SSEServerTransport expects Node.js
//   IncomingMessage + ServerResponse objects. Bun fully supports the
//   node:http module, so we use it directly for zero adapter overhead.
//   Bun.serve uses the Fetch API (Request/Response) which doesn't match
//   the Node http types SSEServerTransport needs internally.
//
// SESSION LIFECYCLE:
//   1. Client opens GET /mcp
//   2. handleAuth() checks OAuth bearer token when OAUTH_MODE=on
//   3. mergeCredentials() builds session config from headers
//   4. createContext() builds SDK clients
//   5. createServer() builds McpServer with all tools
//   6. SSEServerTransport is created — it sets SSE headers and sends endpoint event
//   7. mcpServer.connect(transport) — MCP handshake begins
//   8. sessionId → { transport } stored in sessions map
//   9. Client posts JSON-RPC to POST /messages?sessionId=<id>
//  10. transport.handlePostMessage() dispatches to the right tool handler
//  11. Client disconnects → transport.onclose → session cleaned up
// ═══════════════════════════════════════════════════════════════════════════

// Bun supports node:http fully — this is the idiomatic way to use
import http from "node:http";

// SSEServerTransport: manages one SSE connection (sends events, receives POST)
// It takes (messagesPath, res) where res is a Node ServerResponse
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";

// Our modules
import { loadBaseConfig, mergeCredentials, redactConfig } from "./src/config.ts";
import { createContext }  from "./src/context.ts";
import { createServer }   from "./server.ts";
import { getStateManager, initStateManager } from "./src/cache/state-manager.ts";
import {
  handleAuth,
  protectedResourceMetadata,
  type AuthResult,
} from "./src/auth/index.ts";

// `/mcp` is the canonical URL configured in Cursor and advertised as the
// OAuth protected resource. This server still uses SSE transport internally:
// clients open GET /mcp, then POST JSON-RPC envelopes to /messages.
const MCP_PATH = "/mcp";
const MESSAGES_PATH = "/messages";
const METADATA_PATH = "/.well-known/oauth-protected-resource";
const METADATA_MCP_PATH = "/.well-known/oauth-protected-resource/mcp";

// ── Startup ────────────────────────────────────────────────────────────────

// Load config once from env at startup (not per-request)
const baseConfig = loadBaseConfig();
initStateManager({ maxMb: baseConfig.cacheMaxMb });

// Log safe (redacted) config so you can verify env is loaded correctly
console.log("[hotstuff-mcp] Starting with config:", redactConfig(baseConfig));

// ── Session store ──────────────────────────────────────────────────────────

// In-memory map of active sessions.
// Key:   sessionId (UUID string, generated per connection)
// Value: transport and optional OAuth subject for logging
//
// Why only transport (not McpServer)?
//   McpServer is linked to its transport. The transport is what we need
//   for POST /messages routing. McpServer stays in scope via closure.
//
// Limitation: in-memory = not distributed. One process only.
//   For multi-process: use Redis pub/sub or a message broker.
const sessions = new Map<string, { transport: SSEServerTransport; userId?: string }>();

// ── Helpers ────────────────────────────────────────────────────────────────

/** Write a JSON response and end the response. */
function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type":  "application/json",
    "Content-Length": Buffer.byteLength(text),  // Explicit length for non-streaming
  });
  res.end(text);
}

/** Write a plain text error and end the response. */
function sendError(
  res: http.ServerResponse,
  status: number,
  message: string,
  headers: http.OutgoingHttpHeaders = {}
): void {
  res.writeHead(status, { "Content-Type": "text/plain", ...headers });
  res.end(message);
}

function sendAuthFailure(res: http.ServerResponse, auth: Extract<AuthResult, { ok: false }>): void {
  const headers: http.OutgoingHttpHeaders = {};
  if (auth.wwwAuthenticate) {
    headers["WWW-Authenticate"] = auth.wwwAuthenticate;
  }
  sendError(res, auth.status, auth.message, headers);
}

// ── Route: GET /health ─────────────────────────────────────────────────────

function handleHealth(res: http.ServerResponse): void {
  sendJson(res, 200, {
    status:   "ok",
    sessions: sessions.size,
    ts:       Date.now(),
    version:  "0.1.0",
    cache:    getStateManager().stats(),
  });
}

// ── Route: GET /.well-known/oauth-protected-resource ───────────────────────

function handleProtectedResourceMetadata(res: http.ServerResponse): void {
  sendJson(res, 200, protectedResourceMetadata(baseConfig));
}

// ── Route: GET /mcp ────────────────────────────────────────────────────────

async function handleMcpSse(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  auth: Extract<AuthResult, { ok: true }>
): Promise<void> {

  // In no-auth mode, Cursor can still pass local credentials as headers.
  // In OAuth mode, createContext() will prefer token claims for account identity.
  const sessionConfig = mergeCredentials(
    baseConfig,
    req.headers as Record<string, string>  // Node headers are lowercase strings
  );

  // Create Hotstuff SDK clients (HttpTransport + InfoClient + optional ExchangeClient)
  const ctx = createContext(sessionConfig, auth.session);

  // Create a fully configured McpServer with all 18 tools + resources + prompts
  const mcpServer = createServer(ctx);

  // SSEServerTransport owns the response stream and sends an initial endpoint
  // event with /messages?sessionId=<uuid>, which the client uses for JSON-RPC.
  const transport = new SSEServerTransport(MESSAGES_PATH, res);

  // Store transport keyed by sessionId (set by SSEServerTransport internally)
  // We read it after connect() because SSEServerTransport assigns sessionId
  // during the connect handshake.
  await mcpServer.connect(transport);

  // After connect, transport.sessionId is available
  const sessionId = transport.sessionId;
  sessions.set(sessionId, {
    transport,
    userId: auth.session?.claims.sub,
  });

  console.log(
    `[mcp]  session opened: ${sessionId}` +
    ` | user: ${auth.session?.claims.sub ?? "none"}` +
    ` | account: ${ctx.config.accountAddress ?? "anon"}` +
    ` | signer: ${ctx.signerAddress ?? "none"}` +
    ` | exchange: ${ctx.exchange ? "ready" : "read-only"}`
  );

  // Cleanup when the SSE connection closes (client disconnects, timeout, etc.)
  // SSEServerTransport calls onclose when the underlying response ends.
  transport.onclose = () => {
    sessions.delete(sessionId);
    console.log(`[mcp]  session closed: ${sessionId}`);
  };
}

// ── Route: POST /messages ──────────────────────────────────────────────────

async function handleMessages(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  auth: Extract<AuthResult, { ok: true }>
): Promise<void> {

  // Extract sessionId from query string: /messages?sessionId=<uuid>
  const sessionId = url.searchParams.get("sessionId");
  if (!sessionId) {
    sendError(res, 400, "Missing sessionId query parameter.");
    return;
  }

  // Look up the transport for this session
  const session = sessions.get(sessionId);
  if (!session) {
    sendError(res, 404, `Session "${sessionId}" not found. The SSE connection may have closed.`);
    return;
  }

  // Read the raw request body (JSON-RPC 2.0 envelope)
  const body = await readBody(req);

  // Dispatch to the transport — it parses JSON-RPC and routes to the right tool handler.
  // The response is sent back over the SSE stream (not this POST response).
  // This POST response just acknowledges receipt.
  await session.transport.handlePostMessage(req, res, body);
}

// ── Body reader ────────────────────────────────────────────────────────────

/**
 * Read the full request body as a string.
 * Node's IncomingMessage is a ReadableStream — we accumulate chunks.
 */
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    req.on("data",  (chunk: Buffer) => chunks.push(chunk));
    req.on("end",   () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function isMcpTransportPath(pathname: string): boolean {
  return pathname === MCP_PATH || pathname === MESSAGES_PATH;
}

// All MCP transport requests pass through auth before method-specific routing.
// This is important for Cursor: it may probe POST /mcp first, and it must see
// the OAuth challenge instead of a plain 404/405 from transport negotiation.
async function authenticateMcpTransport(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<Extract<AuthResult, { ok: true }> | undefined> {
  const auth = await handleAuth(req, baseConfig);
  if (!auth.ok) {
    sendAuthFailure(res, auth);
    return undefined;
  }
  return auth;
}

// ── HTTP Server ────────────────────────────────────────────────────────────

const httpServer = http.createServer(async (req, res) => {
  // Parse URL once — used for pathname and searchParams routing
  const url = new URL(req.url ?? "/", `http://localhost:${baseConfig.port}`);
  const { pathname } = url;

  try {
    // Route: GET /health — no auth, lightweight probe
    if (req.method === "GET" && pathname === "/health") {
      handleHealth(res);
      return;
    }

    if (
      req.method === "GET" &&
      (pathname === METADATA_PATH || pathname === METADATA_MCP_PATH)
    ) {
      handleProtectedResourceMetadata(res);
      return;
    }

    if (isMcpTransportPath(pathname)) {
      const auth = await authenticateMcpTransport(req, res);
      if (!auth) return;

      // Route: GET /mcp — open the SSE stream after OAuth has succeeded.
      if (req.method === "GET" && pathname === MCP_PATH) {
        await handleMcpSse(req, res, auth);
        return;
      }

      // Route: POST /messages — deliver JSON-RPC to existing session
      if (req.method === "POST" && pathname === MESSAGES_PATH) {
        await handleMessages(req, res, url, auth);
        return;
      }

      // We do not implement Streamable HTTP yet. After a valid bearer token,
      // POST /mcp returns 405 so clients that support SSE fallback can continue.
      sendError(res, 405, `Method not allowed: ${req.method} ${pathname}`, {
        Allow: pathname === MESSAGES_PATH ? "POST" : "GET",
      });
      return;
    }

    // All other routes → 404
    sendError(res, 404, `Not found: ${req.method} ${pathname}`);

  } catch (err) {
    // Catch unhandled errors — prevent server from crashing on bad requests
    console.error("[server] Unhandled error:", err);
    if (!res.headersSent) {
      sendError(res, 500, "Internal server error.");
    }
  }
});

// ── Listen ─────────────────────────────────────────────────────────────────

httpServer.listen(baseConfig.port, () => {
  console.log(`\n[hotstuff-mcp]  Listening on http://localhost:${baseConfig.port}`);
  console.log(`[hotstuff-mcp]    GET  http://localhost:${baseConfig.port}/health`);
  console.log(`[hotstuff-mcp]    GET  http://localhost:${baseConfig.port}${MCP_PATH}      ← MCP clients connect here`);
  console.log(`[hotstuff-mcp]    POST http://localhost:${baseConfig.port}${MESSAGES_PATH}  ← JSON-RPC tool calls`);
  console.log(`[hotstuff-mcp]    Auth: ${baseConfig.authMode === "oauth" ? "OAUTH (Bearer JWT required)" : "DISABLED (dev mode — open to all)"}`);
  console.log(`\n[hotstuff-mcp] Add to .cursor/mcp.json:`);
  console.log(`  { "mcpServers": { "hotstuff": { "url": "http://localhost:${baseConfig.port}${MCP_PATH}" } } }\n`);
});

// Graceful shutdown on Ctrl+C / SIGTERM (important for clean session cleanup)
process.on("SIGINT",  () => { console.log("\n[hotstuff-mcp] Shutting down…"); httpServer.close(); process.exit(0); });
process.on("SIGTERM", () => { console.log("\n[hotstuff-mcp] Shutting down…"); httpServer.close(); process.exit(0); });
