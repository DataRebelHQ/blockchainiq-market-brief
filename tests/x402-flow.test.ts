import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import type { PaymentRequired } from "@x402/fetch";
import { BlockchainIqClient, type FetchFn } from "../src/client.js";
import { SOLANA_NETWORK, SOLANA_USDC_MINT } from "../src/constants.js";
import {
  MalformedChallengeError,
  PaymentNotConfiguredError,
  PaymentRejectedError,
  PayToMismatchError,
  SpendCapError,
  StaleDataError,
  TimeoutError,
  UnsupportedPaymentError,
} from "../src/errors.js";
import { encodeBase64Json, type PaymentHeaderCreator } from "../src/x402.js";

// Throwaway mock addresses, generated fresh for each run. Never real funds.
const mockPayTo = Keypair.generate().publicKey.toBase58();
const mockFeePayer = Keypair.generate().publicKey.toBase58();

function solanaAccept(amount = "30000", payTo = mockPayTo) {
  return {
    scheme: "exact",
    network: SOLANA_NETWORK,
    asset: SOLANA_USDC_MINT,
    amount,
    payTo,
    maxTimeoutSeconds: 60,
    extra: { feePayer: mockFeePayer },
  };
}

function challenge(accepts: unknown[]): PaymentRequired {
  return {
    x402Version: 2,
    resource: { url: "https://www.blockchainiq.co/api/x402/v1/calendar" },
    accepts,
  } as PaymentRequired;
}

function response402(required: PaymentRequired): Response {
  return new Response(JSON.stringify(required), {
    status: 402,
    headers: {
      "content-type": "application/json",
      "PAYMENT-REQUIRED": encodeBase64Json(required),
    },
  });
}

function response200(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "PAYMENT-RESPONSE": encodeBase64Json({
        success: true,
        transaction: "mockSettlementSignature1111111111111111111111",
        network: SOLANA_NETWORK,
        payer: "mockPayer",
      }),
    },
  });
}

function mockCreator() {
  const createPayment = vi.fn(async () => ({
    headers: { "PAYMENT-SIGNATURE": encodeBase64Json({ mock: true }) },
    payload: { x402Version: 2, payload: { transaction: "mock" } } as never,
  }));
  return { createPayment } satisfies PaymentHeaderCreator;
}

