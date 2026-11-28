import { createClientFromEnv } from "../plugin.js";
import { createBlockchainIqTools } from "../tools.js";

/**
 * Buy the three Market Brief resources (calendar $0.03 + macro $0.05 +
 * stablecoins $0.02 = $0.10 list total) and print the assembled brief with
 * the settlement transaction of each paid call.
 *
 * Requires a funded wallet in the environment (see .env.example).
 */
async function main(): Promise<void> {
  const client = await createClientFromEnv();
  const tools = createBlockchainIqTools(client);
  const result = await tools.getMarketBrief();
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
