import { describe, expect, it } from "vitest";
import { assembleBrief, type CalendarData, type MacroData, type StablecoinsData } from "../src/brief.js";
import {
  normalizeCalendarData,
  normalizeMacroData,
  normalizeStablecoinsData,
} from "../src/tools.js";

const generatedAt = new Date("2026-12-01T00:00:00.000Z");

const calendar: CalendarData = {
  events: [
    { date: "2026-12-05", time: "08:30", title: "US jobs report", importance: 2 },
    { date: "2026-12-02", time: "08:30", title: "US CPI", importance: 3 },
    { date: "2026-12-03", time: "10:00", title: "Minor release", importance: 1 },
    { date: "2026-12-20", time: "14:00", title: "Far-future decision", importance: 3 },
    { date: "2026-11-30", time: "08:30", title: "Already past", importance: 3 },
  ],
};

const macro: MacroData = {
  indicators: [
    { seriesId: "CPIAUCSL", label: "CPI inflation (y/y)", value: 3.4, unit: "%" },
    { seriesId: "FEDFUNDS", label: "Fed funds rate", value: 4.25, unit: "%" },
  ],
};

const stablecoins: StablecoinsData = {
  snapshots: [{ chain: "base", token: "USDC", totalSupply: 4404196677.18, paused: false }],
};

describe("assembleBrief", () => {
  it("filters by importance and window, sorts by time, and counts honestly", () => {
    const brief = assembleBrief({ calendar, macro, stablecoins }, { generatedAt });
    expect(brief.upcomingEvents.map((event) => event.title)).toEqual([
      "US CPI",
      "US jobs report",
    ]);
    expect(brief.counts).toEqual({
      eventsConsidered: 5,
      eventsIncluded: 2,
      indicators: 2,
      stablecoinRows: 1,
    });
    expect(brief.listCostUsd.total).toBeCloseTo(0.1);
    expect(brief.generatedAt).toBe("2026-12-01T00:00:00.000Z");
  });

  it("respects the event limit", () => {
    const brief = assembleBrief(
      { calendar, macro, stablecoins },
      { generatedAt, eventLimit: 1 },
    );
    expect(brief.upcomingEvents).toHaveLength(1);
    expect(brief.upcomingEvents[0].title).toBe("US CPI");
  });
});

describe("response normalizers", () => {
  it("accepts both array and object envelopes from the catalog shapes", () => {
    expect(normalizeCalendarData({ data: [{ date: "2026-12-02", time: null, title: "X" }] }).events).toHaveLength(1);
    expect(normalizeCalendarData({ data: { events: [{ date: "2026-12-02", time: null, title: "X" }] } }).events).toHaveLength(1);
    expect(normalizeMacroData({ data: [{ seriesId: "A", label: "a", value: 1 }] }).indicators).toHaveLength(1);
    expect(normalizeMacroData({ data: { indicators: [{ seriesId: "A", label: "a", value: 1 }] } }).indicators).toHaveLength(1);
    expect(normalizeStablecoinsData({ data: [{ chain: "base", token: "USDC" }] }).snapshots).toHaveLength(1);
    expect(normalizeStablecoinsData({ data: { snapshots: [{ chain: "base", token: "USDC" }] } }).snapshots).toHaveLength(1);
    expect(normalizeCalendarData({ data: null }).events).toEqual([]);
  });
});
