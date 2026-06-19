import { z } from "zod";

export const analyzeMarketsBatchSchema = {
  symbols: z
    .array(z.string())
    .min(2)
    .max(10)
    .describe("Symbols to compare, e.g. ['BTC-PERP','ETH-PERP','SOL-PERP']"),
  thesis: z.string().optional().describe(
    "Optional context label, e.g. 'layer 1 rotation'. Included verbatim in output."
  ),
  user_intent: z.string().optional(),
};
