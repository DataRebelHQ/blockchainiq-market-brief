/** Error types raised by the Blockchain IQ client. */

export class BlockchainIqError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** The server answered a non-success HTTP status that is not a 402 or 503. */
export class HttpError extends BlockchainIqError {
  readonly status: number;

  constructor(status: number, message: string) {
    super("HTTP_ERROR", message);
    this.status = status;
  }
}

/** The request exceeded the configured timeout. */
export class TimeoutError extends BlockchainIqError {
  constructor(message: string) {
    super("TIMEOUT", message);
  }
}

/**
 * The server answered 503. Blockchain IQ documents a 503 as "data missing
 * or stale" and states the caller was not charged.
 */
export class StaleDataError extends BlockchainIqError {
  constructor(message: string) {
    super("STALE_DATA", message);
  }
}

/** The 402 challenge could not be decoded or failed validation. */
export class MalformedChallengeError extends BlockchainIqError {
  constructor(message: string) {
    super("MALFORMED_CHALLENGE", message);
  }
}

/** The 402 challenge offers no supported Solana exact payment option. */
export class UnsupportedPaymentError extends BlockchainIqError {
  constructor(message: string) {
    super("UNSUPPORTED_PAYMENT", message);
  }
}

/** The challenged amount exceeds the configured per-call spend cap. */
export class SpendCapError extends BlockchainIqError {
  constructor(message: string) {
    super("SPEND_CAP", message);
  }
}

/** The challenged payTo does not match the pinned catalog payTo. */
export class PayToMismatchError extends BlockchainIqError {
  constructor(message: string) {
    super("PAYTO_MISMATCH", message);
  }
}

/** A paid resource was requested but no payment signer was configured. */
export class PaymentNotConfiguredError extends BlockchainIqError {
  constructor(message: string) {
    super("PAYMENT_NOT_CONFIGURED", message);
  }
}

/** The server rejected the payment (a second 402 after the paid retry). */
export class PaymentRejectedError extends BlockchainIqError {
  constructor(message: string) {
    super("PAYMENT_REJECTED", message);
  }
}

/** No wallet was configured in the environment. */
export class MissingWalletError extends BlockchainIqError {
  constructor(message: string) {
    super("MISSING_WALLET", message);
  }
}
