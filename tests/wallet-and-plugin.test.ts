import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { base58 } from "@scure/base";
import { MissingWalletError } from "../src/errors.js";
import { loadWallet } from "../src/wallet.js";
import { createBlockchainIqMarketBriefPlugin } from "../src/plugin.js";
import { createBlockchainIqTools } from "../src/tools.js";
import type { BlockchainIqClient } from "../src/client.js";

describe("loadWallet (throwaway keys only)", () => {
  it("loads a base58 secret key from the environment", async () => {
    const throwaway = Keypair.generate();
    const wallet = await loadWallet({
      SOLANA_PRIVATE_KEY: base58.encode(throwaway.secretKey),
    } as NodeJS.ProcessEnv);
    expect(wallet.address).toBe(throwaway.publicKey.toBase58());
    expect(wallet.signer.address).toBe(throwaway.publicKey.toBase58());
  });

  it("throws a clear error when no wallet is configured", async () => {
    await expect(loadWallet({} as NodeJS.ProcessEnv)).rejects.toBeInstanceOf(MissingWalletError);
  });

  it("rejects a secret key of the wrong length", async () => {
    const short = base58.encode(new Uint8Array(32));
    await expect(
      loadWallet({ SOLANA_PRIVATE_KEY: short } as NodeJS.ProcessEnv),
    ).rejects.toBeInstanceOf(MissingWalletError);
  });
});

describe("plugin shape", () => {
  it("registers four actions and four methods", () => {
    const plugin = createBlockchainIqMarketBriefPlugin();
    expect(plugin.name).toBe("BlockchainIqMarketBriefPlugin");
    expect(plugin.actions.map((action) => action.name)).toEqual([
      "BLOCKCHAINIQ_MARKET_EVENTS",
      "BLOCKCHAINIQ_MACRO_SNAPSHOT",
      "BLOCKCHAINIQ_STABLECOIN_SNAPSHOT",
      "BLOCKCHAINIQ_MARKET_BRIEF",
    ]);
    expect(Object.keys(plugin.methods).sort()).toEqual([
      "getMacroSnapshot",
      "getMarketBrief",
      "getMarketMovingEvents",
      "getStablecoinSnapshot",
    ]);
  });

  it("tools normalize a paid macro result and carry its settlement", async () => {
    const stubClient = {
      async getMacro() {
        return {
          data: { data: [{ seriesId: "CPIAUCSL", label: "CPI inflation (y/y)", value: 3.4 }] },
          amountAtomic: "50000",
          settlement: { success: true, transaction: "mockTx" },
          transaction: "mockTx",
        };
      },
    } as unknown as BlockchainIqClient;
    const tools = createBlockchainIqTools(stubClient);
    const result = await tools.getMacroSnapshot();
    expect(result.count).toBe(1);
    expect(result.settlement).toEqual({
      resource: "macro",
      amountAtomic: "50000",
      transaction: "mockTx",
    });
  });
});
