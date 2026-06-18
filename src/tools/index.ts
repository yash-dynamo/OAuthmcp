// PURPOSE: Single aggregation point - registerAllTools() is the only
//          function server.ts needs to import.
//
// WHY ONE FUNCTION:
//   server.ts stays clean. Adding a new tool group means:
//     1. Create src/tools/myGroup.ts with registerMyGroupTools()
//     2. Import + call it here
//   server.ts never changes.
// ═══════════════════════════════════════════════════════════════════════════

import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../context.ts";

// Import each tool group's registration function
import { registerHelp }         from "./help.ts";      // 1 tool:  help
import { registerMarketTools }  from "./market.ts";    // 6 tools: search_markets → show_market_overview
import { registerAccountTools } from "./account.ts";   // 3 tools: get_portfolio → show_portfolio_chart
import { registerExecuteTools } from "./execute.ts";   // 8 tools: suggest_trade → modify_position

/**
 * Register all 18 tools on the McpServer instance.
 *
 * Called once per session in server.ts → createServer().
 * getCtx is a getter (not the ctx itself) so tools always access the latest
 * context — important for per-call credential overrides.
 *
 * Registration order is cosmetic (tools have no inter-dependency at registration time).
 */
export function registerAllTools(
  server: McpServer,
  getCtx: () => HotstuffContext   // Getter, not value — context may be rebuilt per-call
): void {
  registerHelp(server);                          // capabilities group
  registerMarketTools(server, getCtx);           // market group (read, no creds)
  registerAccountTools(server, getCtx);          // account group (read, needs address)
  registerExecuteTools(server, getCtx);          // execute group (write, needs signing key)
}