'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chains, quick, lookup } = require('../lib/evm.cjs');
const address = '0x' + 'a'.repeat(40);
const hex = n => '0x' + n.toString(16);
const slot = n => '0x' + n.toString(16).padStart(64, '0');
const token = i => ({ contract: '0x' + i.toString(16).padStart(40, '0'), name: 'Test', symbol: 'EX' + i, decimals: 6 });
function batch(body, id, value = '0x0') {
  const values = { eth_chainId: hex(id), eth_blockNumber: '0xff', eth_getBalance: value, eth_getCode: '0x',
    eth_getTransactionCount: '0x2', eth_call: slot(1000001) };
  return JSON.parse(body).reverse().map(({method, id}) => ({id, jsonrpc: '2.0', result: values[method]}));
}
test('mainnet metadata and account state are bound to each specific endpoint', async () => {
  const ids = new Set(), hosts = new Set();
  for (const [chain, cfg] of Object.entries(chains)) {
    assert.equal(new URL(cfg.rpcUrl).protocol, 'https:');
    assert.equal(new URL(cfg.explorerPrefix + address).hostname, cfg.explorer);
    assert.ok(['indexed', 'key', 'none'].includes(cfg.history));
    assert.ok(Number.isSafeInteger(cfg.id) && cfg.id > 0);
    assert.ok(!ids.has(cfg.id) && !hosts.has(cfg.rpcUrl));
    assert.doesNotMatch(cfg.name + cfg.rpcUrl, /testnet|sepolia|devnet/i);
    ids.add(cfg.id); hosts.add(cfg.rpcUrl);
    const urls = [];
    const result = await quick({ address, chain, request: async (url, { body }) => {
      urls.push(url);
      return batch(body, cfg.id, '0xde0b6b3a7640000');
    } });
    assert.deepEqual(urls, [cfg.rpcUrl]);
    assert.equal(result.sources[0].id, cfg.provider);
    assert.equal(result.balance, '1');
    assert.equal(result.nonce, 2);
    assert.equal(result.height, 255);
    assert.equal(result.isContract, false);
    assert.ok(result.sources[0].detail.includes(cfg.symbol + ' balance'));
  }
  assert.equal(chains.hyperliquid.id, 999);
  assert.equal(chains.hyperliquid.symbol, 'HYPE');
  assert.equal(chains.elysium.id, 99901);
  assert.equal(chains.data.id, 1514);
  assert.equal(chains.data.symbol, 'DATA');
  assert.equal(chains.polygon.symbol, 'POL');
});
test('additional token balances are deduplicated by contract and batched with network validation', async () => {
  const calls = [];
  const extraTokens = [
    { ...token(0), contract: chains.ethereum.usdc.toUpperCase(), decimals: 18 },
    token(1), token(1), { ...token(2), decimals: -1 }, { ...token(2), contract: '../url' },
    ...Array.from({length: 16}, (_, i) => token(i + 2))
  ];
  const result = await quick({ address, chain: 'ethereum', extraTokens, request: async (url, {body}) => {
    calls.push(JSON.parse(body));
    return batch(body, 1);
  } }, true);
  assert.equal(result.sources[0].status, 'ok');
  assert.equal(result.tokens.length, 19);
  assert.equal(result.tokens[0].symbol, 'USDC');
  assert.equal(result.tokens[0].balance, '1.000001');
  assert.equal(new Set(result.tokens.map(t => t.contract)).size, 19);
  assert.deepEqual(calls.map(c => c.length), [10, 10, 6]);
  assert.ok(calls.every(c => c[0].method === 'eth_chainId'));
  assert.ok(calls.flat().filter(c => c.method === 'eth_call').every(c =>
    c.params[0].data === '0x70a08231' + address.slice(2).padStart(64, '0')));
});
test('wrong network in a second token batch preserves validated account details and marks gaps', async () => {
  const extraTokens = Array.from({length: 60}, (_, i) => token(i + 1));
  let n = 0;
  const data = await lookup({ chain: 'sonic', address, extraTokens, request: async (url, {body}) =>
    batch(body, n++ === 0 ? 146 : 1, '0x1') });
  assert.equal(n, 2);
  assert.equal(data.balance, '0.000000000000000001');
  assert.equal(data.tokenChecks, 50);
  assert.equal(data.tokens.length, 5);
  assert.equal(data.sources[0].status, 'partial');
  assert.equal(data.totalTx, null);
  assert.equal(data.historySource, null);
  assert.match(data.notes[0], /unavailable/i);
});
test('non-Ethereum indexed requests use the selected chain for transactions, assets and links', async () => {
  const enabled = process.env.ROUTESCAN_ENABLED;
  delete process.env.ROUTESCAN_ENABLED;
  try {
    const calls = [];
    const tx = { chainId: '43114', id: slot(9), blockNumber: 111, timestamp: '2026-09-30T16:00:00Z',
      from: token(1).contract, to: address, status: true, value: '1000000000000000000' };
    const data = await lookup({ chain: 'avalanche', address, request: async (url, {body}) => {
      if (body) return batch(body, 43114);
      calls.push(url);
      if (url.includes('/transactions?')) return {items: [tx, {...tx, chainId: '1', id: slot(10)}]};
      if (url.includes('/etherscan/api')) return {status: '1', result: '0'};
      return {items: []};
    } });
    assert.equal(calls.length, 4);
    assert.ok(calls.every(u => u.startsWith('https://api.routescan.io/v2/network/mainnet/evm/43114/')));
    assert.equal(data.transactions.length, 1);
    assert.equal(data.transactions[0].url, 'https://snowscan.xyz/tx/' + tx.id);
    assert.equal(data.historySource, 'routescan');
    assert.equal(data.corroboration, 'match');
    assert.match(data.sources[1].detail, /AVAX balance/);
  } finally {
    if (enabled === undefined) delete process.env.ROUTESCAN_ENABLED;
    else process.env.ROUTESCAN_ENABLED = enabled;
  }
});
test('RPC-only networks never send addresses to unsupported indexers even with a key', async () => {
  const key = process.env.ANKR_API_KEY;
  process.env.ANKR_API_KEY = 'fixture-only';
  try {
    const calls = [];
    const data = await lookup({ chain: 'zksync', address, request: async (url, {body}) => {
      calls.push(url);
      return batch(body, 324);
    } });
    assert.deepEqual(calls, [chains.zksync.rpcUrl]);
    assert.equal(data.balanceSource, chains.zksync.provider);
    assert.equal(data.historySource, null);
    assert.equal(data.balance, '0');
    assert.equal(data.sources.length, 1);
    assert.match(data.sources[0].detail, /history is unavailable/);
  } finally {
    if (key === undefined) delete process.env.ANKR_API_KEY;
    else process.env.ANKR_API_KEY = key;
  }
});
