'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chains, lookup, validate } = require('../lib/cosmos.cjs');
const registry = require('../lib/cosmos-registry.cjs');
const address = 'cosmos1qvpsxqcrqvpsxqcrqvpsxqcrqvpsxqcrz8x6vt';
const peer = 'cosmos1qgpqyqszqgpqyqszqgpqyqszqgpqyqszrh8mx2';
const contract = 'cosmos1qszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqnn2npc';
const terra = 'terra1qvpsxqcrqvpsxqcrqvpsxqcrqvpsxqcryru6wt';
const ibc = 'ibc/F04D72CF9B5D9C849BB278B691CDFA2241813327430EC9CDC83F8F4CA4CDC2B0';
const coin = (denom, amount) => ({ denom, amount });
const send = (from, to, ...values) => ({
  '@type': '/cosmos.bank.v1beta1.MsgSend', from_address: from, to_address: to, amount: values
});
function tx(n, ...messages) {
  return {
    txhash: n.toString(16).padStart(64, '0'), height: String(n + 50000),
    timestamp: '2025-02-03T12:00:00Z', code: 0,
    tx: { body: { messages }, auth_info: { fee: { amount: [coin('uatom', '90')] } } }
  };
}
const response = (rows, total = rows.length) => ({ tx_responses: rows, total: String(total) });
const page = (balances, next_key = null) => ({ balances, pagination: { next_key } });
function fixture({ bank = () => page([]), sender = () => response([]), recipient = () => response([]),
  network = 'cosmoshub-4', onRequest = () => {} } = {}) {
  return async raw => {
    const url = new URL(raw);
    onRequest(url);
    assert.equal(url.origin, 'https://rest.cosmos.directory');
    if (url.pathname.endsWith('/node_info')) return { default_node_info: { network } };
    if (url.pathname.includes('/balances/')) return bank(url.searchParams);
    assert.ok(url.pathname.endsWith('/txs'));
    const query = url.searchParams.get('query');
    assert.equal(query, url.searchParams.get('events'));
    return query.startsWith('message.sender') ? sender(url.searchParams) : recipient(url.searchParams);
  };
}
const run = (options, cursor) => lookup({ chain: 'cosmos', address, cursor, request: fixture(options) });

test('Bech32 accepts complete account and contract checksums with the selected HRP', () => {
  assert.equal(validate(address.toUpperCase(), 'cosmos'), address);
  assert.equal(validate(contract, 'cosmos'), contract);
  assert.equal(validate(address, 'osmosis'), null);
  assert.equal(validate(address, '__proto__'), null);
  assert.equal(validate(address, ['cosmos']), null);
  for (const bad of [address.slice(0,-1) + 's', 'C' + address.slice(1), address + ' ', null, '', 'a'.repeat(999)]) {
    assert.equal(validate(bad, 'cosmos'), null);
  }
  const matches = Object.keys(chains).filter(id => validate(terra, id));
  assert.deepEqual(matches.sort(), ['terra-classic', 'terra2']);
});

test('every curated network has a pinned path, native precision and HTTPS evidence link', () => {
  for (const [id, entry] of Object.entries(registry)) {
    assert.match(entry.path, /^[a-z0-9]+$/);
    assert.match(entry.prefix, /^[\w.:@-]+$/);
    assert.ok(Number.isInteger(entry.decimals) && entry.decimals >= 0 && entry.decimals <= 36);
    assert.ok(entry.chainId && entry.symbol && entry.denom && entry.name);
    assert.match(chains[id].explorerPrefix, /^https:\/\//);
    assert.equal(chains[id].history, entry.indexed ? 'indexed' : 'none');
    assert.ok(!Object.hasOwn(entry.assets, entry.denom));
  }
});

test('a mismatched node cannot receive the wallet address', async () => {
  const calls = [];
  const result = await run({ network: 'different-chain', onRequest: url => calls.push(url.href) });
  assert.equal(result.sources[0].status, 'error');
  assert.equal(result.balance, null);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].includes(address));
});

