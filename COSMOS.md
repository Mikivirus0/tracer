# Cosmos SDK networks in Tracefold

## What an address search does

Tracefold validates the account prefix, Bech32 checksum, letter case and canonical padding locally. It accepts 20-byte and 32-byte payloads under the selected network’s account prefix. These checks establish a syntactically plausible address. A chain may impose additional length and account rules.

The adapter uses the submitted address only on the selected chain. It normalizes all-uppercase Bech32 to lowercase and rejects mixed case. It never rewrites a prefix, derives another account, or converts a hexadecimal address into Bech32. An address beginning with `terra1` can refer to Terra Classic or Terra. Select the intended network. The `cosmos1` prefix maps to Cosmos Hub within this catalogue. Other networks outside this catalogue can reuse prefixes.

Before submitting an address, the adapter verifies the advertised node network against a fixed chain ID. It stops if this check fails. The public gateway can route consecutive requests to different nodes. The check is a routing safeguard and does not independently verify chain state.

## Reading balances and activity

* **Balance** covers the selected bank denomination held at the address. Locked balances can be included. Delegations, pending staking rewards, separate contract storage, EVM storage and shielded activity may be absent.
* **Assets** include other bank denominations, including IBC vouchers. The contract field records the full denomination, such as an IBC path hash. Asset symbols and precision come from exact matches in bundled registry metadata. `RAW` marks quantities displayed in smallest units because the display precision is unknown. Check the full denomination before attributing an asset. Queries stop after three pages of up to 100 requested entries each. A missing native denomination on an incomplete response remains unknown.
* **History** searches the SDK sender and transfer-recipient indexes, up to 20 rows per stream on each page. Each stream advances separately. A new page may fill gaps between previously loaded records. A transaction can appear in both indexes, so the adapter merges by transaction hash and avoids summing provider counts. Node pruning, event configuration, migration, new blocks and upstream node changes can cause gaps, repetition or empty pages. There is no guarantee of full history.
* **Amounts** come from decoded successful bank sends and outgoing IBC transfer requests. An IBC source-chain transaction does not prove destination delivery. Check acknowledgement, timeout and refund events independently. Other message types may appear with an unknown amount. Multiple native movements involving different parties also have an unknown aggregate. Fees show the native component specified in the transaction, which another party may have paid.
* **Counterparties** are populated only for clear, local transfers. Transfer events can also reflect staking, fees or module bookkeeping. Event presence alone does not establish a payment, ownership or culpability. A missing or failed history source does not establish inactivity.

## Provider, privacy and licensing

