import { BLOCKCHAIN_IQ_BASE_URL, FREE_PATHS, RESOURCES } from "./constants.js";
import {
  BlockchainIqError,
  HttpError,
  PaymentNotConfiguredError,
  PaymentRejectedError,
  StaleDataError,
  TimeoutError,
} from "./errors.js";
import {
  decodeSettlementHeader,
  extractPaymentRequired,
  selectSolanaPayment,
  type PaymentHeaderCreator,
} from "./x402.js";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface BlockchainIqClientOptions {
  baseUrl?: string;
  fetchFn?: FetchFn;
  /** When set, paid resources are bought through this payment creator. */
  payment?: PaymentHeaderCreator;
  /** Per-request timeout in milliseconds. Default 15000. */
  timeoutMs?: number;
  /** Per-call spend cap in USDC atomic units. Default 100000 ($0.10). */
  maxPaymentAtomic?: bigint;
  /** Pinned payTo override. Defaults to the catalog's Solana payTo. */
  expectedPayTo?: string;
}

export interface PaidResult<T> {
  data: T;
  /** Atomic amount the server challenged for, as a decimal string. */
  amountAtomic: string;
  /** Settlement receipt decoded from PAYMENT-RESPONSE, when present. */
  settlement: Record<string, unknown> | null;
  /** On-chain transaction signature from the settlement, when present. */
  transaction: string | null;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_PAYMENT_ATOMIC = 100_000n; // $0.10

/**
 * Client for the Blockchain IQ x402 API.
 *
 * Paid resources follow the x402 v2 flow explicitly:
 *   unpaid GET -> 402 + PAYMENT-REQUIRED -> select and validate the Solana
 *   exact option (network, asset, amount cap, pinned payTo) -> build the
 *   signed PAYMENT-SIGNATURE header via the configured payment creator ->
 *   retry the identical GET -> return the data and the settlement receipt.
 *
 * Without a configured payment creator the client is read-only: free
 * resources work and paid resources fail with PaymentNotConfiguredError
 * before anything is signed.
 */
export class BlockchainIqClient {
  private readonly baseUrl: string;
  private readonly fetchFn: FetchFn;
  private readonly payment?: PaymentHeaderCreator;
  private readonly timeoutMs: number;
  private readonly maxPaymentAtomic: bigint;
  private readonly expectedPayTo?: string;

  constructor(options: BlockchainIqClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? BLOCKCHAIN_IQ_BASE_URL).replace(/\/$/, "");
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.payment = options.payment;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxPaymentAtomic = options.maxPaymentAtomic ?? DEFAULT_MAX_PAYMENT_ATOMIC;
    this.expectedPayTo = options.expectedPayTo;
  }

  private async request(path: string, headers: Record<string, string> = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchFn(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: { accept: "application/json", ...headers },
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new TimeoutError(`GET ${path} timed out after ${this.timeoutMs}ms.`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  private static async parseJson(response: Response, path: string): Promise<unknown> {
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new BlockchainIqError(
        "BAD_RESPONSE",
        `GET ${path} returned a non-JSON body (HTTP ${response.status}).`,
      );
    }
  }

  /** GET a free resource (catalog, sample). Never pays. */
  async getFree<T = unknown>(path: string): Promise<T> {
    const response = await this.request(path);
    if (response.status === 503) {
      throw new StaleDataError(`GET ${path}: data missing or stale (503), not charged.`);
    }
    if (!response.ok) {
      throw new HttpError(response.status, `GET ${path} failed with HTTP ${response.status}.`);
    }
    return (await BlockchainIqClient.parseJson(response, path)) as T;
  }

  getCatalog<T = unknown>(): Promise<T> {
    return this.getFree<T>(FREE_PATHS.catalog);
  }

  getSample<T = unknown>(): Promise<T> {
    return this.getFree<T>(FREE_PATHS.sample);
  }

  /** GET a paid resource, completing the x402 payment flow when challenged. */
  async getPaid<T = unknown>(path: string): Promise<PaidResult<T>> {
    const first = await this.request(path);
    if (first.status === 200) {
      // Some resources are temporarily free (the catalog flags promotions);
      // a 200 on the unpaid call means nothing was charged.
      return {
        data: (await BlockchainIqClient.parseJson(first, path)) as T,
        amountAtomic: "0",
        settlement: null,
        transaction: null,
      };
    }
    if (first.status === 503) {
      throw new StaleDataError(
        `GET ${path}: data missing or stale (503). Per the catalog, you were not charged.`,
      );
    }
    if (first.status !== 402) {
      throw new HttpError(first.status, `GET ${path} failed with HTTP ${first.status}.`);
    }

    const bodyText = await first.text();
    const required = extractPaymentRequired(
      (name) => first.headers.get(name),
      bodyText,
    );
    const { accepted } = selectSolanaPayment(required, {
      maxAmountAtomic: this.maxPaymentAtomic,
      expectedPayTo: this.expectedPayTo,
    });

    if (!this.payment) {
      throw new PaymentNotConfiguredError(
        `GET ${path} costs ${accepted.amount} atomic USDC units, but no payment signer is configured. Set up a wallet (see .env.example) to buy paid resources.`,
      );
    }

    const created = await this.payment.createPayment(required, accepted);
    const second = await this.request(path, created.headers);

    if (second.status === 503) {
      throw new StaleDataError(
        `GET ${path}: data missing or stale (503) after the payment retry. Per the catalog, a 503 is not charged.`,
      );
    }
    if (second.status === 402) {
      const retryBody = await second.text().catch(() => "");
      throw new PaymentRejectedError(
        `GET ${path}: the server answered 402 again after payment. Body: ${retryBody.slice(0, 200)}`,
      );
    }
    if (!second.ok) {
      throw new HttpError(
        second.status,
        `GET ${path} failed with HTTP ${second.status} after payment.`,
      );
    }

    const settlement = decodeSettlementHeader((name) => second.headers.get(name));
    const transaction =
      settlement && typeof settlement.transaction === "string" ? settlement.transaction : null;
    return {
      data: (await BlockchainIqClient.parseJson(second, path)) as T,
      amountAtomic: accepted.amount,
      settlement,
      transaction,
    };
  }

  getCalendar<T = unknown>(): Promise<PaidResult<T>> {
    return this.getPaid<T>(RESOURCES.calendar.path);
  }

  getMacro<T = unknown>(): Promise<PaidResult<T>> {
    return this.getPaid<T>(RESOURCES.macro.path);
  }

  getStablecoins<T = unknown>(): Promise<PaidResult<T>> {
    return this.getPaid<T>(RESOURCES.stablecoins.path);
  }

  getBriefResource<T = unknown>(): Promise<PaidResult<T>> {
    return this.getPaid<T>(RESOURCES.brief.path);
  }
}
