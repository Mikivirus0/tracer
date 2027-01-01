'use strict';

// Static, reviewed mainnets. The application never accepts an RPC host from a lookup request.
// Fields: code, display name, chain ID, native asset, explorer host/path, RPC or PublicNode network.
// The EVM RPC denomination is 10^18 even on chains with different non-EVM display units.
const rows = [
  ['ethereum', 'Ethereum', 1, 'ETH', 'etherscan.io', 'ethereum'],
  ['base', 'Base', 8453, 'ETH', 'basescan.org', 'base'],
  ['arbitrum', 'Arbitrum One', 42161, 'ETH', 'arbiscan.io', 'arbitrum-one'],
  ['optimism', 'OP Mainnet', 10, 'ETH', 'optimistic.etherscan.io', 'optimism'],
  ['bsc', 'BNB Smart Chain', 56, 'BNB', 'bscscan.com', 'bsc'],
  ['polygon', 'Polygon PoS', 137, 'POL', 'polygonscan.com', 'polygon-bor'],
  ['avalanche', 'Avalanche C-Chain', 43114, 'AVAX', 'snowscan.xyz', 'avalanche-c-chain'],
  ['gnosis', 'Gnosis', 100, 'XDAI', 'gnosisscan.io', 'gnosis'],
  ['sonic', 'Sonic', 146, 'S', 'sonicscan.org', 'sonic'],
  ['celo', 'Celo', 42220, 'CELO', 'celoscan.io', 'celo'],
  ['linea', 'Linea', 59144, 'ETH', 'lineascan.build', 'linea'],
  ['scroll', 'Scroll', 534352, 'ETH', 'scrollscan.com', 'scroll'],
  ['mantle', 'Mantle', 5000, 'MNT', 'mantlescan.xyz', 'mantle'],
  ['zksync', 'ZKsync Era', 324, 'ETH', 'explorer.zksync.io', 'https://mainnet.era.zksync.io'],
  ['unichain', 'Unichain', 130, 'ETH', 'uniscan.xyz', 'unichain'],
  ['worldchain', 'World Chain', 480, 'ETH', 'worldscan.org', 'https://worldchain-mainnet.g.alchemy.com/public'],
  ['berachain', 'Berachain', 80094, 'BERA', 'berascan.com', 'berachain'],
  ['monad', 'Monad', 143, 'MON', 'monadvision.com', 'https://rpc.monad.xyz'],
  ['hyperliquid', 'HyperEVM', 999, 'HYPE', 'hyperevmscan.io', 'hyperliquid'],
  ['opbnb', 'opBNB', 204, 'BNB', 'opbnbscan.com', 'opbnb'],
  ['cronos', 'Cronos EVM', 25, 'CRO', 'explorer.cronos.com', 'cronos-evm'],
  ['sei', 'Sei EVM', 1329, 'SEI', 'seiscan.io', 'sei-evm'],
  ['ink', 'Ink', 57073, 'ETH', 'explorer.inkonchain.com', 'ink'],
  ['zora', 'Zora', 7777777, 'ETH', 'explorer.zora.energy', 'https://rpc.zora.energy/'],
  ['nova', 'Arbitrum Nova', 42170, 'ETH', 'arbitrum-nova.blockscout.com', 'arbitrum-nova'],
  ['pulsechain', 'PulseChain', 369, 'PLS', 'ipfs.scan.pulsechain.com', 'pulsechain'],
  ['fraxtal', 'Fraxtal', 252, 'FRAX', 'fraxscan.com', 'fraxtal'],
  ['plasma', 'Plasma', 9745, 'XPL', 'plasmascan.to', 'https://rpc.plasma.to'],
  ['taiko', 'Taiko', 167000, 'ETH', 'taikoscan.io', 'taiko'],
  ['soneium', 'Soneium', 1868, 'ETH', 'soneium.blockscout.com', 'soneium'],
  ['metis', 'Metis Andromeda', 1088, 'METIS', 'andromeda-explorer.metis.io', 'metis'],
  ['kava', 'Kava EVM', 2222, 'KAVA', 'kavascan.com', 'kava-evm'],
  ['injective', 'Injective EVM', 1776, 'INJ', 'blockscout.injective.network', 'injective-evm'],
  ['xlayer', 'X Layer', 196, 'OKB', 'www.oklink.com/xlayer', 'xlayer'],
  ['chiliz', 'Chiliz', 88888, 'CHZ', 'chiliscan.com', 'chiliz'],
  ['somnia', 'Somnia', 5031, 'SOMI', 'explorer.somnia.network', 'somnia'],
  ['robinhood', 'Robinhood Chain', 4663, 'ETH', 'robinhoodchain.blockscout.com', 'robinhood'],
  ['arc', 'Arc', 5042, 'USDC', 'explorer.arc.io', 'arc'],
  ['stable', 'Stable', 988, 'USDT0', 'stablescan.xyz', 'stable-evm'],
  ['elysium', 'Elysium', 99901, 'HYPE', 'elysium.kinetiq.xyz/explorer', 'elysium'],
  ['zerog', '0G', 16661, '0G', 'chainscan.0g.ai', '0g'],
  ['haqq', 'HAQQ EVM', 11235, 'ISLM', 'explorer.haqq.network', 'haqq-evm'],
  ['data', 'DATA Network', 1514, 'DATA', 'www.datanetscan.io', 'story'],
  ['syscoin', 'Syscoin EVM', 57, 'SYS', 'explorer.syscoin.org', 'syscoin-evm'],
  ['peaq', 'peaq', 3338, 'PEAQ', 'peaq.subscan.io', 'peaq', 'account'],
  ['etc', 'Ethereum Classic', 61, 'ETC', 'etc.blockscout.com', 'https://geth-at.etc-network.info'],
  ['flare', 'Flare', 14, 'FLR', 'flare-explorer.flare.network', 'https://flare-api.flare.network/ext/C/rpc'],
  ['songbird', 'Songbird', 19, 'SGB', 'songbird-explorer.flare.network', 'https://songbird-api.flare.network/ext/C/rpc'],
  ['rootstock', 'Rootstock', 30, 'RBTC', 'explorer.rootstock.io', 'https://public-node.rsk.co'],
  ['telos', 'Telos EVM', 40, 'TLOS', 'teloscan.io', 'https://rpc.telos.net'],
  ['lens', 'Lens', 232, 'GHO', 'explorer.lens.xyz', 'https://rpc.lens.xyz'],
  ['redbelly', 'Redbelly', 151, 'RBNT', 'redbelly.routescan.io', 'https://governors.mainnet.redbelly.network'],
  ['boba', 'Boba Network', 288, 'ETH', 'bobascan.com', 'https://mainnet.boba.network'],
  ['flow', 'Flow EVM', 747, 'FLOW', 'evm.flow.com', 'https://mainnet.evm.nodes.onflow.org'],
  ['core', 'Core', 1116, 'CORE', 'scan.coredao.org', 'https://rpc.coredao.org/'],
  ['beam', 'Beam', 4337, 'BEAM', 'build.avax.network/explorer/mainnet/beam', 'https://build.onbeam.com/rpc'],
  ['nibiru', 'Nibiru EVM', 6900, 'NIBI', 'nibiscan.io', 'https://evm-rpc.nibiru.fi'],
  ['kaia', 'Kaia', 8217, 'KAIA', 'kaiascan.io', 'https://public-en.node.kaia.io', 'account'],
  ['apechain', 'ApeChain', 33139, 'APE', 'apescan.io', 'https://rpc.apechain.com'],
  ['hemi', 'Hemi', 43111, 'ETH', 'explorer.hemi.xyz', 'https://rpc.hemi.network/rpc'],
  ['etherlink', 'Etherlink', 42793, 'XTZ', 'explorer.etherlink.com', 'https://node.mainnet.etherlink.com'],
  ['mode', 'Mode', 34443, 'ETH', 'explorer.mode.network', 'https://mainnet.mode.network'],
  ['bob', 'BOB', 60808, 'ETH', 'explorer.gobob.xyz', 'https://rpc.gobob.xyz'],
  ['dexalot', 'Dexalot', 432204, 'ALOT', 'build.avax.network/explorer/mainnet/dexalot', 'https://subnets.avax.network/dexalot/mainnet/rpc'],
  ['viction', 'Viction', 88, 'VIC', 'www.vicscan.xyz', 'https://rpc.viction.xyz'],
  ['manta', 'Manta Pacific', 169, 'ETH', 'pacific-explorer.manta.network', 'https://pacific-rpc.manta.network/http'],
  ['bittorrent', 'BitTorrent Chain', 199, 'BTT', 'bttcscan.com', 'https://rpc.bt.io'],
  ['hedera-evm', 'Hedera EVM', 295, 'HBAR', 'hashscan.io/mainnet', 'https://mainnet.hashio.io/api', 'account'],
  ['conflux', 'Conflux eSpace', 1030, 'CFX', 'evm.confluxscan.net', 'https://evm.confluxrpc.com'],
  ['iotex', 'IoTeX', 4689, 'IOTX', 'iotexscan.io', 'https://babel-api.mainnet.iotex.io'],
  ['sapphire', 'Oasis Sapphire', 23294, 'ROSE', 'explorer.oasis.io/mainnet/sapphire', 'https://sapphire.oasis.io'],
  ['zircuit', 'Zircuit', 48900, 'ETH', 'explorer.zircuit.com', 'https://mainnet.zircuit.com'],
  ['aurora', 'Aurora', 1313161554, 'ETH', 'explorer.aurora.dev', 'https://mainnet.aurora.dev']
];
const indexed = new Set(['ethereum', 'avalanche', 'mantle', 'chiliz', 'boba', 'hemi', 'redbelly', 'beam', 'dexalot', 'nibiru']);
const ankr = { ethereum: 'eth', base: 'base', arbitrum: 'arbitrum', optimism: 'optimism', bsc: 'bsc',
  polygon: 'polygon', avalanche: 'avalanche', gnosis: 'gnosis', linea: 'linea', scroll: 'scroll', taiko: 'taiko',
  xlayer: 'xlayer', flare: 'flare', somnia: 'somnia_mainnet', telos: 'telos' };
