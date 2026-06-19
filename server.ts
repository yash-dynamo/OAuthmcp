// PURPOSE: Factory that creates a fully configured McpServer instance.
//          Called once per SSE session in index.ts.
//
// WHAT createServer() DOES:
//   1. Creates a new McpServer (name + version)
//   2. Sets up a ctx getter so tools always see the current context
//   3. Registers all 18 tools via registerAllTools()
//   4. Registers JSON resources (instruments, portfolio, endpoints)
//   5. Registers widget HTML resources (for ChatGPT Apps)
//   6. Registers prompt templates
//   Returns the configured server - caller does mcpServer.connect(transport)
//
// NOT IN THIS FILE:
//   HTTP server, routing, session management — all in index.ts
//   Tool implementations — all in src/tools/
//   SDK client creation — in src/context.ts
// ═══════════════════════════════════════════════════════════════════════════

import { McpServer }           from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFileSync }        from "node:fs";
import { join }                from "node:path";
import type { HotstuffContext } from "./src/context.ts";
import { registerAllTools }    from "./src/tools/index.ts";
import { NETWORK }             from "./src/constants.ts";

/**
 * Create a configured McpServer for one SSE session.
 *
 * @param ctx  The HotstuffContext created from the session's config + headers.
 *             Tools get ctx via a getter — they call getCtx() not ctx directly.
 */
export function createServer(ctx: HotstuffContext): McpServer {

  // McpServer: the main MCP SDK class. name + version appear in the
  // initialize handshake — Cursor shows them in the tool panel.
  const server = new McpServer({
    name:    "hotstuff-mcp",
    version: "0.1.0",
  });

  // ── Context getter ─────────────────────────────────────────────────────────
  // Tools call getCtx() instead of closing over ctx directly.
  // This allows per-call withCredentialOverrides() to return a new ctx
  // without invalidating the closure. In practice: write tools call
  // applyCredOverrides(getCtx(), creds) → new ctx → call exchange.
  // Read tools just call getCtx() → same ctx every time.
  const getCtx = (): HotstuffContext => ctx;

  // ── Tools ─────────────────────────────────────────────────────────────────
  // Registers all 18 tools. See src/tools/index.ts for the full list.
  registerAllTools(server, getCtx);

  // ── JSON Resources ─────────────────────────────────────────────────────────
  // Resources are fetched by the host (not called as tools).
  // In ChatGPT Apps: the host calls these to populate widget context.
  // In Cursor: you can read them via mcp.resource() if your client supports it.

  // hotstuff://instruments — full instruments list snapshot
  server.resource(
    "instruments",                    // Resource name (shown in client UIs)
    "hotstuff://instruments",         // URI (the identifier clients use to fetch)
    { mimeType: "application/json" }, // MIME type hint for the host
    async () => {
      // Live fetch — instruments list is current at time of resource read
      const result = await ctx.info.instruments({ type: "all" });
      return {
        contents: [{
          uri:      "hotstuff://instruments",
          mimeType: "application/json",
          text:     JSON.stringify({
            fetchedAt: new Date().toISOString(),  // Freshness indicator
            ...result,
          }),
        }],
      };
    }
  );

  // hotstuff://endpoints — current SDK endpoint config (useful for debugging)
  server.resource(
    "endpoints",
    "hotstuff://endpoints",
    { mimeType: "application/json" },
    async () => ({
      contents: [{
        uri:      "hotstuff://endpoints",
        mimeType: "application/json",
        text:     JSON.stringify({
          network:   NETWORK,
          endpoints: ctx.config.endpoints,   // Shows which URLs are being used
        }),
      }],
    })
  );

  // hotstuff://portfolio — account snapshot (requires accountAddress in config)
  server.resource(
    "portfolio",
    "hotstuff://portfolio",
    { mimeType: "application/json" },
    async () => {
      const addr = ctx.config.accountAddress;

      // Return an error object (not throw) if address isn't configured
      if (!addr) {
        return {
          contents: [{
            uri:      "hotstuff://portfolio",
            mimeType: "application/json",
            text:     JSON.stringify({
              error: "accountAddress not configured. Add x-hotstuff-account-address header.",
            }),
          }],
        };
      }

      // Fetch summary + positions in parallel. positions() returns IPosition[]
      // (not paginated), so we keep only the 5 most recently updated — that's a
      // useful "latest activity" snapshot without shipping a huge table.
      const [summary, positions] = await Promise.all([
        ctx.info.accountSummary({ user: addr as `0x${string}` }),
        ctx.info.positions({ user: addr as `0x${string}` }),
      ]);

      const latestPositions = [...(positions as unknown as Record<string, unknown>[])]
        .sort((a, b) => Number(b.updated_at ?? 0) - Number(a.updated_at ?? 0))
        .slice(0, 5);

      return {
        contents: [{
          uri:      "hotstuff://portfolio",
          mimeType: "application/json",
          text:     JSON.stringify({
            fetchedAt: new Date().toISOString(),
            address:   addr,
            summary,
            positions: latestPositions,   // latest 5 only
          }),
        }],
      };
    }
  );

  // ── Widget HTML Resources ─────────────────────────────────────────────────
  // ChatGPT Apps fetches these URIs when a tool returns a widget result.
  // The HTML is served inline (from this server, not a CDN).
  // In dev: these are minimal stubs. In production: swap for real React widgets.

  const widgetNames = ["credentials", "portfolio", "trade-signal"] as const;

  for (const name of widgetNames) {
    const uri = `ui://widget/${name}.html`;

    server.resource(
      name,           // Resource name
      uri,            // URI clients use to fetch this widget
      {
        mimeType: "text/html;profile=mcp-app",   // The MIME type ChatGPT Apps looks for
        // OpenAI Apps resource metadata keys
        annotations: {
          "openai/widgetPrefersBorder":  true,           // Show widget with a border
          "openai/widgetDescription":    `Hotstuff ${name} widget`,
          "openai/widgetCSP":            "default-src 'self' 'unsafe-inline'",
        } as Record<string, unknown>,
      },
      async () => ({
        contents: [{
          uri,
          mimeType: "text/html;profile=mcp-app",
          text:     loadWidget(name),   // Read the production HTML from src/widgets/
        }],
      })
    );
  }

  // Prompts are intentionally omitted: the alias engine in src/alias.ts already
  // routes loose natural-language inputs ("short usa500", "trade eth") to the
  // right tool, so pre-baked prompt templates add complexity without benefit.

  return server;
}

// ── Widget HTML loader ──────────────────────────────────────────────────────
// Each widget is a self-contained folder under src/widgets/<name>/index.html.
// Keeping the HTML/CSS/JS on disk (not inline here) cleanly separates widget
// design from server logic — adding a widget is just a new folder, no code change.

// Cache file contents per name — widget HTML is static for the process lifetime.
const widgetCache = new Map<string, string>();

function loadWidget(name: string): string {
  const cached = widgetCache.get(name);
  if (cached) return cached;

  // import.meta.dir is this file's directory (project root). Widgets live in src/widgets.
  const html = readFileSync(join(import.meta.dir, "src", "widgets", name, "index.html"), "utf-8");
  widgetCache.set(name, html);
  return html;
}