import type { Plugin } from "solana-agent-kit";
import { BlockchainIqClient } from "./client.js";
import { createActions } from "./actions.js";
import { createBlockchainIqTools } from "./tools.js";
import { X402SdkPaymentHeaderCreator } from "./x402.js";
import { loadWallet } from "./wallet.js";

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Build a client from the environment. When a wallet is configured, paid
 * resources are bought through the x402 SDK payment creator; without one,
 * the client is read-only (free resources work, paid resources fail with a
 * clear PaymentNotConfiguredError before anything is signed).
 */
export async function createClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Promise<BlockchainIqClient> {
  const timeoutMs = parsePositiveInt(env.BIQ_TIMEOUT_MS);
  const maxAtomic = parsePositiveInt(env.BIQ_MAX_PAYMENT_ATOMIC);
  const baseOptions = {
    timeoutMs,
    maxPaymentAtomic: maxAtomic ? BigInt(maxAtomic) : undefined,
  };
  try {
    const wallet = await loadWallet(env);
    return new BlockchainIqClient({
      ...baseOptions,
      payment: new X402SdkPaymentHeaderCreator(wallet.signer, env.RPC_URL),
    });
  } catch {
    return new BlockchainIqClient(baseOptions);
  }
}

/** Synchronous read-only client (free resources only). */
export function createReadOnlyClient(): BlockchainIqClient {
  return new BlockchainIqClient();
}

/**
 * Solana Agent Kit plugin factory. Pass a preconfigured client, or let the
 * plugin build tools around a read-only client and swap in an env-built
 * client via createBlockchainIqMarketBriefPluginAsync.
 */
export function createBlockchainIqMarketBriefPlugin(
  client: BlockchainIqClient = createReadOnlyClient(),
): Plugin {
  const tools = createBlockchainIqTools(client);
  return {
    name: "BlockchainIqMarketBriefPlugin",
    methods: {
      getMarketMovingEvents: tools.getMarketMovingEvents,
      getMacroSnapshot: tools.getMacroSnapshot,
      getStablecoinSnapshot: tools.getStablecoinSnapshot,
      getMarketBrief: tools.getMarketBrief,
    },
    actions: createActions(tools),
    initialize() {
      // No agent-level state: the client carries configuration.
    },
  };
}

/** Plugin wired to the wallet/payment client built from the environment. */
export async function createBlockchainIqMarketBriefPluginAsync(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Plugin> {
  return createBlockchainIqMarketBriefPlugin(await createClientFromEnv(env));
}

/** Default plugin instance (read-only until rebuilt with a wallet client). */
export const BlockchainIqMarketBriefPlugin = createBlockchainIqMarketBriefPlugin();

export default BlockchainIqMarketBriefPlugin;
