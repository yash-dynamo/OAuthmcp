import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok }                   from "../../../helpers/results.ts";
import { WRITE_ANNOTATION }     from "../../../constants.ts";
import { closePositionsBatchSchema } from "./schema.ts";

export function registerClosePositionsBatch(server: McpServer, _getCtx: () => HotstuffContext) {
  server.tool(
    "close_positions_batch",

    "Close multiple positions at once. " +
    "confirmed=false shows preview. confirmed=true returns close instructions.",

    closePositionsBatchSchema,

    WRITE_ANNOTATION,

    async ({ symbols, confirmed }) => {
      const label = symbols?.join(", ") ?? "all open positions";
      return ok({
        type:      "close_positions_batch",
        confirmed,
        symbols:   symbols ?? ["all"],
        message:   confirmed
          ? `Use execute_order with ro=true for each position to close ${label}.`
          : `Preview: will close ${label}. Re-call with confirmed=true to proceed.`,
      });
    }
  );
}
