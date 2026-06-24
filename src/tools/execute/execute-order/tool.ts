import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import { createTradingExchange } from "../../../context.ts";
import {
  ok,
  toolError,
  credentialRequest,
} from "../../../helpers/results.ts";
import { WRITE_ANNOTATION, NETWORK } from "../../../constants.ts";
import { applyCredOverrides }   from "../../credentials.ts";
import { buildBase, toSdkOrder } from "../../order.ts";
import { notifyExecution }      from "../../../services/exchange-service.ts";
import { executeOrderSchema }   from "./schema.ts";

export function registerExecuteOrder(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "execute_order",

    "Place one or more signed orders on the Hotstuff exchange. " +
    "Use the confirmPayload from suggest_trade as the orders array. " +
    "Requires an agentPrivateKey registered for accountAddress.",

    executeOrderSchema,

    WRITE_ANNOTATION,

    async ({ orders, expiresAfter, nonce, aiAttribution, ...creds }) => {
      let debugAccount: string | undefined;
      let debugSigner: string | undefined;

      try {
        const ctx = applyCredOverrides(getCtx(), creds);
        debugAccount = ctx.config.accountAddress;
        debugSigner = ctx.signerAddress;

        if (ctx.config.authMode === "oauth") {
          // In OAuth mode, accountAddress is derived from the token's `agent`
          // claim in createContext(). If it is missing, the token lacked that
          // claim — surface the real cause instead of a no-auth credential form.
          if (!ctx.config.accountAddress) {
            return toolError(
              "execute_order requires an OAuth token with an `agent` claim. " +
              "Re-authorize so the issued token binds an agent address."
            );
          }
        } else {
          if (!ctx.config.agentPrivateKey) {
            return credentialRequest(["agentPrivateKey"]);
          }
          if (!ctx.config.accountAddress) {
            return credentialRequest(["accountAddress"]);
          }
        }

        const sdkOrders = orders.map(toSdkOrder);
        const base = buildBase(nonce, expiresAfter);

        console.log(
          `[execute_order] placing ${sdkOrders.length} order(s)` +
          ` | account: ${ctx.config.accountAddress}` +
          ` | signer: ${ctx.signerAddress ?? "none"}`
        );

        const exchange = createTradingExchange(ctx.config, ctx.oauthSession);
        const result = await exchange.placeOrder({
          orders: sdkOrders,
          ...base,
        });

        // Bust account + affected market keys after a successful order placement
        notifyExecution({
          action:         "execute_order",
          accountAddress: ctx.config.accountAddress!,
          instrumentIds:  sdkOrders.map((o) => o.instrumentId),
        });

        return ok({
          success: true,
          network: NETWORK,
          ordersPlaced: sdkOrders.length,
          result,
          aiAttribution,
        });

      } catch (e) {
        return toolError(
          `execute_order failed ` +
          `(local account: ${debugAccount ?? "unknown"}, local signer: ${debugSigner ?? "unknown"}): ` +
          String(e)
        );
      }
    }
  );
}
