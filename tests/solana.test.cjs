'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { lookup, validateSolana } = require('../lib/solana.cjs');
// The two simulated accounts encode repeated 0x4c and 0x4d bytes. Mint and program identifiers are protocol constants.
const address = '68qTstPmwfaDbt1a9hnq7XeyZ4zJBqBKU1esRtQXnKWj';
const other = '6Ckm2BrnXxsSjyG5b17kQQRjoECVrts92RKXVGT8XeqS';
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const wsol = 'So11111111111111111111111111111111111111112';
const sys = '1'.repeat(32);
const sig = i => ({
  signature: '1'.repeat(63) + '23456789ABCDEFGH'[i], slot: 200000 - i,
  blockTime: 1700000000 - i, err: null, confirmationStatus: 'finalized'
});

function tx(row, incoming = false) {
  const [source, destination] = incoming ? [other, address] : [address, other];
  return {
    slot: row.slot, version: 1,
    transaction: {
      signatures: [row.signature],
      message: {
        accountKeys: [source, destination, sys].map(pubkey => ({ pubkey })),
        instructions: [{ programId: sys, parsed: {
          type: 'transfer', info: { source, destination, lamports: 1000000000 }
        } }]
      }
    },
    meta: { fee: 5000, err: row.err, innerInstructions: [],
      preBalances: [2000005000, 20000000, 1], postBalances: [1000000000, 1020000000, 1],
      preTokenBalances: [], postTokenBalances: [] }
  };
}

function harness(options = {}) {
  const rows = options.rows ?? [sig(0)];
  const calls = [];
  const request = async (url, config) => {
    const { id, method, params } = JSON.parse(config.body);
    calls.push({ url, method, params, verb: config.method });
    let result;
    if (method === 'getBalance') result = { value: options.balance ?? 1200000001 };
    else if (method === 'getSignaturesForAddress') result = rows;
    else if (method === 'getTransaction') {
      const match = rows.find(row => params[0] === row.signature);
      result = await (options.details ?? tx)(match);
    } else if (method === 'getTokenAccountsByOwner') {
      result = { value: options.tokens?.(params[1].programId) ?? [] };
    } else throw new Error('Unknown RPC method');
    return { id, jsonrpc: '2.0', result };
  };
  return { calls, run: () => lookup({ address, cursor: options.cursor, request }) };
}

