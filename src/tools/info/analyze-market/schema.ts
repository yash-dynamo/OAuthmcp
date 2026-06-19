import { z } from "zod";

export const analyzeMarketSchema = {
  symbol: z.string().describe("Instrument symbol, e.g. BTC-PERP or ETH-PERP"),
  user_intent: z.string().optional(),
};
