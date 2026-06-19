// Registers all 3 account tools.

import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../context.ts";

import { registerGetPortfolio }       from "./get-portfolio/index.ts";
import { registerViewOpenOrders }     from "./view-open-orders/index.ts";
import { registerShowPortfolioChart } from "./show-portfolio-chart/index.ts";

export function registerAccountTools(
  server: McpServer,
  getCtx: () => HotstuffContext
): void {
  registerGetPortfolio(server, getCtx);
  registerViewOpenOrders(server, getCtx);
  registerShowPortfolioChart(server, getCtx);
}
