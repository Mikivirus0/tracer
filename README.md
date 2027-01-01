<div align="center">

<img src="public/mark.svg" width="72" alt="Tracefold logo">

# Tracefold

**Investigate a public wallet address, trace payments and check the evidence behind every result.**

[Download v2.1.0](https://github.com/Mikivirus0/tracefold/releases/tag/v2.1.0) · [Quick start](#quick-start) · [Analyst guide](GUIDE.md) · [Data sources](SOURCES.md) · [Screenshots](#screenshots)

</div>

Tracefold runs on your workstation. Enter one public address to explore transfers, token balances, counterparties and screening results in a single dashboard. Start reading the first page while older records load. Pause, close the browser and resume from a saved checkpoint.

**219 mainnet configurations** · **34 listed services and datasets** · **No runtime package installation** · **Read-only**

[![Tracefold wallet overview showing Ethereum inflows, source warnings, a pause point and a counterparty graph](docs/images/overview.png)](docs/images/overview.png)

*Live example using the public [EthDev contract on Ethereum](https://etherscan.io/address/0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe). The example stops after seven pages. Counts and balances change over time. Inclusion illustrates the interface and implies no adverse finding or affiliation.*

## Quick start

You need [Node.js](https://nodejs.org/) **22.14 or later**, a modern browser and internet access for live lookups. No wallet connection or API key is required for default searches.

**Windows** — Download [Tracefold-v2.1.0.zip](https://github.com/Mikivirus0/tracefold/releases/download/v2.1.0/Tracefold-v2.1.0.zip), extract the entire folder, then double-click **Start Tracefold.cmd**. Keep the console open.

**Git on Windows, macOS or Linux**

```sh
git clone https://github.com/Mikivirus0/tracefold.git
cd tracefold
node --version
node server.cjs
```

Open **[http://127.0.0.1:4587](http://127.0.0.1:4587/)**. Press **Ctrl+C** in the terminal to stop. Start the server again from the same directory to return. The server supplies the network directory and handles requests, so opening the HTML file directly is insufficient.

> [!IMPORTANT]
> Use public addresses only. Never paste a seed phrase or private key. Live providers can see your address query, IP and timing. By default, EVM lookups query multiple providers and the browser keeps unencrypted history and checkpoints. Review **Settings** before a sensitive lookup. Keep the server on loopback.

## Your first investigation

1. **Choose an address.** Paste the public example below and select **Investigate**. Auto-detect opens Ethereum for a 20-byte hex address. If several networks share a format, confirm the intended one.
2. **Read the scope.** Open **Coverage** for the retrieved dates, page count, overlaps and source warnings. Pause when you have enough data, or keep the tab open to follow available pages. Use **Investigations** to reopen a checkpoint.
3. **Explain the numbers.** Compare **Transactions** with **Financial intel**. A single transaction can emit many token events. Select a contract or issuer before comparing amounts.
4. **Check the underlying record.** Select a transfer to inspect the hash, method, fees and explorer link. Open a counterparty to review related records or investigate the address.
5. **Preserve your review.** Export all rows or a filtered CSV, print your report, or save investigation JSON and its separate SHA-256 checksum. Keep reports and case notes outside the project folder.

```text
0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe
```

## What you can investigate

| Question | Where to look |
| --- | --- |
| Where did value move? | **Overview** ranks incoming and outgoing native transfers. **Transactions** filters by date, amount, direction, address, hash, asset and payment tag. |
| Which assets were involved? | **Assets** shows available balances and token identifiers. Read a specified ERC-20, ERC-721 or ERC-1155 contract. **Financial intel** separates monthly inflows, outflows and net movements by asset. |
| Do two wallets interact? | **Compare wallets** identifies direct transfers and common peers on the same network. **Find paths** searches saved histories for time-ordered transfers of the same asset. Each step links to its evidence when available. |
| What deserves review? | **Findings** separates published identifiers, counterparty matches and activity rules. **Agency list** checks your own network-specific addresses locally. **Sources** exposes partial and unavailable checks. |
| What changed since the last review? | **Watchlist** compares snapshots and displays alerts. Optional 15-minute checks run while the dashboard and server are open. **Case files** keeps analyst notes in this browser. |

A path shows a sequence of transfers. It cannot establish that the same funds moved, that two addresses share an owner or that a crime occurred. A missing match cannot certify a wallet as safe. See [rule thresholds and interpretation](GUIDE.md#triage-rules).

## Network coverage

Tracefold includes [73 EVM configurations](EVM.md), [127 Cosmos SDK configurations](COSMOS.md) and [19 others](SOURCES.md#other-ledger-and-balance-providers), including Bitcoin, Solana, TRON and [XRP Ledger](ALT.md). Some ledgers expose both native and EVM interfaces. Avoid double counting their assets.

| History access | Configurations |
| --- | ---: |
| Indexed activity without a key | 128 |
| Indexed activity with an optional free Ankr key | 13 |
| Signed transactions only on Aptos | 1 |
| Account or balance checks without a history index | 77 |

The **Networks** directory shows provider and token support per network. The EVM sweep checks balances. Open an individual network for its history. The reader follows available page markers without a fixed total row ceiling. Provider retention, rate limits, unsupported events, browser memory and available disk space still matter.

## Screenshots

In this public example, **700 activity rows represented 688 distinct transaction hashes**. The dashboard also reported missing precision for some token amounts. Those distinctions matter when you reconcile a report against an explorer.

| Financial intelligence | Balances across networks |
| --- | --- |
| [![Unique transaction counts, active days and monthly financial activity](docs/images/analysis.png)](docs/images/analysis.png) | [![Network balances and source status](docs/images/balances.png)](docs/images/balances.png) |

[View the network directory at full resolution](docs/images/network-directory.png). Screenshots use publicly observable activity. Powered by [Routescan.io APIs](https://routescan.io/), [GoPlus Security](https://gopluslabs.io/) and [LI.FI](https://li.fi/). See [source credits and usage limits](SOURCES.md).

## Local analysis speed

The included benchmark generates new synthetic activity in memory. It checks the number of transactions and peers, plus incoming, outgoing and net totals across three assets.

| Movement rows | Unique transaction hashes | Median | Range |
| ---: | ---: | ---: | ---: |
| 10,000 | 5,000 | 55.8 ms | 52.2–66.7 ms |
| 100,000 | 50,000 | 536.5 ms | 524.1–543.3 ms |

Measured on one workstation with Node.js v25.2.1, one warm-up and five timed runs per size. **Only the local analysis function is timed.** Data generation, remote calls, retrieval, browser rendering and exports are excluded. Live lookup times depend on providers. Reproduce the measurement with `node scripts/benchmark.cjs`.

## Optional configuration

Copy `settings.example` to `.env` beside `server.cjs`, uncomment the settings you need and restart. Environment variables also work. Keep credentials out of commits and screenshots.

| Setting | Purpose |
| --- | --- |
| `ANKR_API_KEY` · `TRONGRID_API_KEY` | Optional provider access. See [free service setup](SOURCES.md) for quotas and availability. |
| `LIFI_ENABLED` · `ROUTESCAN_ENABLED` | Set either to `false` to disable that EVM integration. |
| `CRYPTOLABEL_ENABLED` · `GOPLUS_ENABLED` | Set either to `false` to disable the respective external check. |
| `BTC_ESPLORA_URL` · `SOLANA_RPC_URL` | Supply a trusted compatible endpoint for the corresponding network. |
| `TRACEFOLD_PORT` | Pick another local port from 1024 through 65535. Browser storage is tied to the origin, including the port. |

## Test and troubleshoot

```sh
node --test tests/*.test.cjs
node scripts/benchmark.cjs
```

- **The page won't open.** Confirm the Node version, check the terminal for port conflicts and use the exact local URL it prints.
- **A check is partial.** Open **Sources** and **Coverage**. Wait for a provider's rate limit to reset before retrying. An unavailable balance is different from zero.
- **An investigation is missing.** Return to the same browser profile, host and port. Checkpoints and recent searches have separate settings. Clearing browser data can remove both.

Read the [analyst guide](GUIDE.md), [source directory](SOURCES.md), [privacy and security guidance](SECURITY.md) and [contribution guide](CONTRIBUTING.md). Tracefold is designed for a single trusted workstation. Institutional use requires appropriate access controls, evidence retention, security review and provider agreements.

## Rights and attribution

The repository is public for review. No open-source license is granted for the original project code in this release. Third-party components retain their own [license notices](notices/). External services have separate terms for access, storage and redistribution.
