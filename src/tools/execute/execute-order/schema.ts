import { z } from "zod";
import { CRED_FIELDS } from "../../credentials.ts";

export const executeOrderSchema = {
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

  ...CRED_FIELDS,
  user_intent: z.string().optional(),
};
