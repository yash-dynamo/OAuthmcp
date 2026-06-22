// Write-path invalidation helper.
//
// Write tools call notifyExecution() after a successful SDK response.
// This fires stateManager.onExecution() which busts the right cache keys
// per the plan's invalidation matrix.

import { getStateManager }       from "../cache/state-manager.ts";
import { resolveSymbolFromId }   from "../helpers/resolvers.ts";
import type { ExecutionEvent }   from "../cache/types.ts";

export type { ExecutionEvent };

/**
 * Notify the StateManager that a write action has completed.
 *
 * Resolves instrumentIds → symbol strings (best-effort) for market-key invalidation,
 * then delegates to StateManager.onExecution().
 *
 * Call this after every successful exchange SDK call, not before — failed calls
 * should not bust the cache.
 */
export function notifyExecution(event: ExecutionEvent): void {
  // Augment symbols list from instrumentIds when symbols are not already known
  const symbols = resolveSymbolsForEvent(event);
  getStateManager().onExecution({ ...event, symbols });
}

function resolveSymbolsForEvent(event: ExecutionEvent): string[] {
  const set = new Set<string>(event.symbols ?? []);

  // Resolve any instrumentIds we have in the event
  for (const id of event.instrumentIds ?? []) {
    const sym = resolveSymbolFromId(id);
    if (sym) set.add(sym);
  }

  return [...set];
}
