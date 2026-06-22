import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok, toolError }        from "../../../helpers/results.ts";
import { normalizeTicker }      from "../../../helpers/normalizers.ts";
import { READ_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService         from "../../../services/info-service.ts";
import { analyzeMarketsBatchSchema } from "./schema.ts";

export function registerAnalyzeMarketsBatch(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "analyze_markets_batch",

    "Compare 2–10 symbols in parallel. Returns normalised ticker + sentiment for each. " +
    "Use thesis to label the comparison context (e.g. 'altcoin rotation watch').",

    analyzeMarketsBatchSchema,

    READ_ANNOTATION,

    async ({ symbols, thesis }) => {
      try {
        const ctx = getCtx();

        const markets = await Promise.all(
          symbols.map(async (symbol) => {
            const [ticker, bbo] = await Promise.all([
              infoService.getTicker(ctx, symbol),
              infoService.getBbo(ctx, symbol),
            ]);
            return normalizeTicker(symbol, ticker, bbo);
          })
        );

        return ok({
          thesis,
          network: NETWORK,
          count:   markets.length,
          markets,
        });

      } catch (e) {
        return toolError(`analyze_markets_batch failed: ${String(e)}`);
      }
    }
  );
}
