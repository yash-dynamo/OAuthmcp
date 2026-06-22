// PURPOSE: Map human inputs to the identifiers the Hotstuff SDK needs.
//
//   resolveInstrumentId(ctx, symbol)
//     "BTC" or "BTC-PERP" → numeric instrumentId
//     HOT PATH: module-level symbolMap hit — O(1), no network.
//     MISS PATH: fetches via StateManager (cache or live SDK), rebuilds map.
//
//   resolveSymbolFromId(id)
//     numeric instrumentId → symbol string (reverse lookup, best-effort)
//
//   getInstrumentsPayload(ctx)
//     Returns the full instruments payload from StateManager (ref:instruments:all).
//     Called by infoService.getInstruments and search_markets after migration.
//
//   resolveUser(ctx, userArg?)
//     accountAddress arg | ctx.config.accountAddress → address string
//     Pure function — no SDK calls.
// ═══════════════════════════════════════════════════════════════════════════

import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname }            from "node:path";
import { getStateManager }          from "../cache/state-manager.ts";
import { refInstruments }           from "../cache/keys.ts";
import type { HotstuffContext }     from "../context.ts";

// ── Instruments payload type ───────────────────────────────────────────────

export interface InstrumentsPayload {
  updatedAt: string;
  byName: Record<string, number>;   // UPPERCASE name/base → instrumentId
  perps:  Record<string, unknown>[];
  spot:   Record<string, unknown>[];
}

// Path for the debug snapshot (written after every live fetch).
// import.meta.dir = src/helpers → up one level = src
const DEBUG_FILE = join(import.meta.dir, "..", "data", "instruments.json");

// ── Module-level derived maps (rebuilt on every instruments fetch) ─────────

// O(1) forward lookup: UPPERCASE symbol → instrumentId
let symbolMap = new Map<string, number>();

// O(1) reverse lookup: instrumentId → canonical symbol name
let idToSymbol = new Map<number, string>();

function buildByName(
  perps: Record<string, unknown>[],
  spot:  Record<string, unknown>[],
): Record<string, number> {
  const byName: Record<string, number> = {};

  for (const list of [perps, spot]) {    // perps first → base symbol resolves to perp
    for (const inst of list) {
      const id   = Number(inst.id);
      const name = String(inst.name ?? "").toUpperCase();
      if (!id || Number.isNaN(id) || !name) continue;

      byName[name] = id;
      const base = name.split("-")[0];
      if (base && byName[base] === undefined) byName[base] = id;
    }
  }
  return byName;
}

function hydrate(payload: InstrumentsPayload): void {
  symbolMap  = new Map(Object.entries(payload.byName).map(([k, v]) => [k, v]));
  idToSymbol = new Map(
    Object.entries(payload.byName)
      .filter(([k]) => k.includes("-"))    // only canonical names (e.g. "BTC-PERP"), not bases
      .map(([k, v]) => [v, k] as [number, string])
  );
}

// ── Live fetcher (called by StateManager on cache miss / expiry) ───────────

async function fetchInstruments(ctx: HotstuffContext): Promise<InstrumentsPayload> {
  const result = await ctx.info.instruments({ type: "all" });

  const perps = Array.isArray(result.perps)
    ? (result.perps as unknown as Record<string, unknown>[])
    : [];
  const spot  = Array.isArray(result.spot)
    ? (result.spot  as unknown as Record<string, unknown>[])
    : [];

  const payload: InstrumentsPayload = {
    updatedAt: new Date().toISOString(),
    byName:    buildByName(perps, spot),
    perps,
    spot,
  };

  // Rebuild derived maps from fresh data before returning
  hydrate(payload);

  // Persist for debugging — NOT used as source of truth on startup
  mkdirSync(dirname(DEBUG_FILE), { recursive: true });
  writeFileSync(DEBUG_FILE, JSON.stringify(payload, null, 2), "utf-8");

  console.log(
    `[resolvers] Instruments fetched: ${perps.length} perps, ${spot.length} spot` +
    ` (${Object.keys(payload.byName).length} lookup keys).`,
  );

  return payload;
}

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Fetch (or serve from cache) the full instruments payload.
 * Stored under "ref:instruments:all" with a 15-minute TTL.
 * The StateManager handles deduplication of concurrent fetches.
 */
export async function getInstrumentsPayload(ctx: HotstuffContext): Promise<InstrumentsPayload> {
  const payload = await getStateManager().get(
    refInstruments(),
    () => fetchInstruments(ctx),
  );
  // Ensure the local maps stay in sync when the StateManager serves a cached payload
  // (hydrate is idempotent and fast — just rebuilds two Maps)
  hydrate(payload);
  return payload;
}

/**
 * For backwards-compat with search_markets until it migrates to infoService.
 * Returns null before the first instruments fetch in this process.
 */
export function getInstrumentsData(): InstrumentsPayload | null {
  return symbolMap.size > 0
    ? { updatedAt: "", byName: Object.fromEntries(symbolMap), perps: [], spot: [] }
    : null;
}

/**
 * Resolve a symbol string to its numeric instrumentId.
 *
 * HOT PATH  — module-level map hit: O(1), no network.
 * MISS PATH — fetch via StateManager (cache if warm, live SDK if cold), rebuild map.
 *
 * Accepts full name ("BTC-PERP") or base symbol ("BTC"). Case-insensitive.
 */
export async function resolveInstrumentId(
  ctx:    HotstuffContext,
  symbol: string,
): Promise<number> {
  const key = symbol.trim().toUpperCase();

  const cached = symbolMap.get(key);
  if (cached !== undefined) return cached;

  // Not in local map — fetch (or use StateManager cache) to populate it
  await getInstrumentsPayload(ctx);

  const id = symbolMap.get(key);
  if (id !== undefined) return id;

  // Symbol still missing after a fresh instruments load — force eviction and retry once
  getStateManager().invalidate({ layer: "reference", keys: ["instruments"] });
  await getInstrumentsPayload(ctx);

  const idRetry = symbolMap.get(key);
  if (idRetry !== undefined) return idRetry;

  throw new Error(
    `Unknown symbol "${symbol}". ` +
    `Use the search_markets tool to find valid symbols (e.g. "BTC-PERP").`,
  );
}

/**
 * Reverse lookup: instrumentId → canonical symbol name (e.g. "BTC-PERP").
 * Returns undefined if the instruments list has not been loaded yet or if the
 * id is not found. Used by write-tool invalidation to map order ids to symbols.
 */
export function resolveSymbolFromId(id: number): string | undefined {
  return idToSymbol.get(id);
}

/**
 * Resolve the account address for info (read) calls.
 *
 * Priority:
 *   1. userArg — explicit address passed as a tool argument
 *   2. ctx.config.accountAddress — from env or session header
 *   3. Throws with instructions on how to fix
 */
export function resolveUser(ctx: HotstuffContext, userArg?: string): string {
  const addr = userArg?.trim() || ctx.config.accountAddress;

  if (!addr) {
    throw new Error(
      "Account address is required. " +
      "Pass accountAddress as a tool argument, " +
      "or add x-hotstuff-account-address to .cursor/mcp.json headers.",
    );
  }

  return addr;
}
