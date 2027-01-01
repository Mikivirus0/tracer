'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { lookup, validateBitcoin } = require('../lib/bitcoin.cjs');

// Fixed-byte synthetic P2PKH, P2SH and SegWit fixtures. BIP 350 vectors below exercise the protocol boundary.
const address = '17bCF5WSsXFQuHemQbr8GSwGcZ9KDW5Eqr';
const a = '38NX3ZqdUYRwNvyAjJdr3Ro9kmMK5vJESF';
const b = 'bc1qff9y5jj2ff9y5jj2ff9y5jj2ff9y5jj2mrqcr3';
const id = i => i.toString(16).padStart(64, '0');
const out = (scriptpubkey_address, value) => ({ scriptpubkey_address, value });
function transfer(i, inputs, outputs, pending = false) {
  const sum = list => list.reduce((total, output) => total + output.value, 0);
  return {
    txid: id(i), weight: 400, fee: sum(inputs) - sum(outputs),
    vin: inputs.map(prevout => ({ prevout })), vout: outputs,
    status: pending ? { confirmed: false } : { confirmed: true, block_height: 800000, block_time: 1700000000 }
  };
}
const incoming = i => transfer(i, [out(a, 2000100)], [out(address, 2000000)]);
function totals(count, pending = 0) {
  return {
    address,
    chain_stats: {
      funded_txo_count: count, funded_txo_sum: count * 2000000,
      spent_txo_count: 0, spent_txo_sum: 0, tx_count: count
    },
    mempool_stats: {
      funded_txo_count: pending, funded_txo_sum: pending, spent_txo_count: 0,
      spent_txo_sum: 0, tx_count: pending
    }
  };
}
const get = (rows, info = totals(rows.length)) =>
  lookup({ address, request: async url => url.endsWith('/txs') ? rows : info });
const originalBase = process.env.BTC_ESPLORA_URL;
test.before(() => { delete process.env.BTC_ESPLORA_URL; });
test.after(() => {
  if (originalBase !== undefined) process.env.BTC_ESPLORA_URL = originalBase;
  else delete process.env.BTC_ESPLORA_URL;
});

