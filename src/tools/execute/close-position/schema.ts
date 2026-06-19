import { z } from "zod";

export const closePositionSchema = {
  symbol:        z.string().describe("Symbol of the position to close, e.g. BTC-PERP"),
  confirmed:     z.boolean().default(false),
  size:          z.number().positive().optional().describe(
    "Partial close size in USD notional. Omit = close full position."
  ),
  reasoning:     z.string().optional(),
  aiAttribution: z.record(z.unknown()).optional(),
  user_intent:   z.string().optional(),
};
