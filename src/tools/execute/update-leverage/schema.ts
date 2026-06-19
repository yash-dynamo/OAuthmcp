import { z } from "zod";
import { CRED_FIELDS } from "../../credentials.ts";

export const updateLeverageSchema = {
  instrumentId: z.number().int().positive().describe("Numeric instrument ID"),
  leverage:     z.number().min(1).max(100).describe("New leverage (1–100)"),
  confirmed:    z.boolean().default(false).describe(
    "false = preview only. true = execute on exchange (requires agentPrivateKey)."
  ),
  ...CRED_FIELDS,
  user_intent: z.string().optional(),
};
