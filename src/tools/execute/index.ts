// Registers all 8 trading/execute tools.

import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../context.ts";

import { registerSuggestTrade }        from "./suggest-trade/index.ts";
import { registerMarketPicks }         from "./market-picks/index.ts";
import { registerExecuteOrder }        from "./execute-order/index.ts";
import { registerCancelOrder }         from "./cancel-order/index.ts";
import { registerUpdateLeverage }      from "./update-leverage/index.ts";
import { registerClosePosition }       from "./close-position/index.ts";
import { registerClosePositionsBatch } from "./close-positions-batch/index.ts";
import { registerModifyPosition }      from "./modify-position/index.ts";

export function registerExecuteTools(
  server: McpServer,
  getCtx: () => HotstuffContext
): void {
  registerSuggestTrade(server, getCtx);
  registerMarketPicks(server, getCtx);
  registerExecuteOrder(server, getCtx);
  registerCancelOrder(server, getCtx);
  registerUpdateLeverage(server, getCtx);
  registerClosePosition(server, getCtx);
  registerClosePositionsBatch(server, getCtx);
  registerModifyPosition(server, getCtx);
}