test('Bitcoin mainnet checksums include Base58Check and both witness encodings', () => {
  // BIP 350 published witness-address examples.
  for (const s of [address, a, b, b.toUpperCase(), '1111111111111111111114oLvT2',
    'BC1SW50QGDZ25J', 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0']) {
    assert.equal(validateBitcoin(s), true, s);
  }
  for (const s of ['', null, {}, '1' + address, address.slice(0, -1) + (address.endsWith('c') ? 'b' : 'c'), b.replace('b', 'B'),
    'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd',
    'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh', 'bc1pw5dgrnzv',
    'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7']) {
    assert.equal(validateBitcoin(s), false);
  }
});
test('invalid paths are rejected locally', async () => {
  let calls = 0;
  const request = async () => ++calls;
  await assert.rejects(lookup({ address: address + '/foo', request }), /address/);
  await assert.rejects(lookup({ address, cursor: '../', request }), /cursor/);
  assert.equal(calls, 0);
});
test('verified witness addresses are canonicalized before network access', async () => {
  const calls = [];
  const value = await lookup({ address: b.toUpperCase(), request: async url => {
    calls.push(url);
    return url.endsWith('/txs') ? [] : { ...totals(0), address: b };
  } });
  assert.ok(calls.every(url => url.includes('/address/' + b)));
  assert.equal(value.balance, '0');
  assert.equal(value.totalTx, 0);
  assert.equal(value.corroboration, 'match');
});
test('confirmed sats, mempool state, transaction fees and provenance remain distinct', async () => {
  const pending = transfer(2, [out(a, 101)], [out(address, 1)], true);
  const value = await get([pending, incoming(1)], totals(1, 1));
  assert.equal(value.balance, '0.02');
  assert.equal(value.totalTx, 1);
  assert.equal(value.pendingTotal, 1);
  assert.equal(value.pendingDelta, '0.00000001');
  assert.equal(value.utxoCount, 1);
  assert.equal(value.corroboration, 'match');
  assert.ok(value.sources.every(s => s.status === 'ok'));
  const [first, second] = value.transactions;
  assert.equal(first.time, null);
  assert.equal(first.block, null);
  assert.equal(first.status, 'pending');
  assert.equal(first.amount, '0.00000001');
  assert.equal(second.feeRate, 1);
  assert.equal(second.fee, '0.000001');
  assert.equal(second.peer, a);
  assert.equal(second.amount, '0.02');
  assert.equal(second.direction, 'in');
  assert.equal(second.time, '2023-11-14T22:13:20.000Z');
  assert.equal(second.source, 'blockstream');
  assert.match(second.url, /^https:\/\/blockstream\.info\/tx\//);
});
test('net debit excludes same-address change and includes miner fee only once', async () => {
  const spend = transfer(1, [out(address, 10000)], [out(a, 6000), out(address, 3800)]);
  const self = transfer(2, [out(address, 2000)], [out(address, 1800)]);
  const [sent, returned] = (await get([spend, self])).transactions;
  assert.equal(sent.direction, 'out');
  assert.equal(sent.amount, '0.000062');
  assert.equal(sent.peerAmount, '0.00006');
  assert.equal(sent.peer, a);
  assert.equal(sent.fee, '0.000002');
  assert.equal(returned.direction, 'self');
  assert.equal(returned.amount, '0.000002');
  assert.equal(returned.peer, null);
});
test('ambiguous transactions do not imply a direct transfer to any individual peer', async () => {
  const data = await get([
    transfer(1, [out(a, 7000), out(b, 3000)], [out(address, 9800)]),
    transfer(2, [out(address, 2400), out(a, 1000)], [out(b, 3300)]),
    transfer(3, [out(address, 5000)], [out(b, 1200), out(a, 3600)]),
    transfer(4, [out(undefined, 7000), out(a, 3000)], [out(address, 9800)])
  ]);
  assert.equal(data.transactions.length, 4);
  for (const tx of data.transactions) {
    assert.equal(tx.peer, null);
    assert.equal(tx.peerAmount, null);
  }
});
test('coinbase carries no sender and accepts a null prevout', async () => {
  const tx = { ...incoming(1), vin: [{ is_coinbase: true, prevout: null }], fee: 0 };
  const [reward] = (await get([tx])).transactions;
  assert.equal(reward.direction, 'in');
  assert.equal(reward.peer, null);
  assert.match(reward.peerNote, /reward/);
});
test('pagination skips mempool records and fetches only confirmed older pages', async () => {
  const records = Array.from({ length: 25 }, (_, i) => incoming(i + 1));
  records.push(transfer(99, [out(a, 101)], [out(address, 1)], true));
  const first = await get(records, totals(26, 1));
  assert.equal(first.nextCursor, id(25));
  const calls = [];
  const next = await lookup({ address, cursor: first.nextCursor, request: async url => {
    calls.push(url);
    return [incoming(26)];
  } });
  assert.deepEqual(calls, ['https://blockstream.info/api/address/' + address + '/txs/chain/' + id(25)]);
  assert.equal(next.transactions.length, 1);
  assert.equal(next.nextCursor, null);
  assert.equal(next.balance, null);
});
test('secondary source can recover a primary outage', async () => {
  const data = await lookup({ address, request: async url => {
    if (url.includes('blockstream.info')) throw Object.assign(new Error('private'), { status: 429 });
    return url.endsWith('/txs') ? [incoming(1)] : totals(1);
  } });
  assert.equal(data.historySource, 'mempool');
  assert.equal(data.balanceSource, 'mempool');
  assert.equal(data.corroboration, 'unavailable');
  assert.equal(data.sources[0].status, 'error');
  assert.match(data.sources[0].detail, /rate limit/);
  assert.doesNotMatch(JSON.stringify(data), /private/);
});
test('inconsistent confirmed totals are explicitly flagged', async () => {
  const data = await lookup({ address, request: async url => url.endsWith('/txs')
    ? [incoming(1)] : totals(url.includes('mempool.space') ? 2 : 1) });
  assert.equal(data.corroboration, 'mismatch');
  assert.equal(data.balance, '0.02');
  assert.ok(data.sources.every(s => s.status === 'partial'));
});
test('malformed data never appears as zero activity or fabricated precision', async () => {
  const invalid = totals(1);
  invalid.chain_stats.funded_txo_sum = Number.MAX_SAFE_INTEGER + 1;
  const data = await get([{ ...incoming(1), vin: [{ prevout: null }] }], invalid);
  assert.equal(data.balance, null);
  assert.equal(data.totalTx, null);
  assert.equal(data.transactions.length, 0);
  assert.ok(data.sources.every(s => s.status === 'error'));
});
test('self-hosted deployments do not fail over to public services', async () => {
  process.env.BTC_ESPLORA_URL = 'http://127.0.0.1:3002/api/';
  try {
    const calls = [];
    const data = await lookup({ address, request: async url => {
      calls.push(url);
      throw new Error('offline');
    } });
    assert.equal(calls.length, 2);
    assert.ok(calls.every(u => u.startsWith('http://127.0.0.1:3002/api/address/')));
    assert.equal(data.sources.length, 1);
    assert.equal(data.sources[0].status, 'error');
  } finally { delete process.env.BTC_ESPLORA_URL; }
});
