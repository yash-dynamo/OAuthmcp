import { z } from "zod";

export const searchMarketsSchema = {
  query: z.string().optional().describe(
    "Filter substring, e.g. 'BTC' or 'ETH'. Case-insensitive."
  ),
  type: z.enum(["perps", "spot", "all"]).default("all").describe(
    "Instrument type. Default: all."
  ),
  user_intent: z.string().optional(),
};
