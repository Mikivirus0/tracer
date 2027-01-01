# Tracefold 2.1

**Read-only wallet intelligence for a single analyst**

Tracefold accepts one public mainnet address. It collects public ledger records, compares available sources, checks published address lists and highlights activity for review. You can follow counterparties, keep case notes and export the records you loaded. The software cannot sign or broadcast a transaction.

## Get started

1. Use [Node.js](https://nodejs.org/) 22.14 or later. There are no package dependencies to install.
2. Extract the full archive. On Windows, double-click **Start Tracefold.cmd**. On another platform, run `node server.cjs` from the Tracefold directory.
3. Open [the local dashboard](http://127.0.0.1:4587/). Leave its terminal open. If the port is already in use by Tracefold, open the existing dashboard. Press Ctrl+C in its terminal to stop the server.
4. Before searching, review **Settings**. The default configuration saves recent searches and full investigation checkpoints in this browser, retrieves all available history and scans other EVM networks when you search an Ethereum-format address. Disable options as needed. External providers can see your query, IP address and time. For confidential matters, follow your organization's disclosure policy.
5. Paste **only a public address** into the search field and click **Investigate**. Never enter a private key, recovery phrase or access token. The first lookup can take longer while the server retrieves screening lists. Internet access and the local server are required.
6. Check **Sources** for partial results, discrepancies and publication dates. **New search** clears the current view. Use **Settings → Clear history** to remove saved searches. Erase saved results separately under **Investigations**.

All default lookups use public access without paid credentials. Optional free service keys and switches are described in [SOURCES.md](SOURCES.md). Copy `settings.example` to `.env` beside `server.cjs` to set them. Restart the local server after editing. Never distribute your `.env` file.

## What one address can reveal

A blockchain is a shared ledger. Each new block identifies its predecessor. A wallet signs a proposed transaction using a private key. Nodes check the signature and network rules. A miner or validator can include a valid transaction in a block. Later confirmations or a finality vote increase confidence in the recorded outcome.

[Bitcoin](https://bitcoin.org/en/how-it-works) spends earlier transaction outputs and often returns change. [Ethereum](https://ethereum.org/developers/docs/transactions/) executes account instructions that may create separate token events. On the [XRP Ledger](https://xrpl.org/docs/concepts/payment-types/partial-payments), an issued asset has an issuer and a payment can deliver a different amount from the one requested. Check the delivered amount, asset, account and destination tag. A single address may serve many customers. One person may use many addresses. A transfer alone cannot establish beneficial ownership or criminal intent.

## Coverage

The directory contains **219 mainnet configurations**. Some ledgers support both a native interface and an EVM interface. Avoid double counting balances. **Networks** shows each provider, asset scope and history capability. **Data sources** describes 34 services and datasets. Individual nodes and providers can change, and only applicable checks run for each query.

| History capability | Configurations | What to expect |
| --- | ---: | --- |
| Keyless indexed history | 128 | One or more activity endpoints. Pruning, filters, failures and page limits can leave gaps. |
| Optional free key | 13 | Ankr Advanced API can supply indexed history. Balance checks work independently. |
| Signed activity only | 1 | Aptos reports transactions signed by the address and omits incoming-only payments. |
| No built-in history | 77 | Account or balance checks. Review activity separately using a suitable explorer. |

212 configurations include some token or asset support. This count includes manual contract reads. No provider enumerates every possible token.

- **[73 EVM networks](EVM.md)** share the 20-byte `0x` format. Tracefold checks EIP-55 when the address uses mixed case. Auto-detect starts with Ethereum. The optional background sweep queries all other configured EVM networks for balances, account details and selected tokens. It also retrieves indexed holdings from LI.FI when enabled. This sends the same address to multiple providers. Open **Assets** and select a network for its history. **Check contract** reads an ERC-20 balance, an ERC-721 token owner or an ERC-1155 balance for a specified token ID.
- **[127 Cosmos SDK networks](COSMOS.md)** use chain-specific prefixes and checksum checks. Choose a network if more than one matches. Bank assets can include IBC vouchers. A RAW entry shows smallest units when precision is unknown.
- **[11 additional mainnets](ALT.md)** cover XRP Ledger, Stellar, Cardano, TON, Algorand, Tezos, Hedera, Bitcoin Cash, Litecoin, Dogecoin and Dash. XRP accepts classic r-addresses. Compare both validated ledger heights under **Sources**. **Assets** separates negative trust line balances. The XRP balance includes reserves.
- **[Eight further networks](SOURCES.md)** cover Bitcoin, Solana, TRON, NEAR, Aptos, Sui, Polkadot and Kusama. NEAR accepts named .near accounts. Select Aptos or Sui explicitly when prompted for a 32-byte public address. A private key can look identical. Polkadot and Kusama read Asset Hub using the respective mainnet SS58 formats.

## Retrieve all available history

The first response opens the dashboard. Tracefold then follows every available continuation for the selected network automatically, including token transfer streams where supported. It has no fixed record or page ceiling. The 15-row transaction table controls presentation only. **Coverage** shows the retrieval status, time range, duplicates, known gaps and latest 50 page summaries. Every page summary is included in the investigation JSON.

- **Retrieving history** means older pages are still being requested. Keep this tab and the local server open. Watchlist polling is separate and checks the newest page only. EVM background scans collect balances. Select a network to retrieve its transaction history.
- **Pause** stops the current job. **Retrieve all** continues from the last accepted marker. **Load one page** allows single steps while paused. A new address search stops the previous retrieval.
- **Investigations** restores saved selected-chain pages without re-querying a provider. Choose **Open**, then **Retrieve all**. Archived pages retain their original source dates. Run a new search to collect more recent activity. Each new search starts a separate investigation. The cross-network portfolio and additional manual token reads remain session-only unless exported.
- **End of provider history** means the index returned no next marker and the loader detected no history gap. Index pruning, unsupported events, missing token accounts or indexer errors can still hide activity. **Limited coverage** means the available records have known gaps. **Balances only** means there is no integrated history endpoint.
- Requests are paced. Selected transient failures retry after 6 and 20 seconds. Rate limits can pause retrieval. Repeated continuation markers halt pagination. Missing streams and decoding gaps stay visible in the report. If a marker expires or one stream is unavailable, wait for provider recovery and start a fresh search. Verify against an independent index where necessary.

[XRPL account_tx](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_tx) requests up to 200 transactions per page and pins the validated ledger range. TRON retrieves independent TRX and TRC-20 pages. Network, provider, credentials and the address determine what is available. Separate events can share one hash. Identical events without log indexes may be indistinguishable across page boundaries.

By default, **Settings → Save investigation checkpoints locally** stores selected network pages in the browser’s IndexedDB. The list of recent searches is a different setting. Disabling automatic checkpoints affects subsequent writes. To remove existing records, erase them from **Investigations** or use **Erase local workspace**. Closing a tab stops network requests. Browser data clearing, storage eviction or private browsing can remove local archives. Export needed records to your approved repository.

Long retrievals can take hours. Each loaded investigation uses browser memory. Storage failures leave unsaved pages in memory only. Large archives, path searches, exports or very active wallets can exceed workstation limits. For continuous indexing and operational use, deploy a managed data store, schedulers and authorized indexers with documented retention and coverage.

## Financial intelligence workflow

1. Open **Financial intel**. Select an asset by contract or issuer. Check gross received, gross sent, net, monthly activity, active days, failed transactions, counterparties, largest transfers, payment tags and unresolved rows. Exact amounts are retained in JSON. Amounts reflect each adapter's semantics, including net changes on some networks. Historical fiat values and ownership attribution require separate evidence.
2. Use **Transactions** to filter by UTC dates, amount, direction, token, hash, address or payment tag. Choose **Export → Filtered CSV** for the entire matching result or **Transactions CSV** for all loaded rows. Amount filters use displayed asset units. Select one asset before comparing amounts. The asset charts and local rule examples cover all loaded records independently of these table filters.
3. For an internal address list, open **Agency list**. Choose one network, enter one public address per line and optionally append ` | case reference`. Saving replaces the list for the selected network. Entries are syntax-checked and matched locally with the current subject and confirmed resolved transfer peers. Labels can appear in exports. Only use authorized case identifiers. Recheck addresses and network assignments independently.
4. Investigate a second address on the same network. On **Financial intel**, choose **Compare wallets → Choose investigation** to identify direct transfers and shared counterparties. The comparison uses loaded records only. Ambiguous spends, unconfirmed rows and uncertain token identities can be excluded. A public service may appear in many unrelated wallets.
5. Choose **Find paths** in the comparison. This reads the two investigations and the latest saved history for each other address on that network. It looks for one earliest-arriving sequence of confirmed payments per asset in each direction, in strictly increasing time order. Open each hash to verify the transfer. A path establishes an ordering of observed events. It cannot demonstrate that the same funds traveled along the path, prove ownership or establish wrongdoing. Swaps, bridges, mixing, exchange-internal transfers and off-chain records are outside this method.
6. Review the financial activity examples separately from screening priority. Fan-in and fan-out flag at least five different resolved peers in an hour. Return-payment examples match an outgoing payment to a recent incoming one from the same peer within 24 hours and 5% of its amount. Routine operations can trigger these rules.
7. Export the comparison separately if it is relevant. **Investigation JSON** includes retrieved normalized transactions, financial summaries, page metadata, local matches and scope warnings. It excludes private case notes. Save case notes separately or print the report. Save the SHA-256 checksum to a separate trusted location. In PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath 'path-to-export.json'` and compare the result with the preserved digest. A checksum only verifies the exported bytes. It cannot certify a provider, authenticate an analyst or replace a chain of custody.


## Review and preserve a result

- **Overview** shows the selected chain's native balance. Received and sent amounts cover confirmed native records in the loaded window. USD estimates use the latest available price at retrieval. Select a counterparty to review related records or investigate its address.
- **Transactions** lists native records and individual token events. One hash may appear on several rows. Filter by direction, asset, address or hash. Older pages load automatically by default. Open a row for the explorer link, timestamp, fees, operation and available tags. Amounts can describe net changes or delivered payments, depending on the network.
- **Findings** distinguishes direct matches, counterparty matches and local activity rules. Check the original source and precise network. List matching uses the address and resolved peers of loaded positive confirmed transfers, with coverage varying by feed and format. Unsolicited tokens, names and labels can mislead. Missing findings cannot establish safety.
- **Save case** stores a summary and editable notes. **Export** creates a JSON snapshot, a transaction CSV or a printable view with matching notes. Choose Save as PDF in the browser's print dialog. Wait for the network scan to finish before exporting a complete snapshot of the loaded results. Treat long identifiers and amounts as text when importing CSV into a spreadsheet to avoid rounding. Preserve source attribution.
- **Watch** bookmarks a wallet. **Watchlist → Check now** requests a new snapshot. Automatic checks are off initially. Enable them to check the selected networks every 15 minutes while the tab and local server remain open. Keep one tab open. Browser sleep can delay checks. The monitor compares the latest activity, balance and finding labels and can miss intermediate events.
- **Settings** controls local history, which holds up to 50 recent searches. Cases, notes, alerts and preferences live in this browser profile and origin. Changing ports or profiles can make them unavailable. Export evidence before clearing local data.

## Triage rules

| Priority shown | Interpretation |
| --- | --- |
| Priority | A direct OFAC identifier matched the configured asset. Verify the official record. |
| Elevated | An external screening lead or peer match calls for review. |
| Review | A local activity rule fired without an external match. |
| Limited | No observed findings and insufficient screening or activity records. |
| Routine | No observed flags in the returned records. Inspect source gaps separately. |

Rapid forwarding flags an incoming payment followed within one hour by an outgoing amount within 20% of the first, involving different resolved peers. Concentration requires at least five outgoing transfers with resolved peers and at least 55% of native outflow value directed to one resolved peer. These are uncalibrated review thresholds. Exchange settlement, treasury transfers and change can produce similar patterns. Timing and amount alone cannot link the funds.

## Testing and deployment

Run `node --test tests/*.test.cjs` in this folder for offline tests. For a manual check, enter a known public address, compare the returned ledger or block with its explorer, open a transaction, load another page if available and export both data formats. Inspect **Sources** for unavailable, partial or outdated responses.

This release is for a single trusted workstation. It listens on IPv4 loopback only. Keep the port private. Local storage has no application-level encryption. This build has no multi-user permissions, tamper-evident audit log, server-side scheduler or availability guarantee.

Before distributing a commercial product or data to customers, complete the [provider rights and attribution review](SOURCES.md), clear branding, validate the rules on representative cases and perform security and load testing. Add access controls, audit logging, data retention policies and suitable service agreements for an institutional deployment. No endorsement or compliance certification is claimed. Bundled notices cover Inter, Lucide and other third-party material.
