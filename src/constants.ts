/**
 * Constants for the Blockchain IQ x402 API, read from the live public
 * catalog (GET https://www.blockchainiq.co/api/x402/v1) on 2026-11-28.
 * Prices are list prices from that catalog; the amount actually charged is
 * always the amount stated in the server's own 402 challenge, never these
 * constants.
 */
export const BLOCKCHAIN_IQ_BASE_URL = "https://www.blockchainiq.co";
export const X402_API_PREFIX = "/api/x402/v1";

/** CAIP-2 identifier for Solana mainnet, as used by x402 v2. */
export const SOLANA_NETWORK = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

/** USDC mint on Solana mainnet, from the catalog's paymentRails. */
export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/**
 * Blockchain IQ's Solana payTo, from the catalog's paymentRails.
 * The client pins this value: if a 402 challenge ever names a different
 * Solana payTo, the client refuses to pay. A public catalog value, not a
 * secret and not the user's wallet.
 */
export const BLOCKCHAIN_IQ_SOLANA_PAY_TO = "473o2o4QaubXvvAFr9jikTCEirA6xhpzMSBxJpbTocLf";

export interface ResourceSpec {
  id: string;
  path: string;
  /** List price in USD from the catalog. Informational only. */
  priceUsd: number;
  title: string;
}

export const RESOURCES: Record<string, ResourceSpec> = {
  calendar: {
    id: "calendar",
    path: `${X402_API_PREFIX}/calendar`,
    priceUsd: 0.03,
    title: "Economic and crypto calendar",
  },
  macro: {
    id: "macro",
    path: `${X402_API_PREFIX}/macro`,
    priceUsd: 0.05,
    title: "US macro indicators",
  },
  stablecoins: {
    id: "stablecoins",
    path: `${X402_API_PREFIX}/stablecoins`,
    priceUsd: 0.02,
    title: "Circle USDC and EURC snapshot",
  },
  brief: {
    id: "brief",
    path: `${X402_API_PREFIX}/brief`,
    priceUsd: 0.01,
    title: "Market brief",
  },
};

export const FREE_PATHS = {
  catalog: `${X402_API_PREFIX}`,
  sample: `${X402_API_PREFIX}/sample`,
} as const;
