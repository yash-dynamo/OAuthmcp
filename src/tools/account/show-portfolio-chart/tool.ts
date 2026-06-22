import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import {
  buildWidget,
  toolError,
  credentialRequest,
} from "../../../helpers/results.ts";
import { formatAllocation }     from "../../../helpers/markdown.ts";
import { resolveUser }          from "../../../helpers/resolvers.ts";
import { WIDGET_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService         from "../../../services/info-service.ts";
import { showPortfolioChartSchema } from "./schema.ts";

export function registerShowPortfolioChart(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "show_portfolio_chart",

    "Allocation breakdown of the latest open positions by notional USD value " +
    "(like a pie chart). Shows at most the 5 most recently updated positions. " +
    "Returns a widget in ChatGPT Apps. Requires accountAddress.",

    showPortfolioChartSchema,

    WIDGET_ANNOTATION,

    async ({ accountAddress, user }) => {
      try {
        const ctx = getCtx();

        let userAddr: string;
        try {
          userAddr = resolveUser(ctx, user ?? accountAddress);
        } catch {
          return credentialRequest(["accountAddress"]);
        }

        const positions = await infoService.getPositions(ctx, userAddr) as unknown as Record<string, unknown>[];

        const latest = [...positions]
          .sort((a, b) => Number(b.updated_at ?? 0) - Number(a.updated_at ?? 0))
          .slice(0, 5);

        const allocations = latest.map((p) => ({
          symbol:   String(p.instrument ?? p.instrument_id ?? "UNKNOWN"),
          notional: Number(p.position_value ?? 0),
          side:     String(p.position_side ?? "LONG").toUpperCase() === "SHORT"
            ? "short"
            : "long",
        }));

        allocations.sort((a, b) => b.notional - a.notional);

        const data = {
          network: NETWORK,
          type: "allocation_chart",
          allocations,
        };

        return buildWidget("portfolio", data, formatAllocation({
          network: NETWORK,
          type: "allocation_chart",
          allocations,
        }));

      } catch (e) {
        return toolError(`show_portfolio_chart failed: ${String(e)}`);
      }
    }
  );
}
