# Additional mainnet connectors

These 11 connectors accept one public address and require no API keys. Each requests a balance, a history page and supported asset data. The network operator can see the requested address and the origin of the request. Obtain approval for external queries before using confidential case data.

| Network | Address accepted | Public data source and scope |
| --- | --- | --- |
| Litecoin | L, M or ltc1 | [BlockCypher](https://www.blockcypher.com/dev/bitcoin/) supplies confirmed balance, activity totals, pending counts and full transactions. |
| Dogecoin | Mainnet Base58Check, including P2SH | [BlockCypher](https://www.blockcypher.com/dev/bitcoin/) uses the same address endpoint as Litecoin. |
| Dash | Mainnet Base58Check, including P2SH | [BlockCypher](https://www.blockcypher.com/dev/bitcoin/) supplies transparent transaction activity. |
| Bitcoin Cash | Standard 160-bit CashAddr with or without the bitcoincash prefix | [Blockchain.com Haskoin](https://github.com/jprupp/haskoin-store/blob/master/docs/api.md) supplies confirmed BCH, transaction counts, UTXO counts and detailed transaction history. |
| Cardano | Mainnet addr1 base and enterprise addresses | [Koios](https://api.koios.rest/) supplies ADA, up to 100 native assets and paginated payment-address history. Stake addresses, Byron addresses and other payment addresses under the same stake credential are outside scope. |
| XRP Ledger | Classic r-address | [XRPL Cluster and Honeycluster](https://xrpl.org/docs/tutorials/public-servers) provide validated XRP balances. The more current source supplies [transaction history](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_tx) and [trust lines](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_lines). |
| Stellar | G-account | [Horizon](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/accounts) supplies XLM, issued balances and payment operations. One transaction can contain multiple operations. Contract and multiplexed addresses are outside scope. |
| Tezos | tz1 through tz4 and KT1 | [Powered by TzKT API](https://tzkt.io/). The [API](https://api.tzkt.io/) supplies XTZ, up to 100 token balances, transaction operations and baker fees. |
| Algorand | 58-character checksummed address | [Nodely / AlgoNode](https://dev.algorand.co/resources/nodely/) supplies ALGO, up to 100 nonzero asset entries, top-level payments and asset transfers. Four asset metadata lookups per page limit API load. Inner application calls and closing amounts are excluded. |
| Hedera | Dotted mainnet account ID in the form 0.0.N | [Hedera Mirror Node](https://docs.hedera.com/reference/rest-api/accounts) supplies HBAR, up to 100 token relationships and transaction records. The net change includes fees and rewards. Historical token quantities require decimal metadata. No peer is inferred from a transfer list. |
| TON | Mainnet friendly or raw workchain 0 and −1 address | [TON Center v3](https://docs.ton.org/api/v3/blockchain-data/get-transactions) supplies TON, up to 100 jetton wallets and account transaction history. Net changes include storage and execution costs. Each row covers one account in a message trace. |

## Verifying an XRP finding

1. Compare both source rows. Each records the XRP balance, validated ledger index and ledger close time when available. The connector selects the highest validated ledger index. A successful request can still return old data.
2. The connector flags a source when its ledger closed over two minutes ago, its timestamp is missing, it trails by more than five ledgers, or its balance differs from the selected result. These are application review thresholds. If balances disagree at the same ledger, both sources are flagged. Check an independent node before relying on a discrepancy.
3. Use the hash to open a payment. The displayed value comes from [delivered_amount](https://xrpl.org/docs/concepts/payment-types/partial-payments). For a routed payment the sender may spend a different asset. Unknown amounts stay blank. Source and destination tags are preserved when supplied.
4. Issued holdings include positive balances from up to three pages of 200 trust lines. The connector keeps liabilities separate in the issuedObligations field. A trust line alone does not show an executed payment. The XRP balance includes reserves.

## Interpreting coverage

- BlockCypher requests 20 transactions per page and may return more. Its block-height cursor can miss activity in the same block at page boundaries. Bitcoin Cash and Cardano request 20 records per page using an offset, which can drift as new transactions arrive.
- XRP requests 200 records per page. Successive pages follow the provider's marker within the same validated ledger range. The ledger bounds show the available archive window. The oldest and newest ledger fields identify actual records on each page. The provider can return fewer than 200 rows while older records remain.
- For XRP, follow every nextCursor from the initial page. A validated response with no marker signals the end of the available archive. Report full coverage only when all pages succeeded without missing records, duplicates, changed bounds or stalled markers. A failed request can also produce an empty cursor. Check historyStatus, historyComplete and historyCoverage on every page. A new lookup refreshes the upper ledger bound.
- Stellar and Tezos request up to 30 records per page. Algorand, Hedera and TON request up to 25. Native and token activity may appear in separate tables. Pages cover the selected address and available index history. Empty or partial results cannot rule out other transactions.
- UTXO amounts are net changes at the address. Whole-transaction fees can include other inputs. A unique opposite address can still be change. Cardano output changes also reflect deposits or withdrawals. The connector withholds a peer when several addresses could explain a payment.
- Values that exceed safe integer precision are omitted unless the provider supplied exact strings. Missing decimals leave token quantities unknown. Asset names and symbols are untrusted metadata. Check the mint, issuer or policy before using a label.
- Unsigned public responses are third-party observations. Before any commercial deployment, review [BlockCypher limits](https://www.blockcypher.com/pricing), [Koios tiers](https://koios.rest/tiers.html), provider attribution rules, usage rights, monitoring volume and service availability. No commercial redistribution rights or uptime commitment are bundled.

Run the offline connector checks with **node --test tests/alt.test.cjs** from the application directory. They use synthetic responses and public address examples. No customer case data is required.
