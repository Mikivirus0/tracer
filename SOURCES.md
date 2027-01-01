# Tracefold data sources and release review

Tracefold v2 has **219 network configurations** across [73 EVM networks](EVM.md), [127 Cosmos SDK networks](COSMOS.md) and 19 others. The latter include [11 additional mainnets](ALT.md) and eight networks covered below. Some ledgers expose multiple interfaces. Avoid counting the same holdings twice. Coverage and availability vary by network.

## Internal pilot

Remote providers can see the address, network, requesting IP and query time. **A full EVM scan sends the address to all listed EVM RPC endpoints** and, when enabled, LI.FI. Opt out of cross-network scanning in Settings before a sensitive search. Selected network queries still contact external services. Market requests omit the address.

Check each source’s status, retrieval time and coverage before drawing conclusions. Unavailable checks leave a gap. A match on a peer, a reported label or an unsolicited token transfer cannot establish ownership or criminal intent. Verify the exact address, network, transaction and original record.

### Locally matched datasets

Tracefold downloads these datasets in full and checks the address and eligible peers from loaded transactions locally. These publishers receive no wallet queries.

| Source | Tracefold coverage | Interpretation |
|---|---|---|
| [US Treasury OFAC](https://ofac.treasury.gov/sanctions-list-service) | Digital currency identifiers in the SDN XML file, with party, program and record links. | Other OFAC lists and ownership relationships fall outside this check. |
| [UK Sanctions List](https://www.gov.uk/government/publications/the-uk-sanctions-list) | Address mentions in selected crypto-related text in the Other Information field. | Review the text in context. Wording or formatting can prevent detection. |
| [Ransomwhere v1.1.0](https://doi.org/10.5281/zenodo.13999026) | 11,178 Bitcoin addresses and available ransomware family labels from 27 October 2024. | Historical crowdsourced reports. The archive stays fixed at that version. |
| [FBI IC3 Bybit advisory](https://www.ic3.gov/psa/2025/psa250226) | 51 Ethereum addresses in the February 2025 advisory I-022625-PSA. | A historical mention does not establish current control. A change in the page structure or count causes the check to fail until reviewed. |

Tracefold rechecks the two sanctions feeds on demand after six hours. If a refresh fails, it flags cached data as stale and stops using it after 24 hours from retrieval. Publication dates can be older. Check the official lists directly for time-sensitive decisions.

### EVM and Cosmos coverage

| Source | Data returned | Limits |
|---|---|---|
| [PublicNode](https://publicnode.com/endpoints) and [other EVM operators](EVM.md) | Native balance, account code, nonce and selected ERC-20 balances. | Shared RPC limits vary. A nonce cannot establish total activity. Select one network for available history. |
| [Routescan](https://docs.routescan.io/api/addresses) | Balance, transactions, ERC-20 events and holdings on 10 networks. | Up to 50 rows per stream per page. Counts can be approximate. [Keyless quota](https://routescan.io/docs/plans-and-limits/api-keys-and-pricing) of two calls per second and 10,000 per day. |
| [Ankr Advanced API](https://www.ankr.com/docs/advanced-api/overview/) | Optional transaction, ERC-20 transfer and holding pages on 13 additional networks. | Requires a Freemium key. Both indexers omit internal calls. The remaining 50 configurations have no built-in history index. |
| [LI.FI](https://docs.li.fi/sdk/token-management) | Free, keyless `/v1/wallets/{address}/balances` supplies indexed token holdings. Tracefold selects entries marked verified from `/v1/tokens?limit=100` for direct contract reads. | Partial coverage. A 1,000-record wallet response cap was observed in testing. Filters and [rate limits](https://docs.li.fi/api-reference/rate-limits) apply. Verify contracts independently. |
| [ECO Stake Cosmos Directory](https://github.com/eco-stake/cosmos-directory#api-documentation) and community nodes | Bank balances including IBC vouchers on the selected chain. Sender and transfer-recipient searches where indexed. | Up to 300 balance entries. Pruning and event indexing can leave gaps. See [coverage and registry attribution](COSMOS.md). |

Custom token checks are read-only. On the selected EVM network, Tracefold can request an ERC-20 balance, the ERC-721 owner of a given token ID or an ERC-1155 balance for a given token ID. These checks require no signature and cannot enumerate every asset.

### Other ledger and balance providers

| Source | Data returned | Free access and operational limits |
|---|---|---|
| [Blockstream Esplora](https://github.com/Blockstream/esplora/blob/master/API.md#addresses) | Bitcoin balance, unspent output count, funding, spending, fees and pending activity. | Up to 25 confirmed transactions per page and 50 pending on the first page. The [hosted API](https://blockstream.info/docs) limits mainnet traffic. |
| [mempool.space](https://mempool.space/docs/api/rest#addresses) | Independent Bitcoin totals and fallback transaction history. | Repeated rate-limit violations can lead to blocking. Both explorers may differ at the chain tip. |
| [BlockCypher](https://www.blockcypher.com/dev/) | Bitcoin and [Ethereum](https://www.blockcypher.com/dev/ethereum/) balance and count checks. Litecoin, Dogecoin and Dash activity. | [Anonymous quotas](https://www.blockcypher.com/getting-started.html) and [third-party access restrictions](https://www.blockcypher.com/terms-of-service.html) apply. |
| [Solana RPC](https://solana.com/docs/rpc) | Finalized account signatures, net SOL changes, fees, SPL and Token-2022 balances. | Ten signatures per page. Separate token accounts can have additional activity. Solana recommends [private endpoints for production](https://solana.com/docs/references/clusters). |
| [TronGrid](https://developers.tron.network/docs/trongrid) | TRX balance, independently paged [account history](https://developers.tron.network/reference/get-transaction-info-by-account-address) and TRC-20 transfers, and balances with available metadata. The application requests 200 rows per stream per page. | Anonymous calls face [credit limits](https://developers.tron.network/reference/rate-limits). The [terms](https://www.trongrid.io/terms-of-service) restrict resale and key sharing. |
| [NEAR RPC](https://docs.near.org/api/rpc/introduction), [FastNEAR](https://docs.fastnear.com/api) and [NearBlocks](https://api.nearblocks.io/api-docs/pricing) | Finalized account amount excluding locked funds, up to 300 fungible tokens and 25 transactions per page. | Named `.near` accounts only. Unknown token precision uses raw units. Amounts cover single direct transfers. |
| [Sui GraphQL](https://www.docs.sui.io/develop/accessing-data/graphql/query-with-graphql) | Up to 50 coin types and 20 transactions affecting the address per page. | Net SUI changes can include gas. An affected account may differ from the signer. |
| [Aptos Labs](https://aptos.dev/build/apis) | APT, USDC and up to 25 signed transactions per page. | Incoming payments are outside this history. Amounts cover direct transfers. |
| [Polkadot](https://polkadot.js.org/docs/asset-hub-polkadot/storage/) and [Kusama](https://polkadot.js.org/docs/asset-hub-kusama/storage/) Asset Hub RPC | Free, reserved and frozen balances and account nonce. | Frozen amounts can overlap free funds. Excludes staking, other assets and history. |

See [additional mainnet sources](ALT.md) for Bitcoin Cash, Cardano, XRP, Stellar, Tezos, Algorand, Hedera, TON and the three BlockCypher history integrations. Tezos data is [Powered by TzKT API](https://tzkt.io/).

### Additional context

| Source | Data returned | Limits |
|---|---|---|
| [GoPlus Security](https://docs.gopluslabs.io/reference/addresscontractusingget_1) | Address indicators on supported EVM chains, TRON and Solana. | The [support page](https://docs.gopluslabs.io/reference/support) lists 30 calls per minute. Available indicators vary. |
| [ENS Ideas](https://ensideas.com/about) | Ethereum reverse name, when present. | The provider caches results for 24 hours. A name alone cannot identify the controller. |
| [CryptoLabel](https://cryptolabel.io/docs) | Address attribution and role metadata on Bitcoin, Ethereum and TRON. | Anonymous quota of 1,000 lookups per IP per UTC day. Confirm labels independently. Confirm rights to share or resell before distribution. |
| [Kraken](https://docs.kraken.com/api/docs/rest-api/get-ticker-information/) | Current USD estimates for supported native symbols with matching pairs, cached for one minute. | Check symbol identity and [applicable terms](https://www.kraken.com/legal/global-terms) before redistributing prices. |

## Free configuration

The default setup needs no credentials. Set optional variables in the server environment before launch. Keep keys out of browser code, reports and shared files.

- For `ANKR_API_KEY`, [create an Ankr project](https://www.ankr.com/docs/rpc-service/) and enable Advanced API. Use the project token alone. Stay on [Freemium](https://www.ankr.com/docs/rpc-service/charging-policy/) without topping up. Credits renew monthly with no overdraft or charges. [Ankr’s terms](https://www.ankr.com/terms/) limit Freemium accounts and prohibit pooling access.
- For `TRONGRID_API_KEY`, select the [Free plan](https://www.trongrid.io/price) and [create an API key](https://developers.tron.network/reference/select-network). Quotas apply across the account.
- Set `LIFI_ENABLED=false` to disable both LI.FI requests. This leaves direct RPC checks enabled.
- Set `ROUTESCAN_ENABLED=false` to disable Routescan. Ethereum and Avalanche can then use Ankr if configured. Other Routescan networks retain account checks only.
- Set `BTC_ESPLORA_URL` to a trusted Esplora API base to replace public Bitcoin address checks, including CryptoLabel. Set `SOLANA_RPC_URL` for a trusted Solana mainnet endpoint. These overrides affect their respective networks only.
- Set `GOPLUS_ENABLED=false` or `CRYPTOLABEL_ENABLED=false` to turn off the corresponding external service. Lookups omit disabled providers. The source directory shows their configuration.

## Additional manual checks

[Chainabuse](https://www.chainabuse.com/) offers a public search and [limited standard API access](https://docs.chainabuse.com/docs/getting-started-2-1). The standard 10 calls per month and [terms](https://chainabuse.com/ChainAbuse_TermsofUse.pdf) make it unsuitable for automated monitoring in this build. The [FBI Stake.com notice](https://www.fbi.gov/news/press-releases/fbi-identifies-lazarus-group-cyber-actors-as-responsible-for-theft-of-41-million-from-stakecom) can be reviewed directly. That page declined automated requests during testing. Neither source is included in scan results.

## Before selling or sharing reports

Confirm that each enabled provider permits the intended customer access, storage and exports. Record approvals, retain attribution and disable or replace any source whose terms do not cover the use. Recheck live quotas and terms before release.

- [Routescan’s terms](https://routescan.io/terms-and-conditions) limit the API licence to internal business use and restrict commercial exploitation and derivative works. Seek written clearance for the proposed use. Preserve [Powered by Routescan.io APIs](https://routescan.io/).
- The [GoPlus API licence](https://docs.gopluslabs.io/reference/api-license-agreement-new) describes key-based access and calls for written permission for direct commercial use of original data. Confirm that the adapter’s unauthenticated calls fit the intended use. Follow the [attribution guidelines](https://gopluslabs.io/en/usage-guidelines) and retain [Powered by GoPlus Security](https://gopluslabs.io/).
- For the UK source, review [licence exclusions](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) including personal data and third-party rights. Contains public sector information licensed under the Open Government Licence v3.0.
- Retain the [archive citation](https://doi.org/10.5281/zenodo.13999026) and [licence link](https://creativecommons.org/licenses/by/4.0/). Jack Cable (2024), Ransomwhere v1.1.0. Address and family fields extracted. CC BY 4.0.
