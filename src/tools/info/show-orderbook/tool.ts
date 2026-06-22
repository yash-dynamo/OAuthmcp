import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok, toolError }        from "../../../helpers/results.ts";
import { READ_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService         from "../../../services/info-service.ts";
import { showOrderbookSchema }  from "./schema.ts";

export function registerShowOrderbook(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "show_orderbook",

    "Fetch live order book depth for a symbol. Shows bids and asks up to the requested depth.",

    showOrderbookSchema,

    READ_ANNOTATION,

    async ({ symbol, depth }) => {
      try {
        const ctx = getCtx();
        const orderbook = await infoService.getOrderbook(ctx, symbol, depth);

        const data = typeof orderbook === "object" && orderbook !== null
          ? orderbook
          : { raw: orderbook };

        return ok({
          symbol,
          network: NETWORK,
          depth,
          ...data,
        });

      } catch (e) {
        return toolError(`show_orderbook failed for "${symbol}": ${String(e)}`);
      }
    }
  );
}
