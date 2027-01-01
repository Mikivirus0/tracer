'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { lookup, quick } = require('../lib/evm.cjs');
const address = '0x' + 'a'.repeat(40);
const other = '0x' + 'b'.repeat(40);
const contract = '0x' + 'c'.repeat(40);
const hash = i => '0x' + String(i).padStart(64, '0');
const original = { ROUTESCAN_ENABLED: process.env.ROUTESCAN_ENABLED, ANKR_API_KEY: process.env.ANKR_API_KEY };
test.beforeEach(() => {
  delete process.env.ANKR_API_KEY;
  delete process.env.ROUTESCAN_ENABLED;
});
test.after(() => {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
const blockTime = '2026-03-01T14:15:16.000Z';
const token = { chainId: '1', tokenAddress: contract, tokenSymbol: 'EXM', tokenName: 'Example', tokenDecimals: 6 };
const tx = { chainId: '1', id: hash(1), blockNumber: 99000, timestamp: blockTime,
  from: other, to: address, status: true, value: '1', gasPrice: '1000000000', gasUsed: '21000' };
const rpc = (chainId = 1, code = '0x', balance = '0x1') => async (url, options) => {
  const head = {
    eth_chainId: '0x' + chainId.toString(16), eth_getBalance: balance, eth_getCode: code,
    eth_getTransactionCount: '0x9', eth_blockNumber: '0x1234', eth_call: hash(0)
  };
  // JSON-RPC explicitly permits out-of-order batch responses.
  return JSON.parse(options.body).map(({ id, method }) => ({ id, result: head[method] })).reverse();
};
test('invalid network, address and pagination input never reach a provider', async () => {
  let calls = 0;
  const options = { address, chain: 'ethereum', request: async () => ++calls };
  const mismatchedAddress = Buffer.from(JSON.stringify(['ethereum', other, 'routescan', 'next', null, null])).toString('base64url');
  const malicious = Buffer.from(JSON.stringify(['ethereum', address, 'routescan', 'foo&next=456', null, null])).toString('base64url');
  for (const part of [{ address: '../' + address }, { chain: '__proto__' }, { cursor: 'http://local/' },
                      { cursor: mismatchedAddress }, { cursor: malicious }, { cursor: 'a'.repeat(4100) }]) {
    await assert.rejects(lookup({ ...options, ...part }), { status: 400 });
  }
  assert.equal(calls, 0);
});

test('read-only scans use fixed hosts, preserve wei and distinguish delegated code', async () => {
  const config = { ethereum: [1, 'ethereum'], base: [8453, 'base'], optimism: [10, 'optimism'], arbitrum: [42161, 'arbitrum-one'] };
  for (const [chain, [id, rpcHost]] of Object.entries(config)) {
    const calls = [];
    const request = async (url, options) => {
      calls.push({ url, options });
      return rpc(id, '0xef0100' + other.slice(2), '1000000000000000001')(url, options);
    };
    const data = await quick({ address, chain, request });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://' + rpcHost + '-rpc.publicnode.com/');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(data.balance, '1.000000000000000001');
    assert.equal(data.nonce, 9);
    assert.equal(data.height, 4660);
    assert.equal(data.isContract, false);
    assert.equal(data.delegation, other);
    assert.equal(data.sources[0].status, 'ok');
  }
});

test('a foreign RPC network cannot return a plausible balance', async () => {
  const data = await quick({ address, chain: 'optimism', request: rpc(1) });
  assert.equal(data.balance, null);
  assert.equal(data.isContract, null);
  assert.equal(data.sources[0].status, 'error');
});

test('keyless L2 queries selected assets directly and distinguishes missing history from zero activity', async () => {
  const request = async (url, options) => {
    const rows = await rpc(8453, '0x0102', '0x0')(url, options);
    const calls = JSON.parse(options.body);
    for (const row of rows) {
      if (calls[row.id].method !== 'eth_call') continue;
      const {to, data} = calls[row.id].params[0];
      if (to === '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' &&
          data === '0x70a08231' + address.slice(2).padStart(64, '0')) {
        row.result = '0x' + (1234567).toString(16).padStart(64, '0');
      }
    }
    return rows;
  };
  const data = await lookup({ address, chain: 'base', request });
  assert.equal(data.balance, '0');
  assert.equal(data.totalTx, null);
  assert.equal(data.isContract, true);
  assert.deepEqual(data.tokens.map(t => [t.symbol, t.balance]), [['USDC', '1.234567']]);
  assert.equal(data.sources[1].status, 'unconfigured');
  assert.equal(data.historySource, null);
  assert.match(data.historyGaps.join(' '), /not configured/);
});

test('Routescan, RPC, failed calls, ERC-20 units and independent pagination are reconciled', async () => {
  const calls = [];
  const request = async (url, options) => {
    const endpoint = new URL(url);
    calls.push(endpoint);
    if (endpoint.hostname === 'ethereum-rpc.publicnode.com') return rpc()(url, options);
    if (endpoint.pathname.endsWith('/transactions')) {
      if (endpoint.searchParams.get('next') === 'pg_2') return { items: [{ ...tx, id: hash(6) }] };
      return { items: [tx, { ...tx, id: hash(2), from: address, to: other, status: false, value: '2000000000000000000' },
                       { ...tx, id: hash(3), from: address, value: '50' }],
        count: 4225, countType: 'approx', link: { nextToken: 'pg_2', next: 'https://external.invalid/' } };
    }
    if (endpoint.pathname.endsWith('/erc20-holdings')) return { items: [{ ...token, tokenQuantity: '3000001' }] };
    if (endpoint.pathname.endsWith('/erc20-transfers')) return { items: [
      { ...token, from: address, to: other, txHash: hash(4), timestamp: blockTime, amount: '1250000', logIndex: 3, blockNumber: 99000 },
      { ...token, from: address, to: other, txHash: hash(4), timestamp: blockTime, amount: '1', logIndex: 4, blockNumber: 99000 }
    ] };
    return { status: '1', result: '1' };
  };
  const data = await lookup({ address, chain: 'ethereum', request });
  assert.equal(data.corroboration, 'match');
  assert.equal(data.balance, '0.000000000000000001');
  assert.equal(data.totalTx, 4225);
  assert.equal(data.totalTxType, 'approx');
  assert.notEqual(data.totalTx, data.nonce);
  assert.ok(data.sources.every(s => s.status === 'ok'));
  assert.equal(data.historySource, 'routescan');
  const [incoming, reverted, self] = data.transactions;
  assert.equal(incoming.amount, '0.000000000000000001');
  assert.equal(incoming.fee, '0.000021');
  assert.equal(incoming.direction, 'in');
  assert.equal(incoming.peer, other);
  assert.equal(reverted.status, 'failed');
  assert.equal(reverted.amount, '0');
  assert.equal(reverted.attemptedAmount, '2');
  assert.equal(reverted.fee, '0.000021');
  assert.equal(self.direction, 'self');
  assert.equal(self.peer, null);
  assert.equal(data.tokens[0].balance, '3.000001');
  assert.deepEqual(data.tokenTransfers.map(t => [t.logIndex, t.amount, t.fee]), [[3, '1.25', null], [4, '0.000001', null]]);
  assert.ok(data.nextCursor);
  calls.length = 0;
  const next = await lookup({ address, chain: 'ethereum', request, cursor: data.nextCursor });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].hostname, 'api.routescan.io');
  assert.equal(calls[0].searchParams.get('next'), 'pg_2');
  assert.equal(next.nextCursor, null);
  assert.equal(next.transactions[0].hash, hash(6));
  assert.deepEqual(next.historyGaps, []); // Approximate totals do not prove a cutoff.
});

test('missing decimals, foreign rows and discrepancies are not treated as clear evidence', async () => {
  const request = async (url, options) => {
    if (url.includes('publicnode.com')) return rpc()(url, options);
    if (url.includes('/transactions?')) return { items: [{ ...tx, chainId: '10' }, { ...tx, to: contract }] };
    if (url.includes('/erc20-holdings?')) return { items: [{ ...token, tokenQuantity: '1', tokenDecimals: null }] };
    if (url.includes('/erc20-transfers?')) throw Object.assign(new Error('sensitive-url'), { status: 429 });
    return { status: '1', result: '2' };
  };
  const data = await lookup({ address, chain: 'ethereum', request });
  assert.equal(data.corroboration, 'mismatch');
  assert.equal(data.balance, '0.000000000000000001');
  assert.equal(data.totalTx, null);
  assert.deepEqual(data.transactions, []);
  assert.deepEqual(data.tokens, []);
  assert.equal(data.sources[1].status, 'partial');
  assert.match(data.sources[1].detail, /rate limit/);
  assert.equal(data.historyGaps.length, 2);
  assert.match(data.historyGaps.join(' '), /transactions omitted/);
  assert.match(data.historyGaps.join(' '), /ERC-20 transfers rate limit/);
  assert.doesNotMatch(JSON.stringify(data), /sensitive-url/);
});

