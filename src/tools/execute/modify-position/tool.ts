import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { ok }                   from "../../../helpers/results.ts";
import { WRITE_ANNOTATION }     from "../../../constants.ts";
import { modifyPositionSchema } from "./schema.ts";

export function registerModifyPosition(server: McpServer, _getCtx: () => HotstuffContext) {
  server.tool(
    "modify_position",

    "Add, modify, or remove take-profit and stop-loss on an existing position. " +
    "Returns a TP/SL confirmation payload for review.",

    modifyPositionSchema,

    WRITE_ANNOTATION,

    async (args) => {
      return ok({
        type:    "tpsl_confirmation",
        ...args,
        message: `TP/SL ${args.action} ready for ${args.symbol} ` +
                 `(${args.positionSide}). Execute via execute_order with tpsl field.`,
      });
    }
  );
}
