import { readFile } from "node:fs/promises";
import { base58 } from "@scure/base";
import { createKeyPairSignerFromBytes, type KeyPairSigner } from "@solana/kit";
import { Keypair } from "@solana/web3.js";
import { MissingWalletError } from "./errors.js";

/**
 * Wallet loading, following Solana Agent Kit conventions.
 *
 * The payer wallet comes ONLY from the environment:
 *   - SOLANA_PRIVATE_KEY: base58-encoded 64-byte secret key, or
 *   - SOLANA_KEYPAIR_PATH: path to a keypair JSON file (byte array).
 *
 * Secrets are never logged, never returned as strings, and never written to
 * disk by this code.
 */

export interface LoadedWallet {
  /** @solana/kit signer used by the x402 SVM scheme. */
  signer: KeyPairSigner;
  /** @solana/web3.js keypair used by Solana Agent Kit's KeypairWallet. */
  keypair: Keypair;
  /** Public address of the loaded wallet. Safe to print. */
  address: string;
}

async function loadSecretBytes(env: NodeJS.ProcessEnv): Promise<Uint8Array> {
  const base58Key = env.SOLANA_PRIVATE_KEY?.trim();
  if (base58Key) {
    let bytes: Uint8Array;
    try {
      bytes = base58.decode(base58Key);
    } catch {
      throw new MissingWalletError("SOLANA_PRIVATE_KEY is not valid base58.");
    }
    if (bytes.length !== 64) {
      throw new MissingWalletError(
        `SOLANA_PRIVATE_KEY must decode to a 64-byte secret key, got ${bytes.length} bytes.`,
      );
    }
    return bytes;
  }

  const path = env.SOLANA_KEYPAIR_PATH?.trim();
  if (path) {
    const raw = await readFile(path, "utf8");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new MissingWalletError(`Keypair file at ${path} is not valid JSON.`);
    }
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 64 ||
      !parsed.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    ) {
      throw new MissingWalletError(
        `Keypair file at ${path} must contain a 64-element byte array.`,
      );
    }
    return Uint8Array.from(parsed as number[]);
  }

  throw new MissingWalletError(
    "No wallet configured. Set SOLANA_PRIVATE_KEY (base58 secret key) or SOLANA_KEYPAIR_PATH (keypair JSON file) in your environment or .env file. See .env.example.",
  );
}

export async function loadWallet(
  env: NodeJS.ProcessEnv = process.env,
): Promise<LoadedWallet> {
  const bytes = await loadSecretBytes(env);
  const signer = await createKeyPairSignerFromBytes(bytes);
  const keypair = Keypair.fromSecretKey(bytes);
  return { signer, keypair, address: keypair.publicKey.toBase58() };
}
