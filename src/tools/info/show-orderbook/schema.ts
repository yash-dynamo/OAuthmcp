import { z } from "zod";

export const showOrderbookSchema = {
  symbol: z.string().describe("Instrument symbol, e.g. BTC-PERP"),
  depth: z.number().int().min(1).max(100).default(20).describe(
    "Number of price levels to fetch (1–100). Default: 20."
  ),
  user_intent: z.string().optional(),
};
