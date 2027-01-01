'use strict';

// Public specification vectors, dev accounts and synthetic fixtures only.
// Every provider is injected. No test below submits an address to a service.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const native = require('../lib/native.cjs');
const registry = require('../lib/registry.cjs');
const portfolio = require('../lib/portfolio.cjs');
const evm = require('../lib/evm.cjs');

const alice = '15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5';
const kusamaAlice = 'HNZata7iMYWmk5RvZRTiAsSDhV8366zq2YGb3tLH5Upf74F';
const move = '0x' + 'ab'.repeat(32);
const account = '0x' + '23'.repeat(20);
const contract = '0x' + 'cd'.repeat(20);
const alternate = '0x' + 'e0'.repeat(20);
const testNet = 'ethereum';
const vector = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const wrongCase = vector.replace('5aA', '5AA');

test('ERC-55 official checksum examples and EVM routing', () => {
  // https://eips.ethereum.org/EIPS/eip-55#test-cases
  for (const input of [vector, '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
    '0x52908400098527886E0F7030069857D2E4169EE7', '0xde709f2102306220921060314715629080e2fb77']) {
    assert.equal(native.checksum(input.toLowerCase()), input);
    assert.deepEqual(registry.identify(input), { chain: testNet, address: input.toLowerCase(), symbol: 'ETH' });
    assert.equal(registry.identify(input, 'base').chain, 'base');
  }
  assert.throws(() => registry.identify(wrongCase), /checksum/i);
  assert.throws(() => registry.identify(wrongCase, 'base'), /checksum/i);
  assert.equal(native.checksum('0x1234'), null);
  assert.deepEqual(new Set(registry.candidates(account)), new Set(Object.keys(evm.chains)));
});

test('format ambiguity is resolved before any network is selected', () => {
  const terra = 'terra1qvpsxqcrqvpsxqcrqvpsxqcrqvpsxqcryru6wt';
  for (const [value, options] of [[move, ['aptos', 'sui']], [terra, ['terra-classic', 'terra2']]]) {
    assert.deepEqual(registry.candidates(value).sort(), options);
    assert.throws(() => registry.identify(value), err => {
      assert.deepEqual(err.choices.sort(), options);
      if (value === move) assert.match(err.message, /private key/i);
      return true;
    });
    for (const chain of options) assert.equal(registry.identify(value, chain).chain, chain);
  }
  for (const bad of ['', null, {}, 'abc '.repeat(12), 'x'.repeat(201), ['fake.near']]) {
    assert.deepEqual(registry.candidates(bad), []);
    assert.throws(() => registry.identify(bad));
  }
  for (const bad of ['constructor', '__proto__', ['ethereum'], null, 'bitcoin']) {
    assert.throws(() => registry.identify(account, bad));
  }
});

