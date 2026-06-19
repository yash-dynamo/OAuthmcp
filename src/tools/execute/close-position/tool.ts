import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok }                   from "../../../helpers/results.ts";
import { WRITE_ANNOTATION }     from "../../../constants.ts";
import { closePositionSchema }  from "./schema.ts";

export function registerClosePosition(server: McpServer, _getCtx: () => HotstuffContext) {
  server.tool(
    "close_position",

    "Close a position. confirmed=false shows what would be closed. " +
    "confirmed=true returns instructions to execute via execute_order with ro=true.",

    closePositionSchema,

    WRITE_ANNOTATION,

    async ({ symbol, confirmed, size, reasoning, aiAttribution }) => {
      if (!confirmed) {
        return ok({
          type: "close_confirmation",
          symbol,
          size:    size ?? "full position",
          reasoning,
          message: `Will close ${size ? `$${size} notional of ` : "full "}` +
                   `${symbol} position. Re-call with confirmed=true, ` +
                   `or use execute_order with ro=true for the position size.`,
        });
      }

      return ok({
        type:     "close_instruction",
        symbol,
        size,
        ro:       true,
        message:  `Use execute_order with ro=true and the current position size to close ${symbol}.`,
        aiAttribution,
      });
    }
  );
}
