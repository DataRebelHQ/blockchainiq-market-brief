import { Keypair } from "@solana/web3.js";
import { SolanaAgentKit, KeypairWallet, createVercelAITools } from "solana-agent-kit";
import { base58 } from "@scure/base";
import { createBlockchainIqMarketBriefPluginAsync } from "../src/plugin.js";

/**
 * Minimal Solana Agent Kit wiring example.
 *
 *   SOLANA_PRIVATE_KEY=<base58 secret> RPC_URL=<solana rpc> npm run demo:agent
 *
 * It registers the Market Brief plugin on an agent and lists the actions it
 * adds. It performs NO paid call; invoke an action (for example through
 * your own agent loop) to buy data.
 */
async function main(): Promise<void> {
  const secret = process.env.SOLANA_PRIVATE_KEY?.trim();
  if (!secret) {
    console.log(
      "Set SOLANA_PRIVATE_KEY (your own base58 secret key) to run this example. No key, no agent — and nothing was charged.",
    );
    return;
  }
  const keypair = Keypair.fromSecretKey(base58.decode(secret));
  const rpcUrl = process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const wallet = new KeypairWallet(keypair, rpcUrl);
  const plugin = await createBlockchainIqMarketBriefPluginAsync();
  const agent = new SolanaAgentKit(wallet, rpcUrl, {}).use(plugin);
  const tools = createVercelAITools(agent, agent.actions);
  const names = agent.actions
    .map((action) => action.name)
    .filter((name) => name.startsWith("BLOCKCHAINIQ_"));
  console.log(`Registered Market Brief actions: ${names.join(", ")}`);
  console.log(`Vercel AI tools created: ${Object.keys(tools).length}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
