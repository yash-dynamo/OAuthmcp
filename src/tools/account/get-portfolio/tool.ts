import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import {
  buildWidget,
  toolError,
  credentialRequest,
} from "../../../helpers/results.ts";
import { formatPortfolioSummary } from "../../../helpers/markdown.ts";
import { resolveUser }            from "../../../helpers/resolvers.ts";
import { WIDGET_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService           from "../../../services/info-service.ts";
import { getPortfolioSchema }     from "./schema.ts";

export function registerGetPortfolio(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "get_portfolio",

    "Fetch account equity, collateral, and margin breakdown (accountSummary). " +
    "Does NOT list every open position — that table can be huge and isn't needed " +
    "to read account health; use view_open_orders or show_portfolio_chart for " +
    "position detail. Returns a widget card in ChatGPT Apps. Requires accountAddress.",

    getPortfolioSchema,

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

        const summary = await infoService.getAccountSummary(ctx, userAddr);

        const data = {
          network: NETWORK,
          address: userAddr,
          summary: summary as unknown as Record<string, unknown>,
        };

        return buildWidget("portfolio", data, formatPortfolioSummary({
          network: NETWORK,
          address: userAddr,
          summary: summary as unknown as Record<string, unknown>,
        }));

      } catch (e) {
        return toolError(`get_portfolio failed: ${String(e)}`);
      }
    }
  );
}
