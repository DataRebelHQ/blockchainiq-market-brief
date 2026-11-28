/**
 * Shapes of the Blockchain IQ resources this plugin buys, as documented in
 * the live catalog (returns fields), plus the assembled Market Brief.
 * Fields the brief does not use are intentionally not modelled.
 */

export interface CalendarEvent {
  id?: string;
  date: string;
  time: string | null;
  category?: string;
  region?: string;
  title: string;
  detail?: string;
  importance?: number;
  source?: string;
}

export interface CalendarData {
  events: CalendarEvent[];
}

export interface MacroIndicator {
  seriesId: string;
  label: string;
  category?: string;
  value: number | string;
  unit?: string;
  asOf?: string;
  priorValue?: number | string;
  priorAsOf?: string;
}

export interface MacroData {
  indicators: MacroIndicator[];
}

export interface StablecoinSnapshot {
  chain: string;
  token: string;
  asOfDay?: string;
  totalSupply?: number;
  supplyChange?: { d1?: number; d7?: number; d30?: number };
  paused?: boolean;
  refreshedAt?: string;
}

export interface StablecoinsData {
  snapshots: StablecoinSnapshot[];
}

/** Unwrap a catalog response envelope: { ..., data: ... } or the bare body. */
export function unwrapData<T>(response: unknown): T {
  if (response && typeof response === "object" && "data" in response) {
    return (response as { data: T }).data;
  }
  return response as T;
}

export interface MarketBrief {
  source: string;
  disclaimer: string;
  generatedAt: string;
  /** Highest-importance scheduled events inside the look-ahead window. */
  upcomingEvents: CalendarEvent[];
  /** Macro indicators, in the catalog's own order. */
  macro: MacroIndicator[];
  /** Stablecoin rows (one per chain/token the snapshot covers). */
  stablecoins: StablecoinSnapshot[];
  counts: {
    eventsConsidered: number;
    eventsIncluded: number;
    indicators: number;
    stablecoinRows: number;
  };
  /** List prices from the catalog for the three paid calls, in USD. */
  listCostUsd: { calendar: number; macro: number; stablecoins: number; total: number };
}

export interface AssembleOptions {
  /** Look-ahead window for events, in days from generatedAt. Default 7. */
  eventWindowDays?: number;
  /** Minimum importance (1-3) for an event to be included. Default 2. */
  minImportance?: number;
  /** Maximum events included. Default 5. */
  eventLimit?: number;
  generatedAt?: Date;
}

function eventDateTime(event: CalendarEvent): string {
  return `${event.date}T${event.time ?? "00:00"}:00Z`;
}

/**
 * Assemble the Market Brief from the three paid resources. Pure and
 * deterministic for a given input: events are filtered to the window and
 * importance floor, sorted by date/time then importance, and capped.
 */
export function assembleBrief(
  input: { calendar: CalendarData; macro: MacroData; stablecoins: StablecoinsData },
  options: AssembleOptions = {},
): MarketBrief {
  const generatedAt = options.generatedAt ?? new Date();
  const windowDays = options.eventWindowDays ?? 7;
  const minImportance = options.minImportance ?? 2;
  const eventLimit = options.eventLimit ?? 5;

  const windowEnd = new Date(generatedAt.getTime() + windowDays * 24 * 60 * 60 * 1000);
  const upcomingEvents = (input.calendar.events ?? [])
    .filter((event) => (event.importance ?? 1) >= minImportance)
    .filter((event) => {
      const when = new Date(eventDateTime(event));
      return when >= generatedAt && when <= windowEnd;
    })
    .sort((a, b) => {
      const byTime = eventDateTime(a).localeCompare(eventDateTime(b));
      if (byTime !== 0) return byTime;
      return (b.importance ?? 0) - (a.importance ?? 0);
    })
    .slice(0, eventLimit);

  const macro = input.macro.indicators ?? [];
  const stablecoins = input.stablecoins.snapshots ?? [];

  return {
    source: "Blockchain IQ",
    disclaimer: "Market data and analysis, not investment advice.",
    generatedAt: generatedAt.toISOString(),
    upcomingEvents,
    macro,
    stablecoins,
    counts: {
      eventsConsidered: (input.calendar.events ?? []).length,
      eventsIncluded: upcomingEvents.length,
      indicators: macro.length,
      stablecoinRows: stablecoins.length,
    },
    listCostUsd: { calendar: 0.03, macro: 0.05, stablecoins: 0.02, total: 0.1 },
  };
}
