import { z } from "zod";
import type { Action } from "solana-agent-kit";
import type { BlockchainIqTools } from "./tools.js";

/**
 * Solana Agent Kit actions for the Blockchain IQ Market Brief plugin.
 * Handlers delegate to the tools; each action buys its data per call over
 * x402 on Solana (list prices from the Blockchain IQ catalog).
 */

const emptyInput = z.object({});

export function createActions(tools: BlockchainIqTools): Action[] {
  return [
    {
      name: "BLOCKCHAINIQ_MARKET_EVENTS",
      similes: [
        "upcoming market events",
        "economic calendar",
        "what market events are coming",
        "next fomc and cpi dates",
      ],
      description:
        "Buy the Blockchain IQ economic and crypto calendar over x402 on Solana ($0.03 list price) and return scheduled market-moving events (US data releases, FOMC/ECB/BoJ decisions, Treasury auctions, crypto and regulatory milestones), filtered by look-ahead days and minimum importance.",
      examples: [
        [
          {
            input: { days: 7, minImportance: 2 },
            output: {
              count: 1,
              events: [
                {
                  date: "2026-12-02",
                  time: "08:30",
                  title: "US CPI",
                  category: "Macro",
                  importance: 3,
                },
              ],
            },
            explanation: "Returns high-importance events scheduled in the next 7 days.",
          },
        ],
      ],
      schema: z.object({
        days: z.number().int().min(1).max(90).optional(),
        minImportance: z.number().int().min(1).max(3).optional(),
      }),
      handler: async (_agent, input) =>
        (await tools.getMarketMovingEvents({
          days: input.days as number | undefined,
          minImportance: input.minImportance as number | undefined,
        })) as unknown as Record<string, any>,
    },
    {
      name: "BLOCKCHAINIQ_MACRO_SNAPSHOT",
      similes: ["macro indicators", "us macro data", "inflation and rates snapshot"],
      description:
        "Buy the Blockchain IQ US macro indicators resource over x402 on Solana ($0.05 list price): growth, inflation, employment and interest-rate indicators from official sources, plus WTI crude, gold and silver.",
      examples: [
        [
          {
            input: {},
            output: {
              count: 1,
              indicators: [
                { seriesId: "CPIAUCSL", label: "CPI inflation (y/y)", value: 3.4, unit: "%" },
              ],
            },
            explanation: "Returns the current macro indicator list with values and dates.",
          },
        ],
      ],
      schema: emptyInput,
      handler: async () =>
        (await tools.getMacroSnapshot()) as unknown as Record<string, any>,
    },
    {
      name: "BLOCKCHAINIQ_STABLECOIN_SNAPSHOT",
      similes: ["stablecoin supply", "usdc eurc snapshot", "circle stablecoin data"],
      description:
        "Buy the Blockchain IQ Circle USDC and EURC snapshot over x402 on Solana ($0.02 list price): total supply, supply changes, net issuance by minter class, mint/burn counts and control flags, read from the token contracts.",
      examples: [
        [
          {
            input: {},
            output: {
              count: 1,
              snapshots: [{ chain: "base", token: "USDC", totalSupply: 4404196677.18 }],
            },
            explanation: "Returns one snapshot row per covered chain and token.",
          },
        ],
      ],
      schema: emptyInput,
      handler: async () =>
        (await tools.getStablecoinSnapshot()) as unknown as Record<string, any>,
    },
    {
      name: "BLOCKCHAINIQ_MARKET_BRIEF",
      similes: ["market brief", "morning market brief", "assemble the market brief"],
      description:
        "Buy all three Blockchain IQ resources over x402 on Solana ($0.10 total list price) and assemble the Market Brief: the highest-importance scheduled events in the next 7 days, the macro indicator snapshot, and the stablecoin snapshot, with the settlement transaction for each paid call.",
      examples: [
        [
          {
            input: { eventLimit: 5 },
            output: {
              brief: { source: "Blockchain IQ", counts: { eventsIncluded: 1 } },
              settlements: [{ resource: "calendar", transaction: "<settlement signature>" }],
            },
            explanation: "Returns the assembled brief plus one settlement entry per paid call.",
          },
        ],
      ],
      schema: z.object({
        eventLimit: z.number().int().min(1).max(10).optional(),
      }),
      handler: async (_agent, input) =>
        (await tools.getMarketBrief({
          eventLimit: input.eventLimit as number | undefined,
        })) as unknown as Record<string, any>,
    },
  ];
}
