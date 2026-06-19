// Registers all 6 market info tools.

import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../context.ts";

import { registerSearchMarkets }       from "./search-markets/index.ts";
import { registerAnalyzeMarket }       from "./analyze-market/index.ts";
import { registerAnalyzeMarketsBatch } from "./analyze-markets-batch/index.ts";
import { registerShowOrderbook }       from "./show-orderbook/index.ts";
import { registerShowChart }           from "./show-chart/index.ts";
import { registerShowMarketOverview }  from "./show-market-overview/index.ts";

export function registerInfoTools(
  server: McpServer,
  getCtx: () => HotstuffContext
): void {
  registerSearchMarkets(server, getCtx);
  registerAnalyzeMarket(server, getCtx);
  registerAnalyzeMarketsBatch(server, getCtx);
  registerShowOrderbook(server, getCtx);
  registerShowChart(server, getCtx);
  registerShowMarketOverview(server, getCtx);
}
