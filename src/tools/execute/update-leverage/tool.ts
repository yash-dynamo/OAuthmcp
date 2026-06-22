import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { requireExchange }      from "../../../context.ts";
import {
  ok,
  toolError,
} from "../../../helpers/results.ts";
import { WRITE_ANNOTATION, NETWORK } from "../../../constants.ts";
import { applyCredOverrides }   from "../../credentials.ts";
import { notifyExecution }      from "../../../services/exchange-service.ts";
import { updateLeverageSchema } from "./schema.ts";

export function registerUpdateLeverage(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "update_leverage",

    "Update leverage for a perpetual instrument. " +
    "confirmed=false returns a preview (safe). confirmed=true executes on exchange.",

    updateLeverageSchema,

    WRITE_ANNOTATION,

    async ({ instrumentId, leverage, confirmed, ...creds }) => {
      if (!confirmed) {
        return ok({
          type: "leverage_confirmation",
          instrumentId,
          leverage,
          message: `Confirm: set leverage to ${leverage}x for instrument #${instrumentId}. ` +
                   `Re-call with confirmed=true to apply.`,
        });
      }

      try {
        const ctx      = applyCredOverrides(getCtx(), creds);
        const exchange = requireExchange(ctx);

        const result = await exchange.updatePerpInstrumentLeverage({
          instrumentId,
          leverage,
        });

        // Bust account summary + positions (leverage change affects margin)
        notifyExecution({
          action:         "update_leverage",
          accountAddress: ctx.config.accountAddress!,
          instrumentIds:  [instrumentId],
        });

        return ok({ success: true, instrumentId, leverage, network: NETWORK, result });

      } catch (e) {
        return toolError(`update_leverage failed: ${String(e)}`);
      }
    }
  );
}
