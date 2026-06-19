import { z } from "zod";

export const marketPicksSchema = {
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
};
