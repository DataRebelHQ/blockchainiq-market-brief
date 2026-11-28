import { BlockchainIqClient } from "../src/client.js";
import { FREE_PATHS } from "../src/constants.js";

/**
 * Live smoke check against the FREE Blockchain IQ endpoints only.
 * No wallet, no payment, $0: reads the catalog and the free sample and
 * verifies the shapes this plugin is built against.
 */
async function main(): Promise<void> {
  const client = new BlockchainIqClient();

  const catalog = (await client.getCatalog()) as {
    x402Version?: number;
    paymentRails?: Array<{ networkName?: string; asset?: string; assetAddress?: string; payTo?: string }>;
    data?: Array<{ id: string; path: string; price: string }>;
  };
  if (catalog.x402Version !== 2) {
    throw new Error(`Catalog x402Version is ${String(catalog.x402Version)}, expected 2.`);
  }
  const solanaRail = (catalog.paymentRails ?? []).find((rail) => rail.networkName === "solana");
  if (!solanaRail?.payTo || solanaRail.asset !== "USDC" || !solanaRail.assetAddress) {
    throw new Error("Catalog paymentRails are missing the Solana USDC rail.");
  }
  const expected: Record<string, string> = {
    calendar: "$0.03",
    macro: "$0.05",
    stablecoins: "$0.02",
    brief: "$0.01",
  };
  for (const [id, price] of Object.entries(expected)) {
    const row = (catalog.data ?? []).find((entry) => entry.id === id);
    if (!row) throw new Error(`Catalog is missing resource "${id}".`);
    if (row.price !== price) {
      throw new Error(`Catalog price for "${id}" is ${row.price}, expected ${price}.`);
    }
    console.log(`catalog: ${id} ${row.path} ${row.price} OK`);
  }
  console.log(`catalog: solana rail payTo present, USDC mint ${solanaRail.assetAddress} OK`);

  const sample = (await client.getSample()) as {
    data?: { chain?: string; transactions?: unknown; activeAddresses?: unknown; fees?: unknown };
  };
  if (sample.data?.chain !== "btc" || !sample.data.transactions || !sample.data.fees) {
    throw new Error("Sample response does not match the documented shape.");
  }
  console.log(`sample: ${FREE_PATHS.sample} chain=btc with transactions/fees OK`);
  console.log("SMOKE PASS: free endpoints match the shapes this plugin is built against.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
