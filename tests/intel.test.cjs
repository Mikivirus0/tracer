'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { analyzeLedger } = require('../public/intel.js');

const start = Date.parse('2026-02-01T00:00:00Z');
const row = (id, amount, extra = {}) => ({
  hash: 'tx-' + id, time: new Date(start + id * 60000).toISOString(),
  amount, status: 'confirmed', direction: 'in', peer: 'peer-' + id, ...extra
});
const analyze = (transactions = [], tokenTransfers = [], chain = 'ethereum') =>
  analyzeLedger({ transactions, tokenTransfers, chain, address: 'subject', symbol: 'NATIVE' });

test('browser script and CommonJS agree and empty history has no implied activity', () => {
  const browser = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/intel.js'), 'utf8'), browser);
  assert.equal(typeof browser.analyzeLedger, 'function');
  const result = analyzeLedger({});
  assert.equal(JSON.stringify(browser.analyzeLedger({})), JSON.stringify(result));
  assert.equal(result.hashes, 0);
  assert.equal(result.assets[0].key, 'native');
  assert.equal(result.first, null);
  assert.deepEqual(result.patterns, []);
});

test('exact totals survive large amounts, small units and month boundaries in UTC', () => {
  const transactions = [
    row(1, '1000000000000000000000000.000000000000000001'),
    row(2, '1000000000000000000000000.000000000000000003', { direction: 'out' }),
    row(0, '1e-21', { time: '2026-02-01T00:30:00+01:00' })
  ];
  const before = JSON.stringify(transactions);
  const report = analyze(transactions);
  const asset = report.assets[0];
  assert.equal(asset.received, '1000000000000000000000000.000000000000000001001');
  assert.equal(asset.net, '-0.000000000000000001999');
  assert.equal(report.first, '2026-01-31T23:30:00.000Z');
  assert.equal(report.activeDays, 2);
  assert.deepEqual(asset.months.map(m => m.month), ['2026-01', '2026-02']);
  assert.equal(asset.months[1].net, '-0.000000000000000002');
  assert.equal(asset.largest[0].hash, 'tx-2');
  assert.equal(JSON.stringify(transactions), before);
  assert.doesNotThrow(() => JSON.stringify(report));
});

test('failed, pending, self and nonnumeric movements do not inflate financial totals', () => {
  const report = analyze([
    row(1, '5', { status: 'failed' }), row(2, '6', { status: 'pending' }),
    row(3, '10', { direction: 'self' }), row(4, '0'), row(5, '-9'),
    row(6, null), row(7, '0.01', { peer: null, time: 'bad date' }), row(8, '1e900')
  ]);
  assert.deepEqual([report.hashes, report.failed, report.pending, report.confirmed], [8, 1, 1, 6]);
  const a = report.assets[0];
  assert.deepEqual([a.inCount, a.received, a.peerCount, a.unresolved, a.undated], [1, '0.01', 0, 1, 1]);
  assert.equal(a.missingAmount, 3);
  assert.equal(a.months.length, 0);
});

test('distinct hashes and event counts remain separate across assets and pagination', () => {
  const one = { contract: '0x' + 'aa'.repeat(20), symbol: 'USD', logIndex: 1 };
  const report = analyze([row(1, '1', { status: 'pending', time: null }), row(1, '1'), row(1, '1')],
    [row(1, '4', one), row(1, '4', one),
      row(1, '5', { ...one, contract: one.contract.toUpperCase(), logIndex: 2 }),
      row(1, '7', { ...one, contract: 'other', logIndex: 3 }), row(2, '100', { symbol: 'USD' })]);
  assert.deepEqual([report.hashes, report.rows, report.confirmed, report.unknownAssetRows], [2, 5, 2, 1]);
  assert.deepEqual(report.assets.map(a => a.received), ['1', '9', '7']);
  assert.equal(report.assets[1].hashes, 1);
  assert.equal(report.assets[1].inCount, 2);
  assert.equal(report.peerCount, 1);
});

test('XRP issuer plus original currency code separates tickers, tags include zero once per hash', () => {
  const issued = { symbol: 'USD', contract: 'bank-a', currencyCode: 'USD', destinationTag: 0, sourceTag: 10 };
  const report = analyze([row(1, '2', { destinationTag: '0' })], [
    row(1, '10', issued), row(2, '20', { ...issued, currencyCode: '555344' }),
    row(3, '30', { ...issued, contract: 'bank-b', sourceTag: 4294967296 })
  ], 'xrp');
  assert.equal(report.assets.length, 4);
  assert.deepEqual(report.tags.map(t => [t.kind, t.tag, t.count]), [['destination', '0', 3], ['source', '10', 2]]);
  assert.equal(analyze([row(1, '1', { sourceTag: 10 })]).tags.length, 0);
});

test('Solana mint changes retain exact net units and do not inherit a native counterparty', () => {
  const report = analyze([row(4, '1', { tokenChanges: [{ contract: 'mint', symbol: 'TEST', change: '-0.000004' }] })], [], 'solana');
  assert.equal(report.hashes, 1);
  assert.equal(report.assets[1].net, '-0.000004');
  assert.equal(report.assets[1].peerCount, 0);
});

test('peer rankings use attributed payments and exclude unidentified or self counterparties', () => {
  const report = analyze([row(1, '6', { direction: 'out', peerAmount: '5.9' }), row(2, '0.5', { peer: 'peer-1' }),
    row(3, '1', { peer: 'subject' }), row(4, '2', { peer: null })]);
  const a = report.assets[0];
  assert.equal(a.sent, '6');
  assert.equal(a.peers[0].net, '-5.4');
  assert.equal(a.peerCount, 1);
  assert.equal(a.unresolved, 2);
});

test('patterns use bounded windows, exact assets and resolved peers with evidence hashes', () => {
  const incoming = Array.from({length: 5}, (_, i) => row(i * 15, '1'));
  const outgoing = incoming.map((t, i) => row(100 + i, '1.05', { peer: t.peer, direction: 'out' }));
  const report = analyze([...outgoing, ...incoming].reverse());
  assert.deepEqual(report.patterns.map(p => p.type), ['fan-in', 'fan-out', 'return']);
  assert.equal(report.patterns[0].count, 5);
  assert.equal(report.patterns[2].inboundHash, 'tx-60');
  assert.equal(report.patterns[2].hash, 'tx-104');
  assert.equal(report.patterns[2].address, 'peer-60');
  assert.deepEqual(analyze([...incoming.slice(0, 4), row(61, '1')]).patterns, []);
  assert.deepEqual(analyze([incoming[0], row(1441, '1', { peer:'peer-0', direction:'out' })]).patterns, []);
  assert.deepEqual(analyze([incoming[0]], [{ ...outgoing[0], contract: 'different' }]).patterns, []);
});

test('long histories retain counts and cap display lists without losing precision', () => {
  const rows = Array.from({ length: 10000 }, (_, i) => row(i, '0.00000001'));
  const a = analyze(rows).assets[0];
  assert.equal(a.inCount, 10000);
  assert.equal(a.received, '0.0001');
  assert.equal(a.peerCount, 10000);
  assert.equal(a.peers.length, 20);
  assert.equal(a.largest.length, 10);
});
