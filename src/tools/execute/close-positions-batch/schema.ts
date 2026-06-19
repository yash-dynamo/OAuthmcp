import { z } from "zod";

export const closePositionsBatchSchema = {
  symbols:   z.array(z.string()).optional().describe(
    "Symbols to close. Omit to close all open positions."
  ),
  confirmed: z.boolean().default(false),
  user_intent: z.string().optional(),
};
