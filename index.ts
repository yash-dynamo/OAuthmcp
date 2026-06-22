// PURPOSE: HTTP server entry point. Handles SSE session lifecycle.
//
// ROUTES:
//   GET  /health              — uptime probe (no auth required)
//   GET  /sse                 — open new MCP session → SSEServerTransport
//   POST /messages?sessionId= — deliver JSON-RPC payload to existing session
//
// WHY node:http (not Bun.serve):
//   @modelcontextprotocol/sdk's SSEServerTransport expects Node.js
//   IncomingMessage + ServerResponse objects. Bun fully supports the
//   node:http module, so we use it directly for zero adapter overhead.
//   Bun.serve uses the Fetch API (Request/Response) which doesn't match
//   the Node http types SSEServerTransport needs internally.
//
// SESSION LIFECYCLE:
//   1. Client opens GET /sse
//   2. authenticateRequest() checks bearer token (skipped if no authToken set)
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

// ── Startup ────────────────────────────────────────────────────────────────

// Load config once from env at startup (not per-request)
const baseConfig = loadBaseConfig();
initStateManager({ maxMb: baseConfig.cacheMaxMb });

// Log safe (redacted) config so you can verify env is loaded correctly
console.log("[hotstuff-mcp] Starting with config:", redactConfig(baseConfig));

// ── Session store ──────────────────────────────────────────────────────────

// In-memory map of active sessions.
// Key:   sessionId (UUID string, generated per connection)
// Value: the SSEServerTransport for that session
//
// Why only transport (not McpServer)?
//   McpServer is linked to its transport. The transport is what we need
//   for POST /messages routing. McpServer stays in scope via closure.
//
// Limitation: in-memory = not distributed. One process only.
//   For multi-process: use Redis pub/sub or a message broker.
const sessions = new Map<string, SSEServerTransport>();

// ── Auth helper ────────────────────────────────────────────────────────────

/**
 * Check Bearer token from Authorization header.
 * If baseConfig.authToken is undefined: always returns true (no-auth dev mode).
 * If set: checks exact match — "Bearer <token>".
 */
function authenticateRequest(req: http.IncomingMessage): boolean {
  if (!baseConfig.authToken) return true;   // Auth disabled — open server

  const header = req.headers["authorization"] ?? "";
  return header === `Bearer ${baseConfig.authToken}`;
}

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
function sendError(res: http.ServerResponse, status: number, message: string): void {
  res.writeHead(status, { "Content-Type": "text/plain" });
  res.end(message);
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

// ── Route: GET /sse ────────────────────────────────────────────────────────

async function handleSse(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {

  // Auth check — 401 if token mismatch
  if (!authenticateRequest(req)) {
    sendError(res, 401, "Unauthorized: missing or invalid Authorization header.");
    return;
  }

  // Build session-specific config by merging credential headers on top of base
  // This is how Cursor passes per-user credentials without restarting the server
  const sessionConfig = mergeCredentials(
    baseConfig,
    req.headers as Record<string, string>  // Node headers are lowercase strings
  );

  // Create Hotstuff SDK clients (HttpTransport + InfoClient + optional ExchangeClient)
  const ctx = createContext(sessionConfig);

  // Create a fully configured McpServer with all 18 tools + resources + prompts
  const mcpServer = createServer(ctx);

  // SSEServerTransport:
  //   - First arg: the path where clients should POST messages.
  //     This is the relative path — the client combines it with the host.
  //   - Second arg: the Node ServerResponse — transport takes ownership of it,
  //     sets "Content-Type: text/event-stream", "Cache-Control: no-cache", etc.,
  //     and writes SSE frames directly to it.
  //
  // The transport also generates a sessionId and sends it in the first SSE event
  // ("endpoint" event: "data: /messages?sessionId=<uuid>")
  // so the client knows where to POST its JSON-RPC messages.
  const transport = new SSEServerTransport("/messages", res);

  // Store transport keyed by sessionId (set by SSEServerTransport internally)
  // We read it after connect() because SSEServerTransport assigns sessionId
  // during the connect handshake.
  await mcpServer.connect(transport);

  // After connect, transport.sessionId is available
  const sessionId = transport.sessionId;
  sessions.set(sessionId, transport);

  console.log(
    `[sse]  session opened: ${sessionId}` +
    ` | account: ${sessionConfig.accountAddress ?? "anon"}` +
    ` | signer: ${ctx.signerAddress ?? "none"}` +
    ` | exchange: ${ctx.exchange ? "ready" : "read-only"}`
  );

  // Cleanup when the SSE connection closes (client disconnects, timeout, etc.)
  // SSEServerTransport calls onclose when the underlying response ends.
  transport.onclose = () => {
    sessions.delete(sessionId);
    console.log(`[sse]  session closed: ${sessionId}`);
  };
}

// ── Route: POST /messages ──────────────────────────────────────────────────

async function handleMessages(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL
): Promise<void> {

  // Auth check
  if (!authenticateRequest(req)) {
    sendError(res, 401, "Unauthorized");
    return;
  }

  // Extract sessionId from query string: /messages?sessionId=<uuid>
  const sessionId = url.searchParams.get("sessionId");
  if (!sessionId) {
    sendError(res, 400, "Missing sessionId query parameter.");
    return;
  }

  // Look up the transport for this session
  const transport = sessions.get(sessionId);
  if (!transport) {
    sendError(res, 404, `Session "${sessionId}" not found. The SSE connection may have closed.`);
    return;
  }

  // Read the raw request body (JSON-RPC 2.0 envelope)
  const body = await readBody(req);

  // Dispatch to the transport — it parses JSON-RPC and routes to the right tool handler.
  // The response is sent back over the SSE stream (not this POST response).
  // This POST response just acknowledges receipt.
  await transport.handlePostMessage(req, res, body);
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

    // Route: GET /sse — open MCP session
    if (req.method === "GET" && pathname === "/sse") {
      await handleSse(req, res);
      return;
    }

    // Route: POST /messages — deliver JSON-RPC to existing session
    if (req.method === "POST" && pathname === "/messages") {
      await handleMessages(req, res, url);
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
  console.log(`[hotstuff-mcp]    GET  http://localhost:${baseConfig.port}/sse      ← MCP clients connect here`);
  console.log(`[hotstuff-mcp]    POST http://localhost:${baseConfig.port}/messages  ← JSON-RPC tool calls`);
  console.log(`[hotstuff-mcp]    Auth: ${baseConfig.authToken ? "ENABLED (Bearer token required)" : "DISABLED (dev mode — open to all)"}`);
  console.log(`\n[hotstuff-mcp] Add to .cursor/mcp.json:`);
  console.log(`  { "mcpServers": { "hotstuff": { "url": "http://localhost:${baseConfig.port}/sse" } } }\n`);
});

// Graceful shutdown on Ctrl+C / SIGTERM (important for clean session cleanup)
process.on("SIGINT",  () => { console.log("\n[hotstuff-mcp] Shutting down…"); httpServer.close(); process.exit(0); });
process.on("SIGTERM", () => { console.log("\n[hotstuff-mcp] Shutting down…"); httpServer.close(); process.exit(0); });
