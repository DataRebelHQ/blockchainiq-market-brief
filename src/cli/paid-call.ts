import { BlockchainIqClient } from "../client.js";
import { RESOURCES } from "../constants.js";
import { X402SdkPaymentHeaderCreator } from "../x402.js";
import { loadWallet } from "../wallet.js";

/**
 * Perform exactly ONE paid call and print the result, including the
 * settlement transaction signature from the PAYMENT-RESPONSE header.
 *
 * Usage:
 *   npm run paid:brief        # GET /api/x402/v1/brief        ($0.01 list)
 *   npm run paid:calendar     # GET /api/x402/v1/calendar     ($0.03 list)
 *   npm run paid:macro        # GET /api/x402/v1/macro        ($0.05 list)
 *   npm run paid:stablecoins  # GET /api/x402/v1/stablecoins  ($0.02 list)
 *
 * Requires a funded wallet in the environment (see .env.example). The
 * wallet needs enough USDC on Solana mainnet to cover the call. The amount
 * charged is the amount in the server's 402 challenge, capped by
 * BIQ_MAX_PAYMENT_ATOMIC.
 */
async function main(): Promise<void> {
  const resourceFlag = process.argv.indexOf("--resource");
  const resourceId = resourceFlag >= 0 ? process.argv[resourceFlag + 1] : "brief";
  const spec = RESOURCES[resourceId];
  if (!spec) {
    console.error(`Unknown resource "${resourceId}". Use one of: ${Object.keys(RESOURCES).join(", ")}`);
    process.exit(2);
  }

  const wallet = await loadWallet();
  const client = new BlockchainIqClient({
    payment: new X402SdkPaymentHeaderCreator(wallet.signer, process.env.RPC_URL),
    maxPaymentAtomic: process.env.BIQ_MAX_PAYMENT_ATOMIC
      ? BigInt(process.env.BIQ_MAX_PAYMENT_ATOMIC)
      : undefined,
  });

  console.log(`Payer wallet: ${wallet.address}`);
  console.log(`Buying ${spec.title} (${spec.path}, $${spec.priceUsd.toFixed(2)} list price)...`);
  const result = await client.getPaid(spec.path);
  console.log(
    JSON.stringify(
      {
        resource: spec.id,
        amountAtomic: result.amountAtomic,
        settlementTransaction: result.transaction,
        settlement: result.settlement,
        data: result.data,
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
