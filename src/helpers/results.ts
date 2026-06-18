// PURPOSE: The three canonical MCP tool response shapes.
//          Every tool handler returns one of these — never raw objects.
//
// SHAPES:
//   ok()              → success read result (JSON text in content[])
//   toolError()       → failure (isError=true, human message, no stack)
//   buildWidget()     → widget result for ChatGPT Apps (structuredContent + _meta)
//   credentialRequest()→ missing-creds widget (triggers ChatGPT credential form)
//
// WHY THREE SHAPES:
//   MCP spec allows isError for tool failures (keeps session alive, unlike throw).
//   structuredContent is the ChatGPT Apps widget protocol.
//   ok() is the default for all read tools — Cursor/Claude Desktop show its text.
// ═══════════════════════════════════════════════════════════════════════════

// The MCP SDK type for a tool result.
// content[] is always required. The rest are optional.
export interface McpToolResult {
    content: Array<{ type: "text"; text: string }>;  // Text shown in Cursor/Claude Desktop
    structuredContent?: Record<string, unknown>;      // Widget data for ChatGPT Apps
    _meta?: Record<string, unknown>;                  // Widget metadata for ChatGPT Apps
    isError?: boolean;                                // true = tool error (shown differently)
    // Index signature required for structural compatibility with the MCP SDK's
    // CallToolResult type (which carries `[x: string]: unknown`). Without it,
    // tool callbacks returning McpToolResult fail to type-check.
    [key: string]: unknown;
  }
  
  // ── ok() ───────────────────────────────────────────────────────────────────
  
  /**
   * Successful tool result.
   *
   * Serialises payload as indented JSON string into content[0].text.
   * Indentation (null, 2) makes it readable in Cursor's tool output panel.
   *
   * Usage:
   *   return ok({ symbol: "BTC-PERP", price: 65432 });
   */
  export function ok(payload: unknown): McpToolResult {
    const text =
      typeof payload === "string"
        ? payload
        : JSON.stringify(payload, null, 2);

    return {
      content: [{
        type: "text",
        text,
      }],
    };
  }
  
  // ── toolError() ────────────────────────────────────────────────────────────
  
  /**
   * Tool error result — marks isError=true so the MCP host knows this is a failure.
   *
   * IMPORTANT: Never pass raw Error objects or stack traces here.
   *   - Stacks expose file paths and internal logic
   *   - Private key values might appear in error messages from the SDK
   *   - Always pass a clean, user-facing string
   *
   * Usage:
   *   return toolError(`analyze_market failed for ${symbol}: rate limit`); 
   */
  export function toolError(message: string): McpToolResult {
    return {
      content: [{
        type: "text",
        text: message,           // Plain string — no JSON wrapping (it's already readable)
      }],
      isError: true,             // MCP spec flag: host highlights this as an error
    };
  }
  
  // ── buildWidget() ─────────────────────────────────────════════════════════
  
  /**
   * Widget tool result — used for portfolio, trade signal, market picks.
   *
   * Three-layer output:
   *   content[]           → JSON text shown in Cursor/Claude Desktop (fallback)
   *   structuredContent   → typed widget data read by ChatGPT Apps via window.openai.toolOutput()
   *   _meta               → widget routing info: which HTML file to load, display hints
   *
   * _meta keys explained:
   *   ui.resourceUri                    → the MCP resource URI of the HTML widget file
   *   openai/outputTemplate             → Handlebars-like template (simple pass-through)
   *   openai/toolInvocation/invoking    → Text shown in ChatGPT while widget loads
   *   openai/toolInvocation/invoked     → Text shown after widget loads
   *
   * Usage:
   *   return buildWidget("portfolio", { account: {...}, positions: [...] });
   */
  export function buildWidget(
    widgetName: "portfolio" | "trade-signal" | "credentials",
    data: Record<string, unknown>,
    text = JSON.stringify(data, null, 2)
  ): McpToolResult {
    // The MCP resource URI the ChatGPT Apps host will fetch to get the HTML
    const resourceUri = `ui://widget/${widgetName}.html`;
  
    return {
      // Fallback text for clients that don't render widgets (Cursor, Claude Desktop)
      content: [{
        type: "text",
        text,
      }],
  
      // Typed widget payload — ChatGPT injects this via window.openai.toolOutput()
      structuredContent: {
        widget: widgetName,   // Widget type identifier (used by the HTML to self-configure)
        data,                 // The actual payload (portfolio, trade signal, etc.)
      },
  
      // Widget routing metadata consumed by the ChatGPT Apps runtime
      _meta: {
        ui: {
          resourceUri,        // Points to ui://widget/*.html — fetched by ChatGPT Apps
        },
        // Simple template — ChatGPT Apps passes structuredContent.data to the widget
        "openai/outputTemplate": `{{data}}`,
        // UX strings shown during widget load lifecycle
        "openai/toolInvocation/invoking": `Loading ${widgetName}…`,
        "openai/toolInvocation/invoked":  `${widgetName} ready`,
      },
    };
  }
  
  // ── credentialRequest() ────────────────────────────────────────────────────
  
  /**
   * Special credential-request widget.
   *
   * Returned when a tool needs accountAddress/agentPrivateKey but neither
   * the session config nor the tool args have them.
   *
   * In ChatGPT Apps: renders the credentials.html widget (a form).
   * In Cursor: shows JSON with the missing fields listed — user adds them to mcp.json.
   *
   * Usage:
   *   if (!userAddr) return credentialRequest(["accountAddress"]);
   */
  export function credentialRequest(missingFields: string[]): McpToolResult {
    return buildWidget("credentials", {
      type: "credential_request",        // Widget self-identifies as credential form
      missingFields,                     // e.g. ["accountAddress", "agentPrivateKey"]
      message:
        `Please provide: ${missingFields.join(", ")}. ` +
        `In Cursor: add them to .cursor/mcp.json → mcpServers → hotstuff → headers.`,
    });
  }