const seedTokens = {
  ethereum: ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'],
  base: ['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0x4200000000000000000000000000000000000006'],
  arbitrum: ['0xaf88d065e77c8cc2239327c5edb3a432268e5831', '0x82af49447d8a07e3bd95bd0d56f35241523fbab1'],
  optimism: ['0x0b2c639c533813f4aa9d7837caf62653d097ff85', '0x4200000000000000000000000000000000000006']
};
const chains = Object.freeze(Object.fromEntries(rows.map(([code, name, id, symbol, path, rpc, field = 'address']) => {
  const isPublicNode = !rpc.startsWith('https://');
  const rpcUrl = isPublicNode ? 'https://' + rpc + '-rpc.publicnode.com/' : rpc;
  const provider = isPublicNode ? 'publicnode' : code === 'worldchain' ? 'alchemy' : 'rpc-' + code;
  const [usdc, weth] = seedTokens[code] || [];
  const history = indexed.has(code) ? 'indexed' : ankr[code] ? 'key' : 'none';
  return [code, Object.freeze({ name, id, symbol, rpcUrl, provider, history, ankrChain: ankr[code], usdc, weth,
    explorer: path.split('/')[0], explorerPrefix: 'https://' + path + '/' + field + '/', txPrefix: 'https://' + path + '/tx/' })];
})));
module.exports = { chains };
