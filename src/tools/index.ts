// PURPOSE: Single aggregation point - registerAllTools() is the only
//          function server.ts needs to import.
//
// Registration order: help → info → account → execute

import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../context.ts";

import { registerHelp }         from "./help.ts";
import { registerInfoTools }    from "./info/index.ts";
import { registerAccountTools } from "./account/index.ts";
import { registerExecuteTools } from "./execute/index.ts";

export function registerAllTools(
  server: McpServer,
  getCtx: () => HotstuffContext
): void {
  registerHelp(server);
  registerInfoTools(server, getCtx);
  registerAccountTools(server, getCtx);
  registerExecuteTools(server, getCtx);
}
