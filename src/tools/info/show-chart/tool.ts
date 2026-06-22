import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok, toolError }        from "../../../helpers/results.ts";
import { resolveInstrumentId }  from "../../../helpers/resolvers.ts";
import { READ_ANNOTATION, INTERVAL_MAP, NETWORK } from "../../../constants.ts";
import * as infoService         from "../../../services/info-service.ts";
import { showChartSchema }      from "./schema.ts";

export function registerShowChart(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "show_chart",

    "Fetch OHLCV candles for a symbol. " +
    "interval: 1m | 5m | 15m | 1h | 4h | 1d | 1w. " +
    "chart_type: mark (mark price, default) | ltp (last traded price) | index.",

    showChartSchema,

    READ_ANNOTATION,

    async ({ symbol, interval, limit, chart_type }) => {
      try {
        const ctx = getCtx();

        const { resolution, seconds } = INTERVAL_MAP[interval];

        const to   = Math.floor(Date.now() / 1000);
        const from = to - limit * seconds;

        const instrumentId = await resolveInstrumentId(ctx, symbol);

        const candles = await infoService.getChart(
          ctx,
          instrumentId,
          interval,
          resolution,
          chart_type,
          from,
          to,
        );

        return ok({
          symbol,
          interval,
          chart_type,
          limit,
          network: NETWORK,
          candles,
        });

      } catch (e) {
        return toolError(`show_chart failed for "${symbol}": ${String(e)}`);
      }
    }
  );
}
