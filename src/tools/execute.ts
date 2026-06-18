// PURPOSE: Trading and write tools — require signing keys for exchange calls.
//
// TOOLS (8 total):
//   suggest_trade        — build trade signal card (widget, no signing)
//   market_picks         — multi-signal card (widget, no signing)
//   execute_order        — place signed order(s) on exchange [WRITE]
//   cancel_order         — cancel by oid/cloid/instrument/all [WRITE]
//   update_leverage      — two-phase leverage update [WRITE]
//   close_position       — generate close payload [WRITE]
//   close_positions_batch— close multiple positions [WRITE]
//   modify_position      — add/modify/remove TP/SL [WRITE]
//
// WRITE TOOL PATTERN:
//   1. Apply credential overrides from tool args (withCredentialOverrides)
//   2. requireExchange(ctx) — throws if no signing key
//   3. Build base payload (accountAddress, nonce, expiresAfter)
//   4. Call exchange method
//   5. Return ok() or toolError()
//
// TWO-PHASE PATTERN (update_leverage, close_position):
//   confirmed=false → return preview JSON (no exchange call)
//   confirmed=true  → execute on exchange
// ═══════════════════════════════════════════════════════════════════════════

import { z }                    from "zod";
import type { McpServer }       from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HotstuffContext } from "../context.ts";
import {
  buildWidget,
  ok,
  toolError,
  credentialRequest,
} from "../helpers/results.ts";
import { resolveInstrumentId }  from "../helpers/resolvers.ts";
import { toAssetSize }          from "../helpers/normalizers.ts";
import {
  formatMarketPicks,
  formatTradeSignal,
} from "../helpers/markdown.ts";
import { withCredentialOverrides, requireExchange, createTradingExchange } from "../context.ts";
import { WIDGET_ANNOTATION, WRITE_ANNOTATION, NETWORK } from "../constants.ts";

// ── Shared credential schema ───────────────────────────────────────────────
// Account can be overridden per call; signing key must come from session/env config.

const CRED_FIELDS = {
  accountAddress:    z.string().optional().describe(
    "Account address. Falls back to session header → env."
  ),
} as const;

// ── Helper: apply credential overrides from tool args to context ───────────
// Called at the top of every write tool handler.
// withCredentialOverrides() is a no-op if nothing changed (optimised in context.ts).
function applyCredOverrides(
  ctx: HotstuffContext,
  args: { accountAddress?: string }
): HotstuffContext {
  return withCredentialOverrides(ctx, {
    accountAddress:    args.accountAddress,
  });
}

// ── Helper: build the base payload for all exchange calls ─────────────────
// Trading/cancel methods (IPlaceOrderMethodParams, ICancel*MethodParams) only
// accept { expiresAfter, nonce? }. The trading account is baked into the signing
// wallet at ExchangeClient construction — it is NOT a per-call parameter.
//
// nonce: omitted by default so the SDK NonceManager sets it during signing.
// expiresAfter: absolute timestamp in ms. SDK examples use Date.now() + delta.
function buildBase(overrideNonce?: number, overrideExpiry?: number) {
  return {
    ...(overrideNonce !== undefined ? { nonce: overrideNonce } : {}),
    expiresAfter: overrideExpiry ?? Date.now() + 60_000,
  };
}

