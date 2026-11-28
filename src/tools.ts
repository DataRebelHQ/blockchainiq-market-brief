import {
  assembleBrief,
  unwrapData,
  type CalendarData,
  type MacroData,
  type MarketBrief,
  type StablecoinsData,
} from "./brief.js";
import type { BlockchainIqClient, PaidResult } from "./client.js";
import { RESOURCES } from "./constants.js";

/**
 * Programmatic tools behind the Solana Agent Kit actions. Each tool buys
 * exactly one paid resource (or three, for the brief) through the client;
 * all payment handling lives in the client.
 */

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function normalizeCalendarData(response: unknown): CalendarData {
  const data = unwrapData<unknown>(response);
  if (Array.isArray(data)) return { events: asArray(data) };
  if (data && typeof data === "object" && "events" in data) {
    return { events: asArray((data as { events: unknown }).events) };
  }
  return { events: [] };
}

export function normalizeMacroData(response: unknown): MacroData {
  const data = unwrapData<unknown>(response);
  if (Array.isArray(data)) return { indicators: asArray(data) };
  if (data && typeof data === "object" && "indicators" in data) {
    return { indicators: asArray((data as { indicators: unknown }).indicators) };
  }
  return { indicators: [] };
}

export function normalizeStablecoinsData(response: unknown): StablecoinsData {
  const data = unwrapData<unknown>(response);
  if (Array.isArray(data)) return { snapshots: asArray(data) };
  if (data && typeof data === "object" && "snapshots" in data) {
    return { snapshots: asArray((data as { snapshots: unknown }).snapshots) };
  }
  return { snapshots: [] };
}

export interface SettlementInfo {
  resource: string;
  amountAtomic: string;
  transaction: string | null;
}

function settlementOf(resource: string, result: PaidResult<unknown>): SettlementInfo {
  return { resource, amountAtomic: result.amountAtomic, transaction: result.transaction };
}

export interface MarketBriefResult {
  brief: MarketBrief;
  settlements: SettlementInfo[];
}

export interface BlockchainIqTools {
  getMarketMovingEvents(input?: {
    days?: number;
    minImportance?: number;
  }): Promise<{ events: CalendarData["events"]; count: number; settlement: SettlementInfo }>;
  getMacroSnapshot(): Promise<{
    indicators: MacroData["indicators"];
    count: number;
    settlement: SettlementInfo;
  }>;
  getStablecoinSnapshot(): Promise<{
    snapshots: StablecoinsData["snapshots"];
    count: number;
    settlement: SettlementInfo;
  }>;
  getMarketBrief(input?: { eventLimit?: number }): Promise<MarketBriefResult>;
}

export function createBlockchainIqTools(client: BlockchainIqClient): BlockchainIqTools {
  return {
    async getMarketMovingEvents(input = {}) {
      const result = await client.getCalendar();
      const all = normalizeCalendarData(result.data).events;
      const days = input.days ?? 90;
      const minImportance = input.minImportance ?? 1;
      const now = new Date();
      const windowEnd = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      const events = all
        .filter((event) => (event.importance ?? 1) >= minImportance)
        .filter((event) => {
          const when = new Date(`${event.date}T${event.time ?? "00:00"}:00Z`);
          return when >= now && when <= windowEnd;
        })
        .sort((a, b) => a.date.localeCompare(b.date));
      return { events, count: events.length, settlement: settlementOf("calendar", result) };
    },

    async getMacroSnapshot() {
      const result = await client.getMacro();
      const indicators = normalizeMacroData(result.data).indicators;
      return { indicators, count: indicators.length, settlement: settlementOf("macro", result) };
    },

    async getStablecoinSnapshot() {
      const result = await client.getStablecoins();
      const snapshots = normalizeStablecoinsData(result.data).snapshots;
      return {
        snapshots,
        count: snapshots.length,
        settlement: settlementOf("stablecoins", result),
      };
    },

    async getMarketBrief(input = {}) {
      const [calendar, macro, stablecoins] = await Promise.all([
        client.getCalendar(),
        client.getMacro(),
        client.getStablecoins(),
      ]);
      const brief = assembleBrief(
        {
          calendar: normalizeCalendarData(calendar.data),
          macro: normalizeMacroData(macro.data),
          stablecoins: normalizeStablecoinsData(stablecoins.data),
        },
        { eventLimit: input.eventLimit },
      );
      return {
        brief,
        settlements: [
          settlementOf("calendar", calendar),
          settlementOf("macro", macro),
          settlementOf("stablecoins", stablecoins),
        ],
      };
    },
  };
}

export const RESOURCE_LIST_PRICES_USD = {
  calendar: RESOURCES.calendar.priceUsd,
  macro: RESOURCES.macro.priceUsd,
  stablecoins: RESOURCES.stablecoins.priceUsd,
  brief: RESOURCES.brief.priceUsd,
};
