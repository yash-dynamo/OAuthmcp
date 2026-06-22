import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { requireExchange }      from "../../../context.ts";
import {
  ok,
  toolError,
} from "../../../helpers/results.ts";
import { WRITE_ANNOTATION, NETWORK } from "../../../constants.ts";
import { applyCredOverrides }   from "../../credentials.ts";
import { buildBase }            from "../../order.ts";
import { notifyExecution }      from "../../../services/exchange-service.ts";
import { cancelOrderSchema }    from "./schema.ts";

export function registerCancelOrder(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "cancel_order",

    "Cancel orders. method='all' cancels everything. " +
    "'instrument' cancels by instrumentId. 'oid'/'cloid' cancel specific orders.",

    cancelOrderSchema,

    WRITE_ANNOTATION,

    async ({ method, cancels, instrumentId, expiresAfter, nonce, ...creds }) => {
      try {
        const ctx      = applyCredOverrides(getCtx(), creds);
        const exchange = requireExchange(ctx);
        const base     = buildBase(nonce, expiresAfter);

        let result: unknown;

        switch (method) {
          case "all":
            result = await exchange.cancelAll(base);
            break;

          case "instrument":
            if (!instrumentId) return toolError("instrumentId is required for method='instrument'.");
            result = await exchange.cancelByInstrument({ instrumentId, ...base });
            break;

          case "cloid":
            if (!cancels?.length) return toolError("cancels array is required for method='cloid'.");
            result = await exchange.cancelByCloid({
              cancels: cancels.map((c) => ({
                cloid:        c.cloid        ?? "",
                instrumentId: c.instrumentId ?? 0,
              })),
              ...base,
            });
            break;

          case "oid":
            if (!cancels?.length) return toolError("cancels array is required for method='oid'.");
            result = await exchange.cancelByOid({
              cancels: cancels.map((c) => ({
                oid:          c.oid          ?? 0,
                instrumentId: c.instrumentId ?? 0,
              })),
              ...base,
            });
            break;
        }

        // Resolve affected instrumentIds for market-key invalidation
        const affectedIds: number[] = [];
        if (method === "instrument" && instrumentId) {
          affectedIds.push(instrumentId);
        } else if ((method === "oid" || method === "cloid") && cancels?.length) {
          for (const c of cancels) {
            if (c.instrumentId) affectedIds.push(c.instrumentId);
          }
        }
        // method === "all" → no specific instruments; onExecution will still bust account keys

        notifyExecution({
          action:         "cancel_order",
          accountAddress: ctx.config.accountAddress!,
          instrumentIds:  affectedIds,
        });

        return ok({ success: true, method, network: NETWORK, result });

      } catch (e) {
        return toolError(`cancel_order failed: ${String(e)}`);
      }
    }
  );
}