test('checksummed address formats reject a changed symbol and mismatched networks', () => {
  const cases = [
    ['polkadot', alice], ['kusama', kusamaAlice],
    ['stellar', 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'],
    ['algorand', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY5HFKQ'],
    ['ton', 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c'],
    ['bitcoincash', 'bitcoincash:qpqyqszqgpqyqszqgpqyqszqgpqyqszqgq36szv5lk']
  ];
  for (const [chain, value] of cases) {
    assert.equal(registry.identify(value).chain, chain);
    assert.equal(registry.validate(value.slice(0,-1) + 'A', chain), null);
  }
  assert.equal(native.validate(alice, 'kusama'), null);
  assert.equal(native.validate(kusamaAlice, 'polkadot'), null);
  assert.equal(registry.identify('  test-1.sub.near  ').address, 'test-1.sub.near');
  for (const bad of ['.near', 'ab..near', 'UPPER.near', 'a'.repeat(60) + '.near']) {
    assert.equal(native.validate(bad, 'near'), null);
  }
});

test('SS58 Alice queries the expected asset hub and decodes little-endian account fields', async () => {
  const raw = Buffer.alloc(80);
  raw.writeUInt32LE(13, 0);
  raw.writeBigUInt64LE(20000000001n, 16);
  raw.writeBigUInt64LE(5000000000n, 32);
  raw.writeBigUInt64LE(1000000000n, 48);
  const props = { ss58Format: 0, tokenDecimals: 10, tokenSymbol: 'DOT' };
  let calls;
  const request = async (url, options) => {
    calls = JSON.parse(options.body);
    return [registry.networks.polkadot.name, props, '0x' + raw.toString('hex')]
      .map((result, id) => ({ id, result })).reverse();
  };
  const read = () => native.lookup({ chain: 'polkadot', address: alice, request });
  const result = await read();
  assert.deepEqual(calls.map(x => x.method), ['system_chain', 'system_properties', 'state_getStorage']);
  assert.ok(calls[2].params[0].endsWith('d43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d'));
  assert.deepEqual([result.nonce, result.balance, result.reserved, result.frozen], [13, '2.0000000001', '0.5', '0.1']);
  props.ss58Format = 2;
  const mismatch = await read();
  assert.equal(mismatch.balance, null);
  assert.equal(mismatch.sources[0].status, 'error');
});

test('exact decimal amounts preserve small units and untrusted numeric failures stay unknown', () => {
  assert.equal(native.units('123000000000000000000000001', 24), '123.000000000000000000000001');
  assert.equal(native.units('00100', 0), '100');
  assert.equal(native.units(0n, 18), '0');
  for (const raw of [null, undefined, -1, '1e16', 2 ** 54, 'NaN', '1.2']) {
    assert.equal(native.units(raw, 9), null);
  }
});

test('NEAR independent sources preserve a valid native balance after a provider error', async () => {
  const owner = 'offline-test.near';
  const request = async url => {
    if (url.includes('fastnear.com')) return { account_id: owner, tokens: [
      { contract_id: 'wrap.near', balance: '1000000000000000000000000' },
      { contract_id: 'example.near', balance: '1302' }
    ] };
    if (url.includes('nearblocks.io')) throw Object.assign(Error(), { status: 429 });
    return { result: { amount: '1230000000000000000000000', block_height: 50 } };
  };
  const result = await native.lookup({ chain: 'near', address: owner, request });
  assert.equal(result.balance, '1.23');
  assert.deepEqual(result.tokens.map(t => [t.balance, t.raw]), [['1', false], ['1302', true]]);
  assert.equal(result.sources.find(s => s.id === 'nearblocks').status, 'error');
});

test('Aptos distinguishes signed sends, non-native calls and different signers', async () => {
  const tx = { sender: move, sequence_number: '1', hash: move, success: true, gas_used: '10', gas_unit_price: '30',
    payload: { function: '0x1::aptos_account::transfer', arguments: ['0x1','250000000'] } };
  const request = async url => url.includes('/transactions') ? [
    tx, { ...tx, sender: '0x' + '33'.repeat(32) },
    { ...tx, sequence_number: '2', hash: '0x' + 'ac'.repeat(32),
      payload: { ...tx.payload, function: '0x1::coin::transfer', type_arguments: ['0x1::other::Coin'] } }
  ] : url.includes('aptos_coin') ? '100000001' : '"2345678"';
  const result = await native.lookup({ chain: 'aptos', address: move, request });
  assert.equal(result.balance, '1.00000001');
  assert.equal(result.tokens[0].balance, '2.345678');
  assert.equal(result.transactions.length, 2);
  const [other, send] = result.transactions;
  assert.equal(other.amount, null);
  assert.equal(send.amount, '2.5');
  assert.equal(send.fee, '0.000003');
  assert.equal(send.peer, '0x' + '1'.padStart(64, '0'));
});

test('Sui reads owner-level net changes without inferring a peer from other owners', async () => {
  const coinType = '0x2::sui::SUI';
  const request = async () => ({ data: { address: {
    balance: { totalBalance: '5000000001' },
    balances: { nodes: [{ coinType: { repr: coinType }, totalBalance: '5000000001' },
      { coinType: { repr: '0x3::test::TEST' }, totalBalance: '4200', coinMetadata: { decimals: 2, symbol: 'TEST', name: 'Test' } }] },
    transactions: { nodes: [{ digest: 'b'.repeat(44), effects: { status: 'SUCCESS', balanceChangesJson: [
      { address: 'another-owner', amount: '1000', coinType }, { address: move, amount: '-750000000', coinType }] } }],
      pageInfo: { hasPreviousPage: true, startCursor: 'older' } }
  } } });
  const result = await native.lookup({ chain: 'sui', address: move, request });
  assert.equal(result.balance, '5.000000001');
  assert.deepEqual(result.tokens.map(t => t.balance), ['42']);
  assert.equal(result.nextCursor, 'older');
  assert.equal(result.transactions[0].amount, '0.75');
  assert.equal(result.transactions[0].direction, 'out');
  assert.equal(result.transactions[0].peer, null);
});

const token = (overrides = {}) => ({
  chainId: 1, address: contract, symbol: 'TST', name: 'Test', amount: '2345000', decimals: 6,
  verificationStatus: 'verified', ...overrides
});
test('portfolio rows are wallet-bound, deduplicated and filtered by chain and verification status', () => {
  const response = { walletAddress: account, balances: { 1: [
    token(), token(), token({ address: alternate, verificationStatus: 'flagged' }),
    token({ chainId: 10 }), token({ decimals: 256 }), token({ amount: '0' }),
    token({ address: '0x' + '00'.repeat(20) })
  ], 987654321: [token()] }, limit: 7 };
  const result = portfolio.parseWallet(response, account);
  assert.deepEqual(result.assets.ethereum.map(t => t.balance), ['2.345']);
  assert.equal(result.ignored, 3);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.skipped, [987654321]);
  assert.throws(() => portfolio.parseWallet(response, alternate));
  assert.throws(() => portfolio.parseWallet({ walletAddress: account, balances: { 1: null } }, account));
  const direct = [{ contract, balance: '0' }, { contract: alternate, balance: '1' }];
  assert.deepEqual(portfolio.mergeTokens(direct, result.assets.ethereum), [direct[1]]);
});

test('portfolio catalogue prioritizes verified tokens and never requires network access in tests', async () => {
  const request = async () => ({ tokens: { 1: [
    token(), token({ address: alternate, symbol: 'USDC' }), token({ verificationStatus: 'flagged' })
  ] } });
  const result = await portfolio.catalog(request);
  assert.deepEqual(result.ethereum.map(t => t.symbol), ['USDC', 'TST']);
});

test('network scan isolates a failed RPC and keeps unknown balances distinct from zero', async () => {
  const ids = new Map(Object.values(evm.chains).map(c => [c.rpcUrl, c.id]));
  const events = [];
  const request = async (url, options) => {
    if (url.startsWith('https://li.quest/v1/tokens')) return { tokens: { 1: [] } };
    if (url.startsWith('https://li.quest/v1/wallets/')) return { walletAddress: account, balances: { 1: [token()] } };
    if (url === evm.chains.base.rpcUrl) throw Error('Offline fixture');
    const responses = {
      eth_chainId: '0x' + ids.get(url).toString(16), eth_getBalance: '0x0',
      eth_getCode: '0x', eth_getTransactionCount: '0x0', eth_blockNumber: '0xabc',
      eth_call: '0x' + '0'.repeat(64)
    };
    return JSON.parse(options.body).map(({ method, id }) => ({ id, result: responses[method] })).reverse();
  };
  await portfolio.scan({ address: account, chain: 'ethereum', request }, event => events.push(event));
  const { stage, data } = events.at(-1);
  assert.equal(stage, 'done');
  assert.equal(data.networks.length, Object.keys(evm.chains).length - 1);
  assert.equal(events.filter(e => e.stage === 'network').length, data.networks.length);
  assert.ok(!data.networks.some(n => n.chain === 'ethereum'));
  const unavailable = data.networks.find(n => n.chain === 'base');
  assert.equal(unavailable.balance, null);
  assert.equal(unavailable.status, 'error');
  assert.equal(data.networks.find(n => n.chain === 'arbitrum').balance, '0');
  if (process.env.LIFI_ENABLED !== 'false') assert.equal(data.selectedTokens[0].balance, '2.345');
});

const word = n => '0x' + BigInt(n).toString(16).padStart(64, '0');
const fixed = text => '0x' + Buffer.from(text).toString('hex').padEnd(64, '0');
const dynamic = text => word(32) + word(Buffer.byteLength(text)).slice(2) + fixed(text).slice(2);
function lookup(kind, values, input = {}) {
  let calls;
  const request = async (url, opt) => {
    assert.equal(url, evm.chains.ethereum.rpcUrl);
    assert.equal(opt.method, 'POST');
    calls = JSON.parse(opt.body);
    assert.deepEqual(calls.slice(0, 2).map(t => t.method), ['eth_chainId', 'eth_getCode']);
    assert.ok(calls.slice(2).every(t => t.method === 'eth_call' && t.params[0].to === contract));
    return values.map((result, id) => ({ id, result })).reverse();
  };
  return portfolio.contractLookup({ chain: testNet, address: account, contract, kind, request, ...input })
    .then(result => ({ result, queries: calls.slice(2).map(c => c.params[0].data) }));
}
test('ERC-20 calls decode precise values, bytes32 symbols and dynamic names', async () => {
  const { result, queries } = await lookup('ERC-20', ['0x1', '0x6000', word(123456789012345678901n),
    word(6), fixed('TST'), dynamic('Example Token'), word(0)]);
  assert.equal(queries[0], '0x70a08231' + word(account).slice(2));
  assert.equal(result.balance, '123456789012345.678901');
  assert.equal(result.symbol, 'TST');
  assert.equal(result.name, 'Example Token');
});

test('ERC-721 requires the interface and exact owner, including for token zero', async () => {
  for (const [owner, expected] of [[account, '1'], [alternate, '0']]) {
    const { result, queries } = await lookup('ERC-721', ['0x1', '0x6000', word(owner), word(1)], { tokenId: '0' });
    assert.equal(queries[0], '0x6352211e' + word(0).slice(2));
    assert.equal(queries[1], '0x01ffc9a7' + '80ac58cd'.padEnd(64, '0'));
    assert.equal(result.balance, expected);
  }
});

test('ERC-1155 owner and 256-bit token ID are encoded without number coercion', async () => {
  const tokenId = ((1n << 256n) - 1n).toString();
  const { result, queries } = await lookup('ERC-1155', ['0x1', '0x6000', word(9007199254740993n), word(1)], { tokenId });
  assert.equal(queries[0], '0x00fdd58e' + word(account).slice(2) + 'f'.repeat(64));
  assert.equal(queries[1], '0x01ffc9a7' + 'd9b67a26'.padEnd(64, '0'));
  assert.equal(result.balance, '9007199254740993');
  assert.equal(result.tokenId, tokenId);
});

test('invalid chain identity, missing code, wrong interface and malformed asset inputs fail closed', async () => {
  for (const values of [
    ['0x2', '0x6000', word(0), word(1)], ['0x1', '0x', word(0), word(1)],
    ['0x1', '0x6000', word(0), word(0)], ['0x1', '0x6000', '0x00', word(1)]
  ]) await assert.rejects(lookup('ERC-1155', values, { tokenId: '7' }), /asset/i);
  let calls = 0;
  const request = async () => { calls++; throw Error('Unexpected request'); };
  for (const params of [
    { contract: wrongCase }, { kind: 'unknown' }, { tokenId: '-1' },
    { tokenId: (1n << 256n).toString() }, { tokenId: '1.2' }, { tokenId: 11 }
  ]) await assert.rejects(lookup('ERC-721', [], { request, tokenId: '7', ...params }), /asset/i);
  assert.equal(calls, 0);
});
