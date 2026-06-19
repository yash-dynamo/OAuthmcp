import { z } from "zod";

export const suggestTradeSchema = {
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
};
