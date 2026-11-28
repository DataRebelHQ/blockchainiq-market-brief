# Blockchain IQ Market Brief — a Solana Agent Kit plugin

A [Solana Agent Kit](https://github.com/sendaifun/solana-agent-kit) plugin that
buys [Blockchain IQ](https://www.blockchainiq.co) market data **per call over
x402 on Solana** and assembles it into a structured **Market Brief** an agent
can act on: the next market-moving events, the US macro snapshot, and the
Circle stablecoin snapshot.

Built for the Blockchain IQ Happy Holidays Build Contest, **Solana Agent Kit
slot**.

> Market data and analysis, not investment advice.

## What it does

The plugin registers four Solana Agent Kit actions. Each action buys exactly
the data it returns — there are no accounts, API keys, or subscriptions.

| Action | Data bought | List price |
| --- | --- | --- |
| `BLOCKCHAINIQ_MARKET_EVENTS` | Economic & crypto calendar: US data releases, FOMC/ECB/BoJ decisions, Treasury auctions, crypto/regulatory milestones | $0.03 |
| `BLOCKCHAINIQ_MACRO_SNAPSHOT` | US macro indicators (growth, inflation, employment, rates) plus WTI, gold, silver | $0.05 |
| `BLOCKCHAINIQ_STABLECOIN_SNAPSHOT` | Circle USDC/EURC snapshot: supply, supply change, net issuance by minter class, mint/burn counts | $0.02 |
| `BLOCKCHAINIQ_MARKET_BRIEF` | All three, assembled into one brief, with the settlement transaction of each paid call | $0.10 total |

Prices are the list prices in the public catalog
(`GET https://www.blockchainiq.co/api/x402/v1`, read 2026-11-28). The amount
actually charged is always the amount in the server's own 402 challenge.

The same tools are also exposed as programmatic methods
(`agent.methods.getMarketBrief()` etc.) for non-LLM callers.

## How the payment works

Every paid call runs the x402 v2 flow explicitly, in `src/client.ts` and
`src/x402.ts`:

1. **Ask.** The client GETs the resource with no payment header.
2. **402.** The server answers `402 Payment Required` with a base64
   `PAYMENT-REQUIRED` header listing the ways to pay.
3. **Select and validate.** The client picks the Solana `exact` option and
   checks it before anything is signed: mainnet network, the real USDC mint,
   an integer atomic amount, the amount under a per-call spend cap
   (default $0.10), and `payTo` equal to the payTo published in Blockchain
   IQ's own catalog. Any mismatch aborts the call with nothing signed.
4. **Sign.** The published x402 client libraries (`@x402/fetch`,
   `@x402/svm`) build the partially signed USDC transfer transaction for
   the facilitator fee payer named in the challenge, and the payload is
   encoded into the `PAYMENT-SIGNATURE` header.
5. **Retry.** The client repeats the identical GET with that header. The
   answer is the data, plus a `PAYMENT-RESPONSE` settlement receipt whose
   `transaction` field is the on-chain signature.

Error handling is deliberate: timeouts raise `TimeoutError`; a 503 (which
Blockchain IQ documents as "data missing or stale, not charged") raises
`StaleDataError`; a malformed challenge, an unsupported payment option, an
over-cap amount, or a wrong payTo each raise their own typed error before
any signature exists; a second 402 after payment raises
`PaymentRejectedError`.

## Quick start (judges)

```bash
git clone https://github.com/DataRebelHQ/blockchainiq-market-brief.git
cd blockchainiq-market-brief
npm install
npm test            # 18 tests, fully offline: mocked x402 flow, no funds
npm run smoke:free  # live check of the FREE endpoints only (catalog + sample), $0
```

### Make one paid call

You need a Solana wallet holding a little USDC on mainnet (a few cents is
enough) — use a dedicated wallet. Copy the template and fill in **your own**
key:

```bash
cp .env.example .env
# edit .env: set SOLANA_PRIVATE_KEY to your base58 secret key
# (or SOLANA_KEYPAIR_PATH to a keypair JSON file)
set -a; source .env; set +a

npm run paid:brief
```

`npm run paid:brief` buys the catalog's `brief` resource — **$0.01**, the
cheapest paid call — and prints the data plus `settlementTransaction`, the
on-chain signature of the payment. The other single-resource commands are
`npm run paid:calendar` ($0.03), `npm run paid:stablecoins` ($0.02), and
`npm run paid:macro` ($0.05).

### Assemble the full brief

```bash
npm run market-brief   # three paid calls, $0.10 list total
```

Prints the assembled Market Brief as JSON, with one settlement entry per
paid call.

### Use it in an agent

```ts
import { Keypair } from "@solana/web3.js";
import { SolanaAgentKit, KeypairWallet, createVercelAITools } from "solana-agent-kit";
import { createBlockchainIqMarketBriefPluginAsync } from "blockchainiq-market-brief";

const agent = new SolanaAgentKit(
  new KeypairWallet(keypair, rpcUrl),
  rpcUrl,
  {},
).use(await createBlockchainIqMarketBriefPluginAsync());

const tools = createVercelAITools(agent, agent.actions);
// or call the methods directly:
const { brief, settlements } = await agent.methods.getMarketBrief();
```

`examples/agent.ts` is a runnable wiring example:
`SOLANA_PRIVATE_KEY=... npm run demo:agent` registers the plugin and lists
its actions. It makes no paid call by itself.

## Safety

- **No secrets in this repo.** The payer wallet comes only from the
  environment (`SOLANA_PRIVATE_KEY` or `SOLANA_KEYPAIR_PATH`); `.env` and
  key files are git-ignored, and the tests use throwaway generated keys.
- **Spend cap.** `BIQ_MAX_PAYMENT_ATOMIC` (default `100000` = $0.10) bounds
  every single charge; the client refuses anything above it.
- **Pinned payTo.** The client only pays the Solana payTo published in
  Blockchain IQ's catalog. A challenge naming anyone else is refused.
- **Exact amounts only.** The client signs for precisely the challenged
  amount of the `exact` option it selected — never more.

## Project layout

```
src/
  constants.ts   Catalog facts: paths, list prices, Solana network/USDC/payTo
  x402.ts        Challenge decode/validate/select + x402 SDK payment creator
  client.ts      HTTP client running the explicit 402 -> sign -> retry flow
  wallet.ts      Env-only wallet loading (base58 key or keypair file)
  brief.ts       Response shapes + the pure Market Brief assembly
  tools.ts       Programmatic tools (one per resource + the brief)
  actions.ts     Solana Agent Kit actions (zod schemas + handlers)
  plugin.ts      Plugin factory + env-built client
  cli/           paid-call.ts (one paid call) and market-brief.ts
scripts/
  smoke-free.ts  Live smoke check against the free endpoints only
examples/
  agent.ts       Solana Agent Kit wiring example
tests/           Offline vitest suite (mocked x402 flow; no network, no funds)
```

## Development

```bash
npm run typecheck
npm run build       # emits dist/
npm test
```

Node.js >= 20.18. Dependencies are the published Solana Agent Kit, x402
client libraries, and Solana kits, used under their own licences; all code
in this repository is original.

## License

MIT — see [LICENSE](LICENSE).

Entry by DataRebelHQ for the Blockchain IQ Happy Holidays Build Contest
(Solana Agent Kit slot). This repository stays public for at least 90 days
after the contest per its rules.
