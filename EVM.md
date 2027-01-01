# Tracefold EVM coverage

The catalogue contains **73 mainnet RPC endpoints**. Each was checked with a public example address for chain ID, block height, native balance, account code and nonce. These checks establish endpoint compatibility at the time of testing. Providers can fall behind, change their limits or stop serving a network.

## Reading a result

The same 20-byte address can appear on many networks. Contract code and control can differ between chains. Review the network name, numeric chain ID, asset contract and transaction hash together. Where both EVM and native interfaces exist, they may expose the same underlying assets. Avoid counting them twice.

Tracefold checks the [RPC chain ID](https://ethereum.org/developers/docs/apis/json-rpc/) in every batch before accepting results. A mismatched ID leaves the affected reads unavailable. The provider receives the query before this check completes. A valid ID does not independently verify the provider’s chain data. The displayed block height is a reference. Calls using the latest state can span several blocks.

- **Native balance** uses the network’s RPC asset and 18 decimal places. A zero balance says nothing about historical activity, tokens, staking positions or related non-EVM accounts.
- **Account code and nonce** show current state. A nonce can change for reasons other than sending payments. The adapter recognizes [delegated account code](https://eips.ethereum.org/EIPS/eip-7702) and records the delegation target separately.
- **Token balances** combine selected direct contract reads with available portfolio data. The [LI.FI catalogue](https://docs.li.fi/sdk/token-management) and wallet index can omit assets. Direct checks use known USDC and WETH contracts on Ethereum, Arbitrum One, Base and OP Mainnet, plus selected catalogue entries where available. Check contract addresses before relying on a symbol. A matching symbol alone cannot establish value, provenance or legitimacy.
- **History** covers top-level transactions and ERC-20 transfer events where supported. Each stream requests up to 50 records per page and advances independently. Internal calls, bridge completion, full NFT history and pending traffic fall outside the indexed view. An event can be unsolicited or misleading. Failed calls have zero transferred value and can still incur fees. Execution gas can omit other charges, especially on layer 2.

## History access

| Table label | What the selected network can return |
|---|---|
| Routescan | 10 networks have keyless [address history](https://docs.routescan.io/api/addresses), balances, transfers and holdings. Counts can be approximate or lower bounds. The [free quota](https://routescan.io/docs/plans-and-limits/api-keys-and-pricing) is shared across lookups. |
| Ankr | 13 additional networks have optional [indexed history](https://www.ankr.com/docs/advanced-api/overview/) through a server-side `ANKR_API_KEY`. Enable Advanced API on the [Freemium plan](https://www.ankr.com/docs/rpc-service/charging-policy/) and leave the account unfunded. These integrations were checked with fixtures. |
| State only | 50 networks have direct account reads without a built-in transaction index. Missing history must remain unknown. |

Set `ROUTESCAN_ENABLED=false` to skip Routescan for all networks. Ethereum and Avalanche can then use a configured Ankr key. Other Routescan networks will show account state only. The cross-network scan checks account and token state. Select an individual network for any available transaction history.

### Checking completeness

Each page carries a `historyGaps` list. Retain these messages across pages. They flag unavailable indexes, failed transaction or transfer requests, omitted records, unusable continuation tokens and shortfalls against an initial exact count or lower bound. An ERC-20 event missing token precision retains its raw quantity with an unknown display amount. Balance and holdings failures appear separately in the source details.

The adapter stops a failed stream or a repeated cursor within its last three tokens while other streams continue. Retry the investigation after a failure. A missing `nextCursor` means there are no remaining usable continuations. Even with no reported gaps, the provider may omit activity or change its index during retrieval.

## Provider and data review

A cross-network search discloses the address to multiple RPC operators. Providers may also see the caller’s IP address, requested token contracts and query times. The optional LI.FI portfolio lookup submits the wallet address to LI.FI. Set `LIFI_ENABLED=false` to skip its queries. Keep sensitive cases off public services unless the intended disclosure has been approved.

[PublicNode](https://publicnode.com/endpoints) supplies 40 endpoints. The other 33 use network or third-party RPC services. [Chain registry metadata](https://github.com/ethereum-lists/chains) informed the catalogue. Specific network references resolve naming and chain-ID ambiguities for [HyperEVM](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm), [Elysium](https://www.ankr.com/docs/rpc-service/chains/chains-list/c-i/) and [DATA Network](https://docs.datafdn.org/network/connect/mainnet).

For commercial use, confirm provider permissions, capacity and data handling. Review the [Routescan terms](https://routescan.io/terms-and-conditions), [Ankr terms](https://www.ankr.com/terms/), [LI.FI limits](https://docs.li.fi/api-reference/rate-limits) and each operator’s policies. Retain [Powered by Routescan.io APIs](https://routescan.io/) when displaying its data.

## Mainnet directory

The links below are JSON-RPC endpoints. They accept POST requests and may return an error if opened as web pages. The application links addresses and transactions to external explorers separately. Those sites can block automated access or lack a record for an address.

| Network | Chain ID | Asset | History | RPC endpoint |
|---|---:|---|---|---|
| 0G | 16661 | 0G | State only | [0g-rpc.publicnode.com](https://0g-rpc.publicnode.com/) |
| ApeChain | 33139 | APE | State only | [rpc.apechain.com](https://rpc.apechain.com) |
| Arbitrum Nova | 42170 | ETH | State only | [arbitrum-nova-rpc.publicnode.com](https://arbitrum-nova-rpc.publicnode.com/) |
| Arbitrum One | 42161 | ETH | Ankr | [arbitrum-one-rpc.publicnode.com](https://arbitrum-one-rpc.publicnode.com/) |
| Arc | 5042 | USDC | State only | [arc-rpc.publicnode.com](https://arc-rpc.publicnode.com/) |
| Aurora | 1313161554 | ETH | State only | [mainnet.aurora.dev](https://mainnet.aurora.dev) |
| Avalanche C-Chain | 43114 | AVAX | Routescan | [avalanche-c-chain-rpc.publicnode.com](https://avalanche-c-chain-rpc.publicnode.com/) |
| Base | 8453 | ETH | Ankr | [base-rpc.publicnode.com](https://base-rpc.publicnode.com/) |
| Beam | 4337 | BEAM | Routescan | [build.onbeam.com](https://build.onbeam.com/rpc) |
| Berachain | 80094 | BERA | State only | [berachain-rpc.publicnode.com](https://berachain-rpc.publicnode.com/) |
| BitTorrent Chain | 199 | BTT | State only | [rpc.bt.io](https://rpc.bt.io) |
| BNB Smart Chain | 56 | BNB | Ankr | [bsc-rpc.publicnode.com](https://bsc-rpc.publicnode.com/) |
| BOB | 60808 | ETH | State only | [rpc.gobob.xyz](https://rpc.gobob.xyz) |
| Boba Network | 288 | ETH | Routescan | [mainnet.boba.network](https://mainnet.boba.network) |
| Celo | 42220 | CELO | State only | [celo-rpc.publicnode.com](https://celo-rpc.publicnode.com/) |
| Chiliz | 88888 | CHZ | Routescan | [chiliz-rpc.publicnode.com](https://chiliz-rpc.publicnode.com/) |
| Conflux eSpace | 1030 | CFX | State only | [evm.confluxrpc.com](https://evm.confluxrpc.com) |
| Core | 1116 | CORE | State only | [rpc.coredao.org](https://rpc.coredao.org/) |
| Cronos EVM | 25 | CRO | State only | [cronos-evm-rpc.publicnode.com](https://cronos-evm-rpc.publicnode.com/) |
| DATA Network | 1514 | DATA | State only | [story-rpc.publicnode.com](https://story-rpc.publicnode.com/) |
| Dexalot | 432204 | ALOT | Routescan | [subnets.avax.network](https://subnets.avax.network/dexalot/mainnet/rpc) |
| Elysium | 99901 | HYPE | State only | [elysium-rpc.publicnode.com](https://elysium-rpc.publicnode.com/) |
| Ethereum | 1 | ETH | Routescan | [ethereum-rpc.publicnode.com](https://ethereum-rpc.publicnode.com/) |
| Ethereum Classic | 61 | ETC | State only | [geth-at.etc-network.info](https://geth-at.etc-network.info) |
| Etherlink | 42793 | XTZ | State only | [node.mainnet.etherlink.com](https://node.mainnet.etherlink.com) |
| Flare | 14 | FLR | Ankr | [flare-api.flare.network](https://flare-api.flare.network/ext/C/rpc) |
| Flow EVM | 747 | FLOW | State only | [mainnet.evm.nodes.onflow.org](https://mainnet.evm.nodes.onflow.org) |
| Fraxtal | 252 | FRAX | State only | [fraxtal-rpc.publicnode.com](https://fraxtal-rpc.publicnode.com/) |
| Gnosis | 100 | XDAI | Ankr | [gnosis-rpc.publicnode.com](https://gnosis-rpc.publicnode.com/) |
| HAQQ EVM | 11235 | ISLM | State only | [haqq-evm-rpc.publicnode.com](https://haqq-evm-rpc.publicnode.com/) |
| Hedera EVM | 295 | HBAR | State only | [mainnet.hashio.io](https://mainnet.hashio.io/api) |
| Hemi | 43111 | ETH | Routescan | [rpc.hemi.network](https://rpc.hemi.network/rpc) |
| HyperEVM | 999 | HYPE | State only | [hyperliquid-rpc.publicnode.com](https://hyperliquid-rpc.publicnode.com/) |
| Injective EVM | 1776 | INJ | State only | [injective-evm-rpc.publicnode.com](https://injective-evm-rpc.publicnode.com/) |
| Ink | 57073 | ETH | State only | [ink-rpc.publicnode.com](https://ink-rpc.publicnode.com/) |
| IoTeX | 4689 | IOTX | State only | [babel-api.mainnet.iotex.io](https://babel-api.mainnet.iotex.io) |
| Kaia | 8217 | KAIA | State only | [public-en.node.kaia.io](https://public-en.node.kaia.io) |
| Kava EVM | 2222 | KAVA | State only | [kava-evm-rpc.publicnode.com](https://kava-evm-rpc.publicnode.com/) |
| Lens | 232 | GHO | State only | [rpc.lens.xyz](https://rpc.lens.xyz) |
| Linea | 59144 | ETH | Ankr | [linea-rpc.publicnode.com](https://linea-rpc.publicnode.com/) |
| Manta Pacific | 169 | ETH | State only | [pacific-rpc.manta.network](https://pacific-rpc.manta.network/http) |
| Mantle | 5000 | MNT | Routescan | [mantle-rpc.publicnode.com](https://mantle-rpc.publicnode.com/) |
| Metis Andromeda | 1088 | METIS | State only | [metis-rpc.publicnode.com](https://metis-rpc.publicnode.com/) |
| Mode | 34443 | ETH | State only | [mainnet.mode.network](https://mainnet.mode.network) |
| Monad | 143 | MON | State only | [rpc.monad.xyz](https://rpc.monad.xyz) |
| Nibiru EVM | 6900 | NIBI | Routescan | [evm-rpc.nibiru.fi](https://evm-rpc.nibiru.fi) |
| Oasis Sapphire | 23294 | ROSE | State only | [sapphire.oasis.io](https://sapphire.oasis.io) |
| OP Mainnet | 10 | ETH | Ankr | [optimism-rpc.publicnode.com](https://optimism-rpc.publicnode.com/) |
| opBNB | 204 | BNB | State only | [opbnb-rpc.publicnode.com](https://opbnb-rpc.publicnode.com/) |
| peaq | 3338 | PEAQ | State only | [peaq-rpc.publicnode.com](https://peaq-rpc.publicnode.com/) |
| Plasma | 9745 | XPL | State only | [rpc.plasma.to](https://rpc.plasma.to) |
| Polygon PoS | 137 | POL | Ankr | [polygon-bor-rpc.publicnode.com](https://polygon-bor-rpc.publicnode.com/) |
| PulseChain | 369 | PLS | State only | [pulsechain-rpc.publicnode.com](https://pulsechain-rpc.publicnode.com/) |
| Redbelly | 151 | RBNT | Routescan | [governors.mainnet.redbelly.network](https://governors.mainnet.redbelly.network) |
| Robinhood Chain | 4663 | ETH | State only | [robinhood-rpc.publicnode.com](https://robinhood-rpc.publicnode.com/) |
| Rootstock | 30 | RBTC | State only | [public-node.rsk.co](https://public-node.rsk.co) |
| Scroll | 534352 | ETH | Ankr | [scroll-rpc.publicnode.com](https://scroll-rpc.publicnode.com/) |
| Sei EVM | 1329 | SEI | State only | [sei-evm-rpc.publicnode.com](https://sei-evm-rpc.publicnode.com/) |
| Somnia | 5031 | SOMI | Ankr | [somnia-rpc.publicnode.com](https://somnia-rpc.publicnode.com/) |
| Soneium | 1868 | ETH | State only | [soneium-rpc.publicnode.com](https://soneium-rpc.publicnode.com/) |
| Songbird | 19 | SGB | State only | [songbird-api.flare.network](https://songbird-api.flare.network/ext/C/rpc) |
| Sonic | 146 | S | State only | [sonic-rpc.publicnode.com](https://sonic-rpc.publicnode.com/) |
| Stable | 988 | USDT0 | State only | [stable-evm-rpc.publicnode.com](https://stable-evm-rpc.publicnode.com/) |
| Syscoin EVM | 57 | SYS | State only | [syscoin-evm-rpc.publicnode.com](https://syscoin-evm-rpc.publicnode.com/) |
| Taiko | 167000 | ETH | Ankr | [taiko-rpc.publicnode.com](https://taiko-rpc.publicnode.com/) |
| Telos EVM | 40 | TLOS | Ankr | [rpc.telos.net](https://rpc.telos.net) |
| Unichain | 130 | ETH | State only | [unichain-rpc.publicnode.com](https://unichain-rpc.publicnode.com/) |
| Viction | 88 | VIC | State only | [rpc.viction.xyz](https://rpc.viction.xyz) |
| World Chain | 480 | ETH | State only | [worldchain-mainnet.g.alchemy.com](https://worldchain-mainnet.g.alchemy.com/public) |
| X Layer | 196 | OKB | Ankr | [xlayer-rpc.publicnode.com](https://xlayer-rpc.publicnode.com/) |
| Zircuit | 48900 | ETH | State only | [mainnet.zircuit.com](https://mainnet.zircuit.com) |
| ZKsync Era | 324 | ETH | State only | [mainnet.era.zksync.io](https://mainnet.era.zksync.io) |
| Zora | 7777777 | ETH | State only | [rpc.zora.energy](https://rpc.zora.energy/) |
