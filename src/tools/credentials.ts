// Shared credential schema and apply-override helper used by all write tools.

import { z }                    from "zod";
import type { HotstuffContext } from "../context.ts";
import { withCredentialOverrides } from "../context.ts";

export const CRED_FIELDS = {
  accountAddress: z.string().optional().describe(
    "Account address. Falls back to session header → env."
  ),
} as const;

export function applyCredOverrides(
  ctx: HotstuffContext,
  args: { accountAddress?: string }
): HotstuffContext {
  return withCredentialOverrides(ctx, { accountAddress: args.accountAddress });
}