describe("x402 payment flow (mocked, no network, no funds)", () => {
  it("completes 402 -> sign -> retry -> data and surfaces the settlement", async () => {
    const required = challenge([
      {
        scheme: "exact",
        network: "eip155:8453",
        asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
        amount: "30000",
        payTo: "0x0000000000000000000000000000000000000001",
        maxTimeoutSeconds: 60,
        extra: {},
      },
      solanaAccept(),
    ]);
    const fetchFn = vi
      .fn<FetchFn>()
      .mockResolvedValueOnce(response402(required))
      .mockResolvedValueOnce(response200({ data: [{ id: "evt-1" }] }));
    const payment = mockCreator();
    const client = new BlockchainIqClient({
      fetchFn,
      payment,
      expectedPayTo: mockPayTo,
    });

    const result = await client.getCalendar();

    expect(fetchFn).toHaveBeenCalledTimes(2);
    const retryInit = fetchFn.mock.calls[1][1] as RequestInit;
    expect((retryInit.headers as Record<string, string>)["PAYMENT-SIGNATURE"]).toBeTruthy();
    // The payment creator must have been given ONLY the Solana option.
    const acceptedArg = payment.createPayment.mock.calls[0][1] as { network: string };
    expect(acceptedArg.network).toBe(SOLANA_NETWORK);
    expect(result.amountAtomic).toBe("30000");
    expect(result.transaction).toBe("mockSettlementSignature1111111111111111111111");
    expect(result.data).toEqual({ data: [{ id: "evt-1" }] });
  });

  it("returns data without paying when the unpaid call answers 200 (promotion)", async () => {
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(response200({ data: [] }));
    const payment = mockCreator();
    const client = new BlockchainIqClient({ fetchFn, payment, expectedPayTo: mockPayTo });
    const result = await client.getBriefResource();
    expect(result.amountAtomic).toBe("0");
    expect(payment.createPayment).not.toHaveBeenCalled();
  });

  it("rejects a malformed challenge before signing", async () => {
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(
      new Response("{}", {
        status: 402,
        headers: { "PAYMENT-REQUIRED": Buffer.from("not json").toString("base64") },
      }),
    );
    const payment = mockCreator();
    const client = new BlockchainIqClient({ fetchFn, payment, expectedPayTo: mockPayTo });
    await expect(client.getCalendar()).rejects.toBeInstanceOf(MalformedChallengeError);
    expect(payment.createPayment).not.toHaveBeenCalled();
  });

  it("rejects a challenge with no Solana exact option", async () => {
    const required = challenge([
      {
        scheme: "exact",
        network: "eip155:8453",
        asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
        amount: "30000",
        payTo: "0x0000000000000000000000000000000000000001",
        maxTimeoutSeconds: 60,
        extra: {},
      },
    ]);
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(response402(required));
    const client = new BlockchainIqClient({
      fetchFn,
      payment: mockCreator(),
      expectedPayTo: mockPayTo,
    });
    await expect(client.getCalendar()).rejects.toBeInstanceOf(UnsupportedPaymentError);
  });

  it("enforces the spend cap before signing", async () => {
    const required = challenge([solanaAccept("200000")]);
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(response402(required));
    const payment = mockCreator();
    const client = new BlockchainIqClient({
      fetchFn,
      payment,
      expectedPayTo: mockPayTo,
      maxPaymentAtomic: 100_000n,
    });
    await expect(client.getCalendar()).rejects.toBeInstanceOf(SpendCapError);
    expect(payment.createPayment).not.toHaveBeenCalled();
  });

  it("refuses a payTo that differs from the pinned catalog payTo", async () => {
    const required = challenge([solanaAccept("30000", Keypair.generate().publicKey.toBase58())]);
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(response402(required));
    const payment = mockCreator();
    const client = new BlockchainIqClient({ fetchFn, payment, expectedPayTo: mockPayTo });
    await expect(client.getCalendar()).rejects.toBeInstanceOf(PayToMismatchError);
    expect(payment.createPayment).not.toHaveBeenCalled();
  });

  it("fails clearly when no payment signer is configured", async () => {
    const required = challenge([solanaAccept()]);
    const fetchFn = vi.fn<FetchFn>().mockResolvedValue(response402(required));
    const client = new BlockchainIqClient({ fetchFn, expectedPayTo: mockPayTo });
    await expect(client.getCalendar()).rejects.toBeInstanceOf(PaymentNotConfiguredError);
  });

  it("maps a 503 to StaleDataError and never pays", async () => {
    const fetchFn = vi
      .fn<FetchFn>()
      .mockResolvedValue(new Response("stale", { status: 503 }));
    const payment = mockCreator();
    const client = new BlockchainIqClient({ fetchFn, payment, expectedPayTo: mockPayTo });
    await expect(client.getStablecoins()).rejects.toBeInstanceOf(StaleDataError);
    expect(payment.createPayment).not.toHaveBeenCalled();
  });

  it("maps an abort to TimeoutError", async () => {
    const abort = new Error("The operation was aborted");
    abort.name = "AbortError";
    const fetchFn = vi.fn<FetchFn>().mockRejectedValue(abort);
    const client = new BlockchainIqClient({ fetchFn, timeoutMs: 5 });
    await expect(client.getCatalog()).rejects.toBeInstanceOf(TimeoutError);
  });

  it("surfaces a second 402 as PaymentRejectedError", async () => {
    const required = challenge([solanaAccept()]);
    const fetchFn = vi
      .fn<FetchFn>()
      .mockResolvedValueOnce(response402(required))
      .mockResolvedValueOnce(response402(required));
    const client = new BlockchainIqClient({
      fetchFn,
      payment: mockCreator(),
      expectedPayTo: mockPayTo,
    });
    await expect(client.getCalendar()).rejects.toBeInstanceOf(PaymentRejectedError);
  });
});
