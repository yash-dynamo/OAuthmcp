import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import {
  buildWidget,
  toolError,
  credentialRequest,
} from "../../../helpers/results.ts";
import { formatMarketPicks }    from "../../../helpers/markdown.ts";
import { WIDGET_ANNOTATION, NETWORK } from "../../../constants.ts";
import { marketPicksSchema }    from "./schema.ts";

export function registerMarketPicks(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "market_picks",

    "Display 1–5 curated trade ideas as a widget card. " +
    "The LLM populates the picks array with symbol, side, catalyst, and reasoning.",

    marketPicksSchema,

    WIDGET_ANNOTATION,

    async ({ picks, accountAddress }) => {
      try {
        const ctx = getCtx();
        const userAddr = accountAddress ?? ctx.config.accountAddress;
        if (!userAddr) return credentialRequest(["accountAddress"]);

        const data = {
          network: NETWORK,
          accountAddress: userAddr,
          type: "market_picks",
          picks,
        };

        return buildWidget("trade-signal", data, formatMarketPicks({
          network: NETWORK,
          type: "market_picks",
          picks,
        }));

      } catch (e) {
        return toolError(`market_picks failed: ${String(e)}`);
      }
    }
  );
}
