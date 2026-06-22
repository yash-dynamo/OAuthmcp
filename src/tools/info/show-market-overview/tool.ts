import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok, toolError }        from "../../../helpers/results.ts";
import { normalizeTicker }      from "../../../helpers/normalizers.ts";
import { READ_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService         from "../../../services/info-service.ts";
import { showMarketOverviewSchema } from "./schema.ts";

export function registerShowMarketOverview(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "show_market_overview",

    "Quick ticker snapshot for a specific set of symbols (price, 24h change, " +
    "funding, OI). Pass the exact instruments you want — this tool does NOT scan " +
    "the whole market. If the user hasn't named any symbols, ask them which ones " +
    "first instead of guessing.",

    showMarketOverviewSchema,

    READ_ANNOTATION,

    async ({ symbols }) => {
      try {
        if (!symbols || symbols.length === 0) {
          return ok({
            network: NETWORK,
            needsInput: true,
            message:
              "Which instruments would you like an overview of? " +
              "Provide 1–10 symbols, e.g. ['BTC-PERP','ETH-PERP','SOL-PERP']. " +
              "Use search_markets to discover valid symbols.",
          });
        }

        const ctx = getCtx();

        const markets = await Promise.all(
          symbols.map(async (symbol) => {
            const ticker = await infoService.getTicker(ctx, symbol);
            return normalizeTicker(symbol, ticker);
          })
        );

        return ok({
          network: NETWORK,
          fetchedAt: new Date().toISOString(),
          markets,
        });

      } catch (e) {
        return toolError(`show_market_overview failed: ${String(e)}`);
      }
    }
  );
}
