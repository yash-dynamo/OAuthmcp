import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok, toolError }        from "../../../helpers/results.ts";
import { normalizeTicker }      from "../../../helpers/normalizers.ts";
import { READ_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService         from "../../../services/info-service.ts";
import { analyzeMarketSchema }  from "./schema.ts";

export function registerAnalyzeMarket(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "analyze_market",

    "Get real-time ticker data for a single symbol: price, BBO, 24h change, " +
    "funding rate, open interest. Example: symbol='USA500-PERP'",

    analyzeMarketSchema,

    READ_ANNOTATION,

    async ({ symbol }) => {
      try {
        const ctx = getCtx();

        const [ticker, bbo] = await Promise.all([
          infoService.getTicker(ctx, symbol),
          infoService.getBbo(ctx, symbol),
        ]);

        return ok({
          network: NETWORK,
          ...normalizeTicker(symbol, ticker, bbo),
        });

      } catch (e) {
        return toolError(`analyze_market failed for "${symbol}": ${String(e)}`);
      }
    }
  );
}