The [ECO Stake Cosmos Directory REST proxy](https://github.com/eco-stake/cosmos-directory#api-documentation) and its community node operators are public third parties. The selected network, address, indexed events, request time and originating IP may be visible to them. Operators can change and have different logging, availability, request limits and terms. Follow the network’s source link for the current node list. Public access needs no API key. Commercial users should verify the operators’ terms, permitted throughput and data handling before deploying. The number of supported chains does not represent the number of independent sources.

The [Cosmos Chain Registry contributors](https://github.com/cosmos/chain-registry/tree/9c935acb99dcd7deb4196182e0bb299618fe1f63) publish the [registry licence](https://github.com/cosmos/chain-registry/blob/master/LICENSE) under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). Tracefold selected and reformatted chain names, chain IDs, Bech32 prefixes, explorer links, asset denominations, symbols and decimal metadata from the [Cosmos Directory registry API](https://chains.cosmos.directory/). It added local IDs, validation and observed endpoint coverage. Retain this notice with redistributed registry data. The metadata licence does not grant a service-level commitment or confer endorsement.

The implementation uses the public [Cosmos SDK query API](https://docs.cosmos.network/sdk/next/api-reference/index), [bank module](https://docs.cosmos.network/sdk/latest/modules/bank/README), [transaction service specification](https://github.com/cosmos/cosmos-sdk/blob/main/proto/cosmos/tx/v1beta1/service.proto) and [Bech32 specification](https://github.com/bitcoin/bips/blob/master/bip-0173.mediawiki). Evidence links open Mintscan, Ping.pub or the exact public REST resource when no supported explorer was listed.

## Verification

The table below records a one-time mainnet API check on 1 January 2027 using deterministic governance module addresses. Each included chain returned the expected chain ID and a bank response. Indexed means the event search returned a valid transaction page, including possibly an empty one. Available history varies by address and provider. Balance only means the transaction index could not be verified. The runtime source panel shows actual results for each search.

A follow-up run of the full adapter confirmed bank responses on 69 networks before an HTTP 429 rate limit stopped the run. Some event streams were unavailable during that pass. Tracefold backs off for at least one minute after a gateway rate limit.

| Mainnet | Account prefix | Chain ID | Display symbol | Event search |
| --- | --- | --- | --- | --- |
| [Aether](https://cosmos.directory/aether/nodes) | aether1 | aether-1 | AETH | Balance only |
| [Agoric](https://cosmos.directory/agoric/nodes) | agoric1 | agoric-3 | BLD | Indexed |
| [AIOZ Network](https://cosmos.directory/aioz/nodes) | aioz1 | aioz_168-1 | AIOZ | Indexed |
| [Akash](https://cosmos.directory/akash/nodes) | akash1 | akashnet-2 | AKT | Indexed |
| [Allora](https://cosmos.directory/allora/nodes) | allo1 | allora-mainnet-1 | ALLO | Indexed |
| [Althea](https://cosmos.directory/althea/nodes) | althea1 | althea_258432-1 | ALTHEA | Balance only |
| [Amitis Network](https://cosmos.directory/amitis/nodes) | amitis1 | amitis-network | AMTS | Indexed |
| [Arkeo](https://cosmos.directory/arkeo/nodes) | arkeo1 | arkeo-main-v1 | ARKEO | Indexed |
| [Arkhadian](https://cosmos.directory/arkh/nodes) | arkh1 | arkh | ARKH | Indexed |
| [AtomOne](https://cosmos.directory/atomone/nodes) | atone1 | atomone-1 | ATONE | Indexed |
| [Aura Network](https://cosmos.directory/aura/nodes) | aura1 | aura_6322-2 | AURA | Balance only |
| [Axelar](https://cosmos.directory/axelar/nodes) | axelar1 | axelar-dojo-1 | AXL | Indexed |
| [Axiome](https://cosmos.directory/axiome/nodes) | axm1 | axiome-3 | AXM | Indexed |
| [Axone](https://cosmos.directory/axone/nodes) | axone1 | axone-1 | AXONE | Indexed |
| [Babylon Genesis](https://cosmos.directory/babylon/nodes) | bbn1 | bbn-1 | BABY | Indexed |
| [Band Protocol](https://cosmos.directory/bandchain/nodes) | band1 | laozi-mainnet | BAND | Indexed |
| [BeeZee](https://cosmos.directory/beezee/nodes) | bze1 | beezee-1 | BZE | Indexed |
| [BitBadges](https://cosmos.directory/bitbadges/nodes) | bb1 | bitbadges-1 | BADGE | Indexed |
| [BitCanna](https://cosmos.directory/bitcanna/nodes) | bcna1 | bitcanna-1 | BCNA | Indexed |
| [BitSong](https://cosmos.directory/bitsong/nodes) | bitsong1 | bitsong-2b | BTSG | Indexed |
| [Blakiston](https://cosmos.directory/blakiston/nodes) | bs91 | blakiston | TLN | Indexed |
| [BLG24](https://cosmos.directory/blg24/nodes) | blg241 | BLG24 | G24 | Indexed |
| [Blockmaze](https://cosmos.directory/blockmaze/nodes) | bmz1 | blockmaze_6165-1 | BMZ | Indexed |
| [C4E](https://cosmos.directory/chain4energy/nodes) | c4e1 | perun-1 | C4E | Balance only |
| [Carbon](https://cosmos.directory/carbon/nodes) | swth1 | carbon-1 | SWTH | Balance only |
| [Celestia](https://cosmos.directory/celestia/nodes) | celestia1 | celestia | TIA | Balance only |
| [Cheqd](https://cosmos.directory/cheqd/nodes) | cheqd1 | cheqd-mainnet-1 | CHEQ | Balance only |
| [Chihuahua](https://cosmos.directory/chihuahua/nodes) | chihuahua1 | chihuahua-1 | HUAHUA | Indexed |
| [Cifer](https://cosmos.directory/cifer/nodes) | cife1 | cifer-2 | CIF | Indexed |
| [Commercio.network](https://cosmos.directory/commercionetwork/nodes) | did:com:1 | commercio-3 | COM | Indexed |
| [CONX](https://cosmos.directory/xpla/nodes) | xpla1 | dimension_37-1 | XPLA | Indexed |
| [Cosmos Hub](https://cosmos.directory/cosmoshub/nodes) | cosmos1 | cosmoshub-4 | ATOM | Indexed |
| [Cronos POS Chain](https://cosmos.directory/cryptoorgchain/nodes) | cro1 | crypto-org-chain-mainnet-1 | CRO | Indexed |
| [Cysic](https://cosmos.directory/cysic/nodes) | cysic1 | cysicmint_4399-1 | CYS | Balance only |
| [Decentr](https://cosmos.directory/decentr/nodes) | decentr1 | mainnet-3 | DEC | Indexed |
| [Desmos](https://cosmos.directory/desmos/nodes) | desmos1 | desmos-mainnet | DSM | Balance only |
| [Divine](https://cosmos.directory/divine/nodes) | divine1 | divine-1 | DRC | Indexed |
| [Dora Vota](https://cosmos.directory/doravota/nodes) | dora1 | vota-ash | DORA | Indexed |
| [Dungeon Chain](https://cosmos.directory/dungeon/nodes) | dungeon1 | dungeon-1 | DGN | Indexed |
| [dYdX Protocol](https://cosmos.directory/dydx/nodes) | dydx1 | dydx-mainnet-1 | DYDX | Indexed |
| [Dymension Hub](https://cosmos.directory/dymension/nodes) | dym1 | dymension_1100-1 | DYM | Indexed |
| [EmpowerChain](https://cosmos.directory/empowerchain/nodes) | empower1 | empowerchain-1 | MPWR | Balance only |
| [Epix](https://cosmos.directory/epix/nodes) | epix1 | epix_1916-1 | EPIX | Indexed |
| [Fetch.ai](https://cosmos.directory/fetchhub/nodes) | fetch1 | fetchhub-4 | FET | Indexed |
| [FIRMACHAIN](https://cosmos.directory/firmachain/nodes) | firma1 | colosseum-1 | FCT | Indexed |
| [GenesisL1](https://cosmos.directory/genesisl1/nodes) | genesis1 | genesis_29-2 | L1 | Indexed |
| [GGEZ1 Chain](https://cosmos.directory/ggezchain/nodes) | ggez1 | ggezchain | GGEZ1 | Indexed |
| [Gitopia](https://cosmos.directory/gitopia/nodes) | gitopia1 | gitopia | LORE | Balance only |
| [Gnodi](https://cosmos.directory/gnodi/nodes) | gnodi1 | gnodi | GNOD | Indexed |
| [Gonka](https://cosmos.directory/gonka/nodes) | gonka1 | gonka-mainnet | GNK | Indexed |
| [Haqq Network](https://cosmos.directory/haqq/nodes) | haqq1 | haqq_11235-1 | ISLM | Indexed |
| [HazinaChain](https://cosmos.directory/hazinachain/nodes) | hazina1 | hazinachain-1 | HZN | Indexed |
| [Hippo Protocol](https://cosmos.directory/hippoprotocol/nodes) | hippo1 | hippo-protocol-1 | HP | Indexed |
| [Humans.ai](https://cosmos.directory/humans/nodes) | human1 | humans_1089-1 | HEART | Balance only |
| [HyveChain](https://cosmos.directory/hyve/nodes) | hyve1 | hyve_7847-1 | HYVE | Indexed |
| [Impact Hub](https://cosmos.directory/impacthub/nodes) | ixo1 | ixo-5 | IXO | Indexed |
| [Injective](https://cosmos.directory/injective/nodes) | inj1 | injective-1 | INJ | Indexed |
| [IRISnet](https://cosmos.directory/irisnet/nodes) | iaa1 | irishub-2 | IRIS | Indexed |
| [Jackal](https://cosmos.directory/jackal/nodes) | jkl1 | jackal-1 | JKL | Indexed |
| [Juno](https://cosmos.directory/juno/nodes) | juno1 | juno-1 | JUNO | Indexed |
| [Kava](https://cosmos.directory/kava/nodes) | kava1 | kava_2222-10 | KAVA | Indexed |
| [KiiChain](https://cosmos.directory/kiichain/nodes) | kii1 | kiichain_1783-1 | KII | Indexed |
| [KRIPTON](https://cosmos.directory/kripton/nodes) | kripton1 | kripton-1 | KPT | Indexed |
| [KYVE](https://cosmos.directory/kyve/nodes) | kyve1 | kyve-1 | KYVE | Indexed |
| [Lava](https://cosmos.directory/lava/nodes) | lava@1 | lava-mainnet-1 | LAVA | Balance only |
| [LikeCoin](https://cosmos.directory/likecoin/nodes) | like1 | likecoin-mainnet-2 | LIKE | Indexed |
| [Loyal](https://cosmos.directory/loyal/nodes) | loyal1 | loyal-main-02 | LYL | Balance only |
| [Lumen](https://cosmos.directory/lumen/nodes) | lmn1 | lumen | LMN | Indexed |
| [Lumera](https://cosmos.directory/lumera/nodes) | lumera1 | lumera-mainnet-1 | LUME | Indexed |
| [LumiWave Protocol](https://cosmos.directory/lumiwaveprotocol/nodes) | lumi1 | lumiwaveprotocol | LWP | Indexed |
| [LUXA Network](https://cosmos.directory/luxa/nodes) | luxa1 | luxa-1 | LUXA | Indexed |
| [MANTRA](https://cosmos.directory/mantrachain/nodes) | mantra1 | mantra-1 | MANTRA | Indexed |
| [Maya Protocol](https://cosmos.directory/mayachain/nodes) | maya1 | mayachain-mainnet-v1 | CACAO | Balance only |
| [Medas Digital Network](https://cosmos.directory/medasdigital/nodes) | medas1 | medasdigital-2 | MEDAS | Indexed |
| [Medibloc](https://cosmos.directory/panacea/nodes) | panacea1 | panacea-3 | MED | Indexed |
| [Mirage](https://cosmos.directory/mirage/nodes) | mirage1 | mirage-1 | MIRAGE | Balance only |
| [mtgbp](https://cosmos.directory/mtgbp/nodes) | mtgbp1 | mtgbp-1 | MTGBP | Balance only |
| [MuCoin](https://cosmos.directory/mucoin/nodes) | muc1 | mucoin-1 | MUC | Indexed |
| [Neutaro](https://cosmos.directory/neutaro/nodes) | neutaro1 | Neutaro-1 | NTMPI | Balance only |
| [Neutron](https://cosmos.directory/neutron/nodes) | neutron1 | neutron-1 | NTRN | Indexed |
| [NeutronX](https://cosmos.directory/neutronx/nodes) | neutronx1 | neutronx-1 | NTX | Indexed |
| [Nibiru](https://cosmos.directory/nibiru/nodes) | nibi1 | cataclysm-1 | NIBI | Balance only |
| [Noble](https://cosmos.directory/noble/nodes) | noble1 | noble-1 | STAKE | Indexed |
| [Nolus](https://cosmos.directory/nolus/nodes) | nolus1 | pirin-1 | NLS | Balance only |
| [NVNM Chain](https://cosmos.directory/nvnmchain/nodes) | nvnm1 | nvnm-1 | NVNM | Indexed |
| [Nym](https://cosmos.directory/nyx/nodes) | n1 | nyx | NYX | Indexed |
| [Optio](https://cosmos.directory/optio/nodes) | optio1 | optio | OPT | Balance only |
| [Oraichain](https://cosmos.directory/oraichain/nodes) | orai1 | Oraichain | ORAI | Indexed |
| [Osmosis](https://cosmos.directory/osmosis/nodes) | osmo1 | osmosis-1 | OSMO | Indexed |
| [Passage](https://cosmos.directory/passage/nodes) | pasg1 | passage-2 | PASG | Indexed |
| [Paxi](https://cosmos.directory/paxi/nodes) | paxi1 | paxi-mainnet | PAXI | Indexed |
| [Persistence](https://cosmos.directory/persistence/nodes) | persistence1 | core-1 | XPRT | Balance only |
| [Pocket Network](https://cosmos.directory/pocket/nodes) | pokt1 | pocket | POKT | Indexed |
| [Provenance](https://cosmos.directory/provenance/nodes) | pb1 | pio-mainnet-1 | HASH | Indexed |
| [Pundi X Chain](https://cosmos.directory/pundix/nodes) | px1 | PUNDIX | PUNDIX | Indexed |
| [QoreChain](https://cosmos.directory/qorechain/nodes) | qor1 | qorechain-vladi | QOR | Indexed |
| [Quantum Financial Systems](https://cosmos.directory/qfs/nodes) | qfs1 | qfs-1 | QFS | Balance only |
| [Realio Network](https://cosmos.directory/realio/nodes) | realio1 | realionetwork_3301-1 | RIO | Indexed |
| [Regen](https://cosmos.directory/regen/nodes) | regen1 | regen-1 | REGEN | Indexed |
| [Safrochain](https://cosmos.directory/safrochain/nodes) | addr_safro1 | safrochain-1 | SAF | Indexed |
| [Saga](https://cosmos.directory/saga/nodes) | saga1 | ssc-1 | SAGA | Indexed |
| [SEDA](https://cosmos.directory/seda/nodes) | seda1 | seda-1 | SEDA | Indexed |
| [Sei](https://cosmos.directory/sei/nodes) | sei1 | pacific-1 | SEI | Indexed |
| [Shentu](https://cosmos.directory/shentu/nodes) | shentu1 | shentu-2.2 | CTK | Indexed |
| [Shido](https://cosmos.directory/shido/nodes) | shido1 | shido_9008-1 | SHIDO | Indexed |
| [SIX Protocol](https://cosmos.directory/six/nodes) | 6x1 | sixnet | SIX | Indexed |
| [Sommelier](https://cosmos.directory/sommelier/nodes) | somm1 | sommelier-3 | SOMM | Balance only |
| [Sovren](https://cosmos.directory/sovr/nodes) | sovr1 | sovr-1 | SOVR | Indexed |
| [SteemVM](https://cosmos.directory/steemvm/nodes) | steem1 | SteemVM-Manaslu-81630 | STEEM | Indexed |
| [STO Chain](https://cosmos.directory/stoc/nodes) | stoc1 | stoc | STOC | Indexed |
| [TakeTitan](https://cosmos.directory/taketitan/nodes) | titan1 | taketitan-1 | TITAN | Balance only |
| [TatCoin](https://cosmos.directory/tatcoin/nodes) | tat1 | tat-1 | TAT | Indexed |
| [Terp-Network](https://cosmos.directory/terpnetwork/nodes) | terp1 | morocco-1 | TERP | Indexed |
| [Terra](https://cosmos.directory/terra2/nodes) | terra1 | phoenix-1 | LUNA | Indexed |
| [Terra Classic](https://cosmos.directory/terra/nodes) | terra1 | columbus-5 | LUNC | Indexed |
| [The Jay Network](https://cosmos.directory/thejaynetwork/nodes) | yjay1 | thejaynetwork | JAY | Indexed |
| [THORChain](https://cosmos.directory/thorchain/nodes) | thor1 | thorchain-1 | RUNE | Indexed |
| [Turkchain](https://cosmos.directory/turkchain/nodes) | turk1 | 1919 | TURK | Indexed |
| [TX](https://cosmos.directory/coreum/nodes) | core1 | coreum-mainnet-1 | TX | Indexed |
| [Unification](https://cosmos.directory/unification/nodes) | und1 | FUND-MainNet-2 | FUND | Indexed |
| [Union](https://cosmos.directory/union/nodes) | union1 | union-1 | U | Indexed |
| [Uptick](https://cosmos.directory/uptick/nodes) | uptick1 | uptick_117-1 | UPTICK | Indexed |
| [Verona](https://cosmos.directory/xion/nodes) | xion1 | xion-mainnet-1 | VERONA | Indexed |
| [Wormhole Gateway](https://cosmos.directory/gateway/nodes) | wormhole1 | wormchain | TEST | Indexed |
| [wpd-l2a-mainnet-1](https://cosmos.directory/wpdl2a/nodes) | poa1 | wpd-l2a-mainnet-1 | POATOKEN | Indexed |
| [ZETAPHY](https://cosmos.directory/zetaphy/nodes) | zetaphy1 | zetaphy_3659-1 | ZTPHY | Indexed |
| [ZIGChain](https://cosmos.directory/zigchain/nodes) | zig1 | zigchain-1 | ZIG | Indexed |