test('a public rate limit pauses subsequent queries to the shared gateway', async () => {
  let count = 0;
  const request = async () => {
    count++;
    throw Object.assign(Error('limited'), { status: 429 });
  };
  for (const target of [address, peer]) {
    const out = await lookup({ address: target, chain: 'cosmos', request });
    assert.equal(out.sources[0].status, 'error');
    assert.match(out.sources[0].detail, /rate limit/);
  }
  assert.equal(count, 1);
});

test('exact native and IBC denominations, opaque pagination and unknown raw units', async () => {
  const result = await run({ bank: q => {
    if (!q.get('pagination.key')) return page([coin(ibc, '1234567')], 'a+b=');
    assert.equal(q.get('pagination.key'), 'a+b=');
    return page([coin('uatom', '1000000000000000000000003'), coin('factory/new/TOKEN', '56789')]);
  } });
  assert.equal(result.balance, '1000000000000000000.000003');
  assert.deepEqual(result.tokens.map(v => [v.symbol, v.balance]), [['USDt', '1.234567'], ['RAW', '56789']]);
  assert.equal(result.tokens[0].contract, ibc);
  assert.equal(result.sources[0].status, 'ok');
});

test('partial or invalid balance data cannot imply zero', async () => {
  for (const bank of [
    () => ({ balances: [] }),
    () => page([coin('uatom', 12)]),
    q => { if (q.get('pagination.key')) throw Error(); return page([coin(ibc, '321')], 'abc'); }
  ]) {
    const result = await run({ bank });
    assert.equal(result.balance, null);
    assert.equal(result.sources[0].status, 'partial');
  }
});

test('merge sender and recipient indexes, preserve fees, avoid mixed or failed transfer attribution', async () => {
  const sendOne = tx(1, send(peer, address, coin('uatom', '1000001'), coin(ibc, '2500000')));
  const mixed = tx(2, send(address, peer, coin('uatom','9')), send(address, contract, coin('uatom','10')));
  const failed = { ...tx(3, send(address, peer, coin('uatom','99'))), code: 12 };
  const result = await run({ sender: () => response([mixed, failed, sendOne]), recipient: () => response([sendOne]) });
  assert.equal(result.transactions.length, 3);
  const [bad, multi, inbound] = result.transactions;
  assert.equal(bad.status, 'failed');
  assert.equal(bad.amount, null);
  assert.equal(multi.peer, null);
  assert.equal(multi.amount, null);
  assert.equal(inbound.amount, '1.000001');
  assert.equal(inbound.fee, '0.00009');
  assert.equal(inbound.direction, 'in');
  assert.equal(inbound.peer, peer);
  assert.equal(result.tokenTransfers.length, 1);
  assert.equal(result.tokenTransfers[0].amount, '2.5');
  assert.equal(result.nextCursor, null);
  assert.doesNotThrow(() => JSON.stringify(result));
});

test('outgoing IBC records never attribute a remote receiving address to a local peer', async () => {
  const transfer = { '@type': '/ibc.applications.transfer.v1.MsgTransfer', sender: address,
    receiver: terra, token: coin('uatom', '91000') };
  const result = await run({ sender: () => response([tx(1, transfer)]) });
  assert.equal(result.transactions[0].peer, null);
  assert.equal(result.transactions[0].direction, 'out');
  assert.equal(result.transactions[0].amount, '0.091');
});

test('paged history continues each stream independently and rejects unrelated records and cursors', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => tx(i, send(address, peer, coin('uatom', '100'))));
  const first = await run({ sender: () => response(rows, 21), recipient: () => response([tx(77, send(peer, contract, coin('uatom','1')))]) });
  assert.equal(first.transactions.length, 20);
  assert.equal(first.sources[0].status, 'partial');
  assert.ok(first.nextCursor);
  const calls = [];
  const last = await run({ onRequest: url => calls.push(url), sender: q => {
    assert.equal(q.get('page'), '2');
    return response([tx(21, send(address, peer, coin('uatom','11')))], 21);
  } }, first.nextCursor);
  assert.equal(calls.length, 2);
  assert.equal(last.transactions.length, 1);
  assert.equal(last.nextCursor, null);
  await assert.rejects(() => lookup({ address: peer, chain: 'cosmos', cursor: first.nextCursor, request: fixture() }), /page/);
  await assert.rejects(() => run({}, 'not/a/page'), /page/);
});
