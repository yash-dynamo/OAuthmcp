import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import {
  ok,
  toolError,
  credentialRequest,
} from "../../../helpers/results.ts";
import { resolveUser }          from "../../../helpers/resolvers.ts";
import { READ_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService         from "../../../services/info-service.ts";
import { viewOpenOrdersSchema } from "./schema.ts";

export function registerViewOpenOrders(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "view_open_orders",

    "List open orders for an account. Supports pagination. Requires accountAddress.",

    viewOpenOrdersSchema,

    READ_ANNOTATION,

    async ({ accountAddress, user, page, limit }) => {
      try {
        const ctx = getCtx();

        let userAddr: string;
        try {
          userAddr = resolveUser(ctx, user ?? accountAddress);
        } catch {
          return credentialRequest(["accountAddress"]);
        }

        const orders = await infoService.getOpenOrders(ctx, userAddr, page, limit);

        return ok({
          network: NETWORK,
          page,
          limit,
          orders,
        });

      } catch (e) {
        return toolError(`view_open_orders failed: ${String(e)}`);
      }
    }
  );
}
