import { z } from "zod";

export const modifyPositionSchema = {
  action:       z.enum(["add_tpsl", "modify_tpsl", "remove_tpsl"]).describe(
    "What to do: add new TP/SL, change existing, or remove them."
  ),
  symbol:       z.string(),
  positionSide: z.enum(["long", "short"]),
  positionSize: z.number().positive().describe("Current position size in asset units"),

  takeProfit:   z.number().positive().optional().describe("New take-profit price"),
  stopLoss:     z.number().positive().optional().describe("New stop-loss price"),
  removeTP:     z.boolean().optional().describe("true = remove existing take-profit"),
  removeSL:     z.boolean().optional().describe("true = remove existing stop-loss"),

  currentPrice:     z.number().positive().optional(),
  liquidationPrice: z.number().positive().optional(),
  reasoning:        z.string().describe("Why this TP/SL modification makes sense"),

  user_intent: z.string().optional(),
};