test('Ankr decodes hex quantities, scopes results, supports pagination and avoids leaking its token', async () => {
  process.env.ANKR_API_KEY = 'secret-token';
  const request = async (url, options) => {
    if (url.includes('publicnode.com')) return rpc(42161)(url, options);
    const {method, params} = JSON.parse(options.body);
    if (url !== 'https://rpc.ankr.com/multichain/secret-token' || params.blockchain[0] !== 'arbitrum') throw new Error(url);
    if (method === 'ankr_getTransactionsByAddress') return { result: { transactions: [
      { blockchain: 'arbitrum', from: address, to: other, hash: hash(1), blockNumber: '0x1', timestamp: '0x63a85033',
        value: '0xde0b6b3a7640000', status: '0x1', gasUsed: '0x5208', gasPrice: '0x1' }
    ] } };
    if (method === 'ankr_getTokenTransfers') {
      if (params.pageToken === 'abc=') return { result: { transfers: [] } };
      return { result: { transfers: [
        { blockchain: 'arbitrum', fromAddress: address, toAddress: other, transactionHash: hash(2),
          blockHeight: 1, timestamp: 1671974699, contractAddress: contract, tokenSymbol: 'TKN',
          tokenDecimals: 6, valueRawInteger: '', value: '1.000004' }
      ], nextPageToken: 'abc=' } };
    }
    if (method === 'ankr_getAccountBalance') return { result: { assets: [
      { blockchain: 'arbitrum', tokenType: 'ERC20', contractAddress: contract,
        tokenName: 'Example', tokenSymbol: 'EXM', tokenDecimals: 6, balanceRawInteger: '2100009' }
    ] } };
    throw new Error(url);
  };
  const data = await lookup({ address, chain: 'arbitrum', request });
  assert.equal(data.transactions[0].amount, '1');
  assert.equal(data.transactions[0].fee, null);
  assert.equal(data.transactions[0].status, 'confirmed');
  assert.equal(data.tokenTransfers[0].amount, '1.000004');
  assert.equal(data.tokens[0].balance, '2.100009');
  assert.doesNotMatch(JSON.stringify(data), /secret-token/);
  const page = await lookup({ address, chain: 'arbitrum', request, cursor: data.nextCursor });
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.tokenTransfers, []);
});

test('opt-out suppresses all requests to Routescan, and failed providers do not expose credentials', async () => {
  process.env.ROUTESCAN_ENABLED = 'false';
  process.env.ANKR_API_KEY = 'test-private-key';
  const calls = [];
  const result = await lookup({ address, chain: 'ethereum', request: async url => {
    calls.push(url);
    throw new Error(url);
  } });
  assert.ok(calls.every(u => !u.includes('routescan')));
  assert.equal(result.balance, null);
  assert.equal(result.totalTx, null);
  assert.ok(result.sources.every(s => s.status === 'error'));
  assert.doesNotMatch(JSON.stringify(result), /test-private-key/);
});

test('Routescan detects incomplete counts and missing continuation tokens without clipping oversized pages', async () => {
  const request = async (url, options) => {
    if (url.includes('publicnode.com')) return rpc()(url, options);
    if (url.includes('/transactions?')) {
      if (url.includes('next=p2')) return { items: [{ ...tx, id: hash(52) }] };
      return { items: Array.from({ length: 51 }, (_, i) => ({ ...tx, id: hash(i + 1) })),
        count: 53, countType: 'exact', link: { nextToken: 'p2' } };
    }
    if (url.includes('/erc20-transfers?')) return { items: [
      { ...token, tokenDecimals: null, from: address, to: other, txHash: hash(4), amount: '7', blockNumber: 99 }
    ], link: { next: 'https://other.invalid/' } };
    if (url.includes('/erc20-holdings?')) return { items: [] };
    return { status: '1', result: '1' };
  };
  const first = await lookup({ address, chain: 'ethereum', request });
  assert.equal(first.transactions.length, 51);
  assert.equal(first.tokenTransfers[0].amount, null);
  assert.equal(first.tokenTransfers[0].rawAmount, '7');
  assert.match(first.historyGaps.join(' '), /missing page cursor for ERC-20 transfers/);
  assert.ok(first.nextCursor);
  const second = await lookup({ address, chain: 'ethereum', request, cursor: first.nextCursor });
  assert.equal(second.transactions[0].hash, hash(52));
  assert.match(second.historyGaps.join(' '), /before the reported count/);
  assert.equal(second.nextCursor, null);
});

test('indexer streams stop on individual cycles and failures while others advance', async () => {
  process.env.ANKR_API_KEY = 'fixture';
  const visited = [];
  const request = async (url, options) => {
    if (url.includes('publicnode.com')) return rpc(42161)(url, options);
    const { method, params: { pageToken } } = JSON.parse(options.body);
    visited.push([method, pageToken]);
    if (method === 'ankr_getTransactionsByAddress') {
      return { result: { transactions: [], nextPageToken: pageToken === 'a' ? 'b' : 'a' } };
    }
    if (method === 'ankr_getTokenTransfers') {
      if (pageToken === 't') throw Object.assign(new Error('private'), { status: 429 });
      return { result: { transfers: [], nextPageToken: 't' } };
    }
    return { result: { assets: [], nextPageToken: 'hold' } };
  };
  const ctx = { address, chain: 'arbitrum', request };
  const a = await lookup(ctx);
  assert.deepEqual(a.historyGaps, []);
  const b = await lookup({ ...ctx, cursor: a.nextCursor });
  assert.equal(b.historyGaps.length, 1);
  assert.match(b.historyGaps[0], /transfers rate limit/);
  assert.match(b.sources[0].detail, /repeated page cursor for holdings/);
  assert.ok(b.nextCursor);
  const c = await lookup({ ...ctx, cursor: b.nextCursor });
  assert.equal(c.nextCursor, null);
  assert.match(c.historyGaps[0], /repeated page cursor for transactions/);
  assert.equal(visited.length, 7); // 3 first pages, 3 continuations, then only transactions.
  assert.deepEqual(visited.at(-1), ['ankr_getTransactionsByAddress', 'b']);
});
