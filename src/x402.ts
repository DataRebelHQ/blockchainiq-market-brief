import { x402Client, x402HTTPClient } from "@x402/fetch";
import type { PaymentPayload, PaymentRequired, PaymentRequirements } from "@x402/fetch";
import { ExactSvmScheme } from "@x402/svm/exact/client";
import type { TransactionSigner } from "@solana/kit";
import {
  BLOCKCHAIN_IQ_SOLANA_PAY_TO,
  SOLANA_NETWORK,
  SOLANA_USDC_MINT,
} from "./constants.js";
import {
  MalformedChallengeError,
  PayToMismatchError,
  SpendCapError,
  UnsupportedPaymentError,
} from "./errors.js";

/**
 * x402 v2 payment-challenge handling for Blockchain IQ on Solana.
 *
 * Wire shape (x402 v2, HTTP transport):
 *   1. The unpaid request answers HTTP 402 with a PAYMENT-REQUIRED header:
 *      base64-encoded JSON PaymentRequired { x402Version, resource, accepts[] }.
 *   2. The client picks the Solana `exact` accept, builds a signed payment
 *      payload for exactly that amount, and retries with the payload encoded
 *      in the PAYMENT-SIGNATURE header.
 *   3. A successful answer may carry a PAYMENT-RESPONSE header with the
 *      settlement receipt, including the on-chain transaction signature.
 *
 * Payload construction and signing are delegated to the published x402
 * client libraries (@x402/fetch + @x402/svm). Selection, validation and
 * spend limits are enforced here, before any signature is created.
 */

export interface SelectedPayment {
  required: PaymentRequired;
  accepted: PaymentRequirements;
}

export interface CreatedPayment {
  headers: Record<string, string>;
  payload: PaymentPayload;
}

/** Creates the PAYMENT-SIGNATURE header for a selected challenge. */
export interface PaymentHeaderCreator {
  createPayment(
    required: PaymentRequired,
    accepted: PaymentRequirements,
  ): Promise<CreatedPayment>;
}

export function encodeBase64Json(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validatePaymentRequired(value: unknown): PaymentRequired {
  if (!isRecord(value)) {
    throw new MalformedChallengeError("Payment challenge is not a JSON object.");
  }
  if (value.x402Version !== 2) {
    throw new MalformedChallengeError(
      `Expected an x402 v2 challenge, got x402Version=${String(value.x402Version)}.`,
    );
  }
  if (!Array.isArray(value.accepts) || value.accepts.length === 0) {
    throw new MalformedChallengeError("Payment challenge has an empty accepts list.");
  }
  for (const accept of value.accepts as Array<Record<string, unknown>>) {
    if (
      !isRecord(accept) ||
      typeof accept.scheme !== "string" ||
      typeof accept.network !== "string" ||
      typeof accept.asset !== "string" ||
      typeof accept.amount !== "string" ||
      typeof accept.payTo !== "string"
    ) {
      throw new MalformedChallengeError(
        "A payment option in the challenge is missing scheme, network, asset, amount, or payTo.",
      );
    }
  }
  return value as unknown as PaymentRequired;
}

/** Decode a base64 PAYMENT-REQUIRED header value into a validated challenge. */
export function decodePaymentRequiredHeader(headerValue: string): PaymentRequired {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(headerValue, "base64").toString("utf8"));
  } catch {
    throw new MalformedChallengeError("PAYMENT-REQUIRED header is not base64-encoded JSON.");
  }
  return validatePaymentRequired(parsed);
}

/**
 * Extract the challenge from a 402 response: the PAYMENT-REQUIRED header is
 * authoritative; the JSON body is accepted as a fallback because some x402
 * servers mirror the same document there.
 */
