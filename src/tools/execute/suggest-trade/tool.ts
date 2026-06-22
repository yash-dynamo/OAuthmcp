import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../../../context.ts";
import {
  buildWidget,
  toolError,
  credentialRequest,
} from "../../../helpers/results.ts";
import { resolveInstrumentId } from "../../../helpers/resolvers.ts";
import { toAssetSize }         from "../../../helpers/normalizers.ts";
import { formatTradeSignal }   from "../../../helpers/markdown.ts";
import { WIDGET_ANNOTATION, NETWORK } from "../../../constants.ts";
import * as infoService        from "../../../services/info-service.ts";
import { suggestTradeSchema }  from "./schema.ts";

export function registerSuggestTrade(server: McpServer, getCtx: () => HotstuffContext) {
  server.tool(
    "suggest_trade",

    "Build a trade signal card with entry price, take-profit, stop-loss, and reasoning. " +
    "Returns a widget with a Confirm button. The confirm payload feeds directly into execute_order.",

    suggestTradeSchema,

    WIDGET_ANNOTATION,

    async ({ symbol, side, leverage, orderType, size, markPrice, takeProfit, stopLoss, reasoning, accountAddress }) => {
      try {
        const ctx = getCtx();

        const userAddr = accountAddress ?? ctx.config.accountAddress;
        if (!userAddr) return credentialRequest(["accountAddress"]);

        let price = markPrice;
        if (!price) {
          const ticker = await infoService.getTicker(ctx, symbol) as unknown as Record<string, unknown>;
          price = Number(ticker.markPrice ?? ticker.lastPrice ?? 0);
        }
        if (!price || price <= 0) {
          return toolError(`Cannot resolve mark price for ${symbol}. Pass markPrice explicitly.`);
        }

        const instrumentId = await resolveInstrumentId(ctx, symbol);
        const assetSize = toAssetSize(size, price, leverage);

        const data = {
          network: NETWORK,
          accountAddress: userAddr,
          symbol,
          side,
          leverage,
          orderType,
          sizeUsd: size,
          sizeAsset: assetSize,
          markPrice: price,
          takeProfit,
          stopLoss,
          reasoning,
          confirmPayload: [{
            instrumentId,
            side: side === "long" ? "b" : "s",
            positionSide: "BOTH",
            price: price.toString(),
            size: assetSize.toFixed(6),
            tif: "GTC",
            ro: false,
            po: false,
            triggerPx: "",
            isMarket: orderType === "market",
            tpsl: "" as const,
            grouping: "position" as const,
            ...(takeProfit ? { takeProfit: takeProfit.toString() } : {}),
            ...(stopLoss ? { stopLoss: stopLoss.toString() } : {}),
          }],
          aiAttribution: { reasoning },
        };

        return buildWidget("trade-signal", data, formatTradeSignal({
          network: NETWORK,
          accountAddress: userAddr,
          symbol,
          side,
          leverage,
          orderType,
          sizeUsd: size,
          sizeAsset: assetSize,
          markPrice: price,
          takeProfit,
          stopLoss,
          reasoning,
        }));

      } catch (e) {
        return toolError(`suggest_trade failed: ${String(e)}`);
      }
    }
  );
}