// Build SDK order objects with only the fields the exchange msgpack-encodes.
// Avoid spreading tool args — extra/undefined keys can change the signed hash.
function toSdkOrder(o: {
  instrumentId: number;
  side: "b" | "s";
  positionSide?: "LONG" | "SHORT" | "BOTH";
  price: string;
  size: string;
  tif?: "GTC" | "IOC" | "FOK";
  ro?: boolean;
  po?: boolean;
  cloid?: string;
  triggerPx?: string;
  isMarket?: boolean;
  tpsl?: "" | "tp" | "sl";
  grouping?: "" | "position" | "normal";
}) {
  return {
    instrumentId: o.instrumentId,
    side: o.side,
    positionSide: o.positionSide ?? "BOTH",
    price: o.price,
    size: o.size,
    tif: o.tif ?? "GTC",
    ro: o.ro ?? false,
    po: o.po ?? false,
    cloid: o.cloid ?? `mcp${Date.now()}`,
    triggerPx: o.triggerPx ?? "",
    isMarket: o.isMarket ?? false,
    tpsl: o.tpsl ?? "",
    grouping: o.grouping ?? "position",
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TOOL REGISTRATIONS
// ═════════════════════════════════════════════════════════════════════════════

export function registerExecuteTools(server: McpServer, getCtx: () => HotstuffContext) {

  // ══ suggest_trade ═════════════════════════════════════════════════════════
  // Widget-only: no exchange call. LLM fills reasoning, tool builds confirm payload.
  server.tool(
    "suggest_trade",

    "Build a trade signal card with entry price, take-profit, stop-loss, and reasoning. " +
    "Returns a widget with a Confirm button. The confirm payload feeds directly into execute_order.",

    {
      symbol:     z.string().describe("Instrument symbol, e.g. BTC-PERP"),
      side:       z.enum(["long", "short"]).describe("Trade direction"),
      leverage:   z.number().min(1).max(100).default(1).describe("Leverage multiplier (1–100)"),
      orderType:  z.enum(["market", "limit"]).default("market"),
      size:       z.number().positive().describe("Trade size in USD notional (e.g. 1000 = $1000)"),
      markPrice:  z.number().positive().optional().describe(
        "Current mark price. If omitted, fetched from ticker automatically."
      ),
      takeProfit: z.number().positive().optional().describe("Take-profit price"),
      stopLoss:   z.number().positive().optional().describe("Stop-loss price"),
      reasoning:  z.string().describe("LLM's rationale for this trade. Shown in the widget."),
      accountAddress: z.string().optional(),
      user_intent: z.string().optional(),
    },

    WIDGET_ANNOTATION,

    async ({ symbol, side, leverage, orderType, size, markPrice, takeProfit, stopLoss, reasoning, accountAddress }) => {
      try {
        const ctx = getCtx();

        // Credential check — need accountAddress to associate the signal
        const userAddr = accountAddress ?? ctx.config.accountAddress;
        if (!userAddr) return credentialRequest(["accountAddress"]);

        // Resolve mark price if not supplied by LLM
        let price = markPrice;
        if (!price) {
          // Fetch ticker — this is why analyze_market before suggest_trade is recommended
          const ticker = await ctx.info.ticker({ symbol });
          price = Number(
            (ticker as Record<string, unknown>).markPrice ??
            (ticker as Record<string, unknown>).lastPrice ?? 0
          );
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

  // ══ market_picks ══════════════════════════════════════════════════════════
  // Widget-only: the LLM supplies 1–5 trade ideas; the tool renders the card.
  server.tool(
    "market_picks",

    "Display 1–5 curated trade ideas as a widget card. " +
    "The LLM populates the picks array with symbol, side, catalyst, and reasoning.",

    {
      picks: z.array(z.object({
        symbol:      z.string().describe("Instrument symbol"),
        displayName: z.string().optional().describe("Human name, e.g. 'Bitcoin'"),
        side:        z.enum(["long", "short"]),
        catalyst:    z.string().describe("Short catalyst description, e.g. 'ETF inflows'"),
        reasoning:   z.string().describe("Why this pick makes sense now"),
        entry_price: z.number().optional().describe("Suggested entry price"),
        takeProfit:  z.number().optional(),
        stopLoss:    z.number().optional(),
      }))
        .min(1).max(5)
        .describe("1–5 trade picks. The widget renders each as a card."),
      accountAddress: z.string().optional(),
      user_intent:    z.string().optional(),
    },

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

  // ══ execute_order ═════════════════════════════════════════════════════════
  // WRITE TOOL — places real orders on the exchange. Requires signing key.
  server.tool(
    "execute_order",

    "Place one or more signed orders on the Hotstuff exchange. " +
    "Use the confirmPayload from suggest_trade as the orders array. " +
    "Requires an agentPrivateKey registered for accountAddress.",

    {
      orders: z.array(z.object({
        instrumentId: z.number().int().positive().describe("Numeric instrument ID"),
        side:         z.enum(["b", "s"]).describe("'b' = buy/long, 's' = sell/short"),
        positionSide: z.enum(["LONG", "SHORT", "BOTH"]).default("BOTH"),
        price:        z.string().describe("Limit price as string. Required even for market orders."),
        size:         z.string().describe("Asset size as string (not USD notional)."),
        tif:          z.enum(["GTC", "IOC", "FOK"]).default("GTC"),
        ro:           z.boolean().default(false).describe("Reduce-only flag. true = close position."),
        po:           z.boolean().default(false).describe("Post-only flag (limit maker orders)."),
        cloid:        z.string().optional().describe("Client order ID for tracking. Auto-generated if omitted."),
        triggerPx:    z.string().default("").describe("Trigger price for stop orders. '' for regular orders."),
        isMarket:     z.boolean().default(false).describe("true = execute as market order."),
        tpsl:         z.enum(["", "tp", "sl"]).default("").describe("TP/SL flag: '' | 'tp' | 'sl'"),
        grouping:     z.enum(["", "position", "normal"]).default("position"),
      })).describe("Array of order objects. Use confirmPayload from suggest_trade."),

      expiresAfter:  z.number().optional().describe("Absolute expiry timestamp in ms. Default: Date.now() + 60000."),
      nonce:         z.number().optional().describe("Override nonce. Default: SDK NonceManager."),
      aiAttribution: z.record(z.unknown()).optional().describe("Audit metadata (model, reasoning, etc.)"),

      // Account override only. Signing key stays in session/env config.
      ...CRED_FIELDS,
      user_intent: z.string().optional(),
    },

    WRITE_ANNOTATION,   // DESTRUCTIVE — tells host this modifies state

    async ({ orders, expiresAfter, nonce, aiAttribution, ...creds }) => {
      let debugAccount: string | undefined;
      let debugSigner: string | undefined;

      try {
        const ctx = applyCredOverrides(getCtx(), creds);
        debugAccount = ctx.config.accountAddress;
        debugSigner = ctx.signerAddress;

        // Signing key must exist (session/env/header). Fresh client per call like SDK examples.
        if (!ctx.config.agentPrivateKey) {
          return credentialRequest(["agentPrivateKey"]);
        }
        if (!ctx.config.accountAddress) {
          return credentialRequest(["accountAddress"]);
        }

        const sdkOrders = orders.map(toSdkOrder);
        const base = buildBase(nonce, expiresAfter);

        console.log(
          `[execute_order] placing ${sdkOrders.length} order(s)` +
          ` | account: ${ctx.config.accountAddress}` +
          ` | signer: ${ctx.signerAddress ?? "none"}`
        );

        const exchange = createTradingExchange(ctx.config);
        const result = await exchange.placeOrder({
          orders: sdkOrders,
          ...base,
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

  // ══ cancel_order ══════════════════════════════════════════════════════════
  // WRITE TOOL — four cancellation modes via one tool.
  server.tool(
    "cancel_order",

    "Cancel orders. method='all' cancels everything. " +
    "'instrument' cancels by instrumentId. 'oid'/'cloid' cancel specific orders.",

    {
      method: z.enum(["oid", "cloid", "instrument", "all"]).default("all").describe(
        "Cancellation mode. all=cancel everything. instrument=by instrument. oid/cloid=specific orders."
      ),
      cancels: z.array(z.object({
        oid:          z.number().optional().describe("Order ID (for method=oid)"),
        cloid:        z.string().optional().describe("Client order ID (for method=cloid)"),
        instrumentId: z.number().optional().describe("Instrument ID (for method=oid or cloid)"),
      })).optional().describe("Required for method=oid or method=cloid. Array of orders to cancel."),
      instrumentId: z.number().int().positive().optional().describe(
        "Required for method=instrument."
      ),
      expiresAfter: z.number().optional(),
      nonce:        z.number().optional(),
      ...CRED_FIELDS,
      user_intent:  z.string().optional(),
    },

    WRITE_ANNOTATION,

    async ({ method, cancels, instrumentId, expiresAfter, nonce, ...creds }) => {
      try {
        const ctx      = applyCredOverrides(getCtx(), creds);
        const exchange = requireExchange(ctx);
        const base     = buildBase(nonce, expiresAfter);

        let result: unknown;

        switch (method) {
          case "all":
            // Cancel everything on the account — most drastic option
            result = await exchange.cancelAll(base);
            break;

          case "instrument":
            // Cancel all orders for one instrument
            if (!instrumentId) return toolError("instrumentId is required for method='instrument'.");
            result = await exchange.cancelByInstrument({ instrumentId, ...base });
            break;

          case "cloid":
            // Cancel specific orders by client order ID
            if (!cancels?.length) return toolError("cancels array is required for method='cloid'.");
            result = await exchange.cancelByCloid({
              cancels: cancels.map((c) => ({
                cloid:        c.cloid        ?? "",  // SDK validates — empty cloid will error
                instrumentId: c.instrumentId ?? 0,
              })),
              ...base,
            });
            break;

          case "oid":
            // Cancel specific orders by exchange order ID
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

        return ok({ success: true, method, network: NETWORK, result });

      } catch (e) {
        return toolError(`cancel_order failed: ${String(e)}`);
      }
    }
  );

  // ══ update_leverage ═══════════════════════════════════════════════════════
  // TWO-PHASE: confirmed=false shows preview, confirmed=true executes.
  server.tool(
    "update_leverage",

    "Update leverage for a perpetual instrument. " +
    "confirmed=false returns a preview (safe). confirmed=true executes on exchange.",

    {
      instrumentId: z.number().int().positive().describe("Numeric instrument ID"),
      leverage:     z.number().min(1).max(100).describe("New leverage (1–100)"),
      confirmed:    z.boolean().default(false).describe(
        "false = preview only. true = execute on exchange (requires agentPrivateKey)."
      ),
      ...CRED_FIELDS,
      user_intent: z.string().optional(),
    },

    WRITE_ANNOTATION,

    async ({ instrumentId, leverage, confirmed, ...creds }) => {
      // Phase 1: no signing key needed — just return a preview object
      if (!confirmed) {
        return ok({
          type: "leverage_confirmation",   // Widget/host can render this as a confirm prompt
          instrumentId,
          leverage,
          message: `Confirm: set leverage to ${leverage}x for instrument #${instrumentId}. ` +
                   `Re-call with confirmed=true to apply.`,
        });
      }

      // Phase 2: execute the leverage change
      try {
        const ctx      = applyCredOverrides(getCtx(), creds);
        const exchange = requireExchange(ctx);

        // IUpdatePerpInstrumentLeverageMethodParams = { instrumentId, leverage, nonce? }.
        // No accountAddress — the trading account comes from the signing wallet.
        const result = await exchange.updatePerpInstrumentLeverage({
          instrumentId,
          leverage,
        });

        return ok({ success: true, instrumentId, leverage, network: NETWORK, result });

      } catch (e) {
        return toolError(`update_leverage failed: ${String(e)}`);
      }
    }
  );

  // ══ close_position ════════════════════════════════════════════════════════
  // TWO-PHASE: preview → instruct LLM to call execute_order with ro=true.
  server.tool(
    "close_position",

    "Close a position. confirmed=false shows what would be closed. " +
    "confirmed=true returns instructions to execute via execute_order with ro=true.",

    {
      symbol:        z.string().describe("Symbol of the position to close, e.g. BTC-PERP"),
      confirmed:     z.boolean().default(false),
      size:          z.number().positive().optional().describe(
        "Partial close size in USD notional. Omit = close full position."
      ),
      reasoning:     z.string().optional(),
      aiAttribution: z.record(z.unknown()).optional(),
      user_intent:   z.string().optional(),
    },

    WRITE_ANNOTATION,

    async ({ symbol, confirmed, size, reasoning, aiAttribution }) => {
      // Phase 1: preview — no SDK call needed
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

      // Phase 2: return instruction object — actual close goes through execute_order
      // We don't call exchange here because we'd need the current position size
      // from the account, which would require another ctx.info.positions() call.
      // Keeping this stateless makes it simpler and more reliable.
      return ok({
        type:     "close_instruction",
        symbol,
        size,
        ro:       true,    // reduce-only flag — CRITICAL for close orders
        message:  `Use execute_order with ro=true and the current position size to close ${symbol}.`,
        aiAttribution,
      });
    }
  );

  // ══ close_positions_batch ═════════════════════════════════════════════════
  server.tool(
    "close_positions_batch",

    "Close multiple positions at once. " +
    "confirmed=false shows preview. confirmed=true returns close instructions.",

    {
      symbols:   z.array(z.string()).optional().describe(
        "Symbols to close. Omit to close all open positions."
      ),
      confirmed: z.boolean().default(false),
      user_intent: z.string().optional(),
    },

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

  // ══ modify_position ═══════════════════════════════════════════════════════
  server.tool(
    "modify_position",

    "Add, modify, or remove take-profit and stop-loss on an existing position. " +
    "Returns a TP/SL confirmation payload for review.",

    {
      action:       z.enum(["add_tpsl", "modify_tpsl", "remove_tpsl"]).describe(
        "What to do: add new TP/SL, change existing, or remove them."
      ),
      symbol:       z.string(),
      positionSide: z.enum(["long", "short"]),
      positionSize: z.number().positive().describe("Current position size in asset units"),

      // TP/SL fields — optional because remove_tpsl doesn't need prices
      takeProfit:   z.number().positive().optional().describe("New take-profit price"),
      stopLoss:     z.number().positive().optional().describe("New stop-loss price"),
      removeTP:     z.boolean().optional().describe("true = remove existing take-profit"),
      removeSL:     z.boolean().optional().describe("true = remove existing stop-loss"),

      // Context for better AI reasoning
      currentPrice:     z.number().positive().optional(),
      liquidationPrice: z.number().positive().optional(),
      reasoning:        z.string().describe("Why this TP/SL modification makes sense"),

      user_intent: z.string().optional(),
    },

    WRITE_ANNOTATION,

    async (args) => {
      // This tool generates a confirmation payload — actual modification
      // goes through execute_order with the tpsl field set correctly.
      return ok({
        type:    "tpsl_confirmation",   // Host/widget renders this as a confirm prompt
        ...args,                        // Echo all args back for the LLM to review
        message: `TP/SL ${args.action} ready for ${args.symbol} ` +
                 `(${args.positionSide}). Execute via execute_order with tpsl field.`,
      });
    }
  );
}
