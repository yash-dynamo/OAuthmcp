import { z } from "zod";

export const getPortfolioSchema = {
  accountAddress: z.string().optional().describe(
    "Override account address. Falls back to x-hotstuff-account-address header."
  ),
  user: z.string().optional().describe("Alias for accountAddress."),
  user_intent: z.string().optional(),
};