export function extractPaymentRequired(
  getHeader: (name: string) => string | null | undefined,
  bodyText?: string,
): PaymentRequired {
  const header = getHeader("payment-required") ?? getHeader("PAYMENT-REQUIRED");
  if (header) {
    return decodePaymentRequiredHeader(header);
  }
  if (bodyText) {
    let body: unknown;
    try {
      body = JSON.parse(bodyText);
    } catch {
      body = undefined;
    }
    if (isRecord(body)) {
      const nested =
        (isRecord(body.error) ? body.error.payment_required : undefined) ??
        body.payment_required ??
        body;
      try {
        return validatePaymentRequired(nested);
      } catch {
        // Fall through to the malformed-challenge error below.
      }
    }
  }
  throw new MalformedChallengeError(
    "402 response carried no decodable PAYMENT-REQUIRED header or body challenge.",
  );
}

export interface SelectOptions {
  /** Maximum charge per call, in USDC atomic units (6 decimals). */
  maxAmountAtomic: bigint;
  /** Pinned recipient. Defaults to the catalog's Solana payTo. */
  expectedPayTo?: string;
  /** Required asset mint. Defaults to Solana USDC. */
  expectedAsset?: string;
  /** Required CAIP-2 network. Defaults to Solana mainnet. */
  network?: string;
}

/**
 * Select the Solana `exact` payment option from a challenge and enforce the
 * safety rules before anything is signed:
 *   - scheme must be `exact`, network Solana mainnet, asset Solana USDC;
 *   - amount must be a non-negative integer string in atomic units;
 *   - amount must not exceed the configured spend cap;
 *   - payTo must equal the pinned catalog payTo.
 */
export function selectSolanaPayment(
  required: PaymentRequired,
  options: SelectOptions,
): SelectedPayment {
  const network = options.network ?? SOLANA_NETWORK;
  const asset = options.expectedAsset ?? SOLANA_USDC_MINT;
  const payTo = options.expectedPayTo ?? BLOCKCHAIN_IQ_SOLANA_PAY_TO;

  const accepted = required.accepts.find(
    (entry) => entry.scheme === "exact" && entry.network === network && entry.asset === asset,
  );
  if (!accepted) {
    throw new UnsupportedPaymentError(
      `Challenge offers no Solana exact payment on ${network} for asset ${asset}.`,
    );
  }
  if (!/^\d+$/.test(accepted.amount)) {
    throw new MalformedChallengeError(
      `Challenge amount "${accepted.amount}" is not an atomic-unit integer string.`,
    );
  }
  if (BigInt(accepted.amount) > options.maxAmountAtomic) {
    throw new SpendCapError(
      `Challenge amount ${accepted.amount} exceeds the per-call cap of ${options.maxAmountAtomic} atomic units. Nothing was signed.`,
    );
  }
  if (accepted.payTo !== payTo) {
    throw new PayToMismatchError(
      `Challenge payTo ${accepted.payTo} does not match the catalog payTo ${payTo}. Nothing was signed.`,
    );
  }
  return { required, accepted };
}

/** Decode a PAYMENT-RESPONSE settlement header, when present. */
export function decodeSettlementHeader(
  getHeader: (name: string) => string | null | undefined,
): Record<string, unknown> | null {
  const header = getHeader("payment-response") ?? getHeader("PAYMENT-RESPONSE");
  if (!header) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Default payment creator backed by the published x402 client libraries.
 * The signer is a Solana keypair signer (from @solana/kit); the libraries
 * build the partially signed USDC transfer transaction for the facilitator
 * fee payer named in the challenge, exactly per the exact scheme.
 */
export class X402SdkPaymentHeaderCreator implements PaymentHeaderCreator {
  private readonly httpClient: x402HTTPClient;

  constructor(signer: TransactionSigner, rpcUrl?: string) {
    const client = new x402Client();
    client.register(
      SOLANA_NETWORK,
      new ExactSvmScheme(signer, rpcUrl ? { rpcUrl } : undefined),
    );
    this.httpClient = new x402HTTPClient(client);
  }

  async createPayment(
    required: PaymentRequired,
    accepted: PaymentRequirements,
  ): Promise<CreatedPayment> {
    // Narrow the challenge to the single option this client selected and
    // validated, so the SDK can only ever sign for that exact option.
    const narrowed: PaymentRequired = { ...required, accepts: [accepted] };
    const payload = await this.httpClient.createPaymentPayload(narrowed);
    const headers = this.httpClient.encodePaymentSignatureHeader(payload);
    return { headers, payload };
  }
}