test('Solana address decoding checks the byte count and preserves program addresses', () => {
  for (const key of [sys, address, other, usdc, wsol]) assert.equal(validateSolana(key), true);
  for (const key of [null, [], '', '11', sys + '1', '0'.repeat(32), 'x'.repeat(44), 'a'.repeat(32),
    '0x4e4e4e4e4e4e4e4e4e4e4e4e4e4e4e4e4e4e4e4e']) assert.equal(validateSolana(key), false);
});
test('malformed signatures or addresses stop before any API call', async () => {
  const fixture = harness({ cursor: 'invalid' });
  await assert.rejects(fixture.run(), /cursor/);
  await assert.rejects(lookup({ address: 'invalid' }), /address/);
  assert.equal(fixture.calls.length, 0);
});
test('direct System Program transfers retain exact fee and peer amounts', async () => {
  const fixture = harness({ rows: [sig(0), sig(1)], details: row => tx(row, row.slot < 200000) });
  const result = await fixture.run();
  assert.equal(result.balance, '1.200000001');
  assert.equal(result.totalTx, null);
  assert.equal(result.nextCursor, null);
  assert.equal(result.sources[0].status, 'ok');
  assert.equal(fixture.calls.length, 6);
  assert.ok(fixture.calls.every(c => c.verb === 'POST' && c.params.at(-1).commitment === 'finalized'));
  assert.equal(fixture.calls.find(c => c.method === 'getTransaction').params[1].maxSupportedTransactionVersion, 1);
  const [outbound, inbound] = result.transactions;
  assert.equal(outbound.amount, '1.000005');
  assert.equal(outbound.peerAmount, '1');
  assert.equal(outbound.direction, 'out');
  assert.equal(outbound.fee, '0.000005');
  assert.equal(outbound.slot, 200000);
  assert.equal(outbound.peer, other);
  assert.equal(outbound.version, 1);
  assert.equal(inbound.direction, 'in');
  assert.equal(inbound.amount, '1');
  assert.equal(inbound.peer, other);
});
test('a failed call or extra program instructions suppress transfer attribution', async () => {
  const rows = [sig(0), { ...sig(1), err: { InstructionError: [0, 'Custom'] } }];
  const result = await harness({ rows, details: row => {
    const t = tx(row);
    if (row.err) t.meta.postBalances = [2000000000, 20000000, 1];
    else t.transaction.message.instructions.push({ programId: wsol });
    return t;
  } }).run();
  assert.ok(result.transactions.every(row => row.peer === null));
  const failed = result.transactions[1];
  assert.equal(failed.status, 'failed');
  assert.equal(failed.direction, 'other');
  assert.equal(failed.netChange, '-0.000005');
});
test('token movements and fee-only SOL changes remain separate', async () => {
  const result = await harness({ details: row => {
    const data = tx(row);
    data.meta.postBalances = [2000000000, 20000000, 1];
    data.meta.preTokenBalances = [
      { mint: usdc, owner: address, uiTokenAmount: { amount: '2500000', decimals: 6 } }
    ];
    data.meta.postTokenBalances = [
      { mint: usdc, owner: address, uiTokenAmount: { amount: '1200000', decimals: 6 } }
    ];
    return data;
  } }).run();
  const [row] = result.transactions;
  assert.equal(row.direction, 'other');
  assert.equal(row.peer, null);
  assert.equal(row.tokenChanges[0].change, '-1.3');
});
test('token holdings combine accounts by mint exactly, including Token-2022', async () => {
  const result = await harness({ rows: [], tokens: program => {
    const item = (pubkey, mint, amount) => ({
      pubkey, account: { owner: program, data: { parsed: { info: {
        owner: address, mint, tokenAmount: { amount, decimals: 6 }
      } } } }
    });
    return program.startsWith('Tokenkeg')
      ? [item(wsol, usdc, '9007199254740993'), item(other, usdc, '2')]
      : [item(sys, address, '1000000'), item(usdc, other, '0')];
  } }).run();
  assert.equal(result.sources[0].status, 'ok');
  assert.equal(result.tokens.length, 2);
  assert.equal(result.tokens[0].symbol, 'USDC');
  assert.equal(result.tokens[0].balance, '9007199254.740995');
  assert.equal(result.tokens[1].contract, address);
  assert.equal(result.tokens[1].balance, '1');
});
test('pagination uses a lookahead and at most three concurrent detail reads', async () => {
  let active = 0;
  let peak = 0;
  const fixture = harness({
    rows: Array.from({ length: 11 }, (_, i) => sig(i)),
    details: async row => {
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setImmediate(resolve));
      active--;
      return tx(row);
    }
  });
  const result = await fixture.run();
  assert.equal(peak, 3);
  assert.equal(result.transactions.length, 10);
  assert.equal(result.nextCursor, sig(9).signature);
  const next = harness({ cursor: result.nextCursor, rows: [sig(10)] });
  const older = await next.run();
  assert.equal(next.calls.length, 2);
  assert.equal(next.calls[0].params[1].before, sig(9).signature);
  assert.equal(older.nextCursor, null);
  assert.equal(older.balance, null);
  assert.equal(older.transactions[0].hash, sig(10).signature);
});
test('missing and imprecise RPC values stay unknown with source warnings', async () => {
  const result = await harness({ balance: Number.MAX_SAFE_INTEGER + 1, details: () => null }).run();
  assert.equal(result.sources[0].status, 'partial');
  assert.equal(result.balance, null);
  assert.equal(result.transactions[0].hash, sig(0).signature);
  assert.equal(result.transactions[0].amount, null);
  assert.equal(result.transactions[0].fee, null);
});
test('throttling stops queued calls without losing signature records', async () => {
  const fixture = harness({ rows: Array.from({ length: 10 }, (_, i) => sig(i)), details: () => {
    throw Object.assign(new Error('private'), { status: 429 });
  } });
  const result = await fixture.run();
  assert.ok(fixture.calls.filter(call => call.method === 'getTransaction').length <= 3);
  assert.equal(result.transactions.length, 10);
  assert.equal(result.sources[0].status, 'partial');
  assert.match(result.sources[0].detail, /rate limit/);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});
test('RPC errors do not become an empty account with zero balance', async () => {
  const result = await lookup({ address, request: async () => ({
    id: 1, jsonrpc: '2.0', error: { code: -32005, message: 'API unavailable' }
  }) });
  assert.equal(result.balance, null);
  assert.equal(result.totalTx, null);
  assert.equal(result.sources[0].status, 'error');
});
