'use strict';

const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { analyzeLedger } = require('../public/intel.js');

// Deterministic synthetic activity. Each hash carries one native and one token movement.
const decimal = cents => String(cents / 100);
function generate(size) {
  const ledger = { chain: 'synthetic', address: 'subject', symbol: 'UNIT', transactions: [], tokenTransfers: [] };
  const expected = [0, 1, 2].map(() => ({ incoming: 0, outgoing: 0 }));
  for (let i = 0; i < size / 2; i++) {
    const pair = Math.floor(i / 2);
    const asset = 1 + pair % 2;
    const row = { hash: 'tx-' + i, status: 'confirmed', peer: 'peer-' + pair % 1000,
      time: new Date(Date.UTC(2024, 0, 1) + i * 60000).toISOString() };
    const cents = 100 + (pair * 7919) % 10000;
    const incoming = i % 2 === 0;
    ledger.transactions.push({ ...row, direction: incoming ? 'in' : 'out', amount: decimal(cents - i % 2) });
    ledger.tokenTransfers.push({ ...row, contract: 'contract-' + asset, symbol: 'TOKEN' + asset, logIndex: 0,
      direction: incoming ? 'out' : 'in', amount: decimal(2 * cents + i % 2) });
    if (incoming) {
      // Independent integer totals for a complete pair of consecutive transactions.
      expected[0].incoming += cents;
      expected[0].outgoing += cents - 1;
      expected[asset].incoming += 2 * cents + 1;
      expected[asset].outgoing += 2 * cents;
    }
  }
  return { ledger, expected };
}

function verify(result, expected, size) {
  assert.deepEqual([result.rows, result.hashes, result.confirmed, result.peerCount, result.assets.length],
    [size, size / 2, size / 2, 1000, 3]);
  for (const [index, { incoming, outgoing }] of expected.entries()) {
    const a = result.assets.find(x => x.symbol === (index ? 'TOKEN' + index : 'UNIT'));
    const count = index ? size / 8 : size / 4;
    assert.deepEqual([a.inCount, a.outCount, a.peerCount, a.missingAmount], [count, count, index ? 500 : 1000, 0]);
    assert.deepEqual([a.received, a.sent, a.net], [decimal(incoming), decimal(outgoing), decimal(incoming - outgoing)]);
  }
}

console.log('Node ' + process.version + ' | synthetic ledger analysis only | 1 warm-up + 5 timed runs per size');
for (const size of [10000, 100000]) {
  const { ledger, expected } = generate(size);
  verify(analyzeLedger(ledger), expected, size);
  const times = [];
  for (let run = 0; run < 5; run++) {
    const start = performance.now();
    const result = analyzeLedger(ledger);
    times.push(performance.now() - start);
    verify(result, expected, size);
  }
  times.sort((a, b) => a - b);
  console.log(`${size} movements | median ${times[2].toFixed(1)} ms | range ${times[0].toFixed(1)}-${times[4].toFixed(1)} ms`);
}
