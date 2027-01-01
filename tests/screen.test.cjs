'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { warm, screen } = require('../lib/screen.cjs');

const eth = '0x' + 'aB'.repeat(20);
const second = '0x' + 'd4'.repeat(20);
const tron = 'T' + 'aB'.repeat(16) + 'A';
const sol = 'GT' + 'Xq'.repeat(21);
const btc = '1' + 'cD'.repeat(16) + 'A';
const bech = 'bc1q' + 'a'.repeat(38);
const xmlId = (symbol, address) =>
  '<id><idType>Digital Currency Address - ' + symbol + '</idType><idNumber>' + address + '</idNumber></id>';
const ofac = '<?xml version="1.0"?><sdnList xmlns="https://example.test/sdn">' +
  '<publshInformation><Publish_Date>01/24/2024</Publish_Date><Record_Count>1</Record_Count></publshInformation>' +
  '<sdnEntry><uid>77</uid><lastName>Fixture &amp; Co</lastName><programList><program>TEST</program></programList>' +
  '<idList>' + xmlId('ETH', eth) + xmlId('USDT', tron) + xmlId('SOL', sol) +
  xmlId('XBT', btc) + xmlId('XBT', bech) +
  '<id><idType>Unrelated field</idType><idNumber>' + second + '</idNumber></id></idList>' +
  '<akaList><aka><uid>45</uid><firstName>Wrong</firstName></aka></akaList></sdnEntry></sdnList>';
const uk = '<Designations><DateGenerated>31/12/2024</DateGenerated><Designation>' +
  '<UniqueID>TST1234</UniqueID><IndividualEntityShip>Entity</IndividualEntityShip>' +
  '<Names><Name><Name6>Test &#x26; Co</Name6><NameType>Primary Name</NameType></Name></Names>' +
  '<RegimeName>TEST</RegimeName><OtherInformation>Crypto wallets ETH: ' + second +
  ' BTC: ' + bech + ' and ' + eth + 'f</OtherInformation>' +
  '<UKStatementofReasons>' + eth + '</UKStatementofReasons></Designation></Designations>';
const synthetic = Array.from({ length: 51 }, (_, i) => '0x' + (i + 1001).toString(16).padStart(40, '0'));
const bybit = '<html><body><header><p>Alert Number: I-022625-PSA</p>' +
  '<time datetime="2025-02-26T18:45:00.000-05:00">February 26, 2025</time>' +
  '<h1>Test Bybit Hack</h1></header><main id="main"><p>The following Ethereum addresses are examples.</p>' +
  '<ul class="addresses">' + synthetic.map(address => '<li>' + address + '</li>').join('\n') +
  '</ul><p>' + eth + '</p></main></body></html>';

function fixtures(archive = []) {
  return async url => {
    if (url.includes('ofac.treas.gov')) return ofac;
    if (url.includes('fcdo.gov.uk')) return uk;
    if (url.includes('ic3.gov')) return bybit;
    if (url.includes('zenodo.org')) return archive;
    throw new Error('Unexpected endpoint');
  };
}

test('direct and peer matches retain distinct provenance, decoded names and source dates', async () => {
  const calls = [], get = fixtures();
  const request = async (url, options) => {
    calls.push({url, options});
    return get(url);
  };
  const query = { request, chain: 'ethereum', address: eth.toLowerCase(), peers: [eth, second, second.toUpperCase()] };
  await Promise.all([warm(request, query.chain), screen(query), screen(query)]);
  const { sources, findings } = await screen(query);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(({url, options}) => !url.includes(eth) && !url.includes(second) && options.format === 'text'));
  assert.deepEqual(sources.map(s => [s.status, s.addressCount, s.peerCount, s.publishedAt]), [
    ['ok', 5, 1, '2024-01-24'], ['ok', 2, 1, '2024-12-31'], ['ok', 51, 1, '2025-02-26']
  ]);
  assert.deepEqual(findings.map(f => [f.sourceId, f.relationship, f.scope, f.name]), [
    ['ofac', 'direct', 'chain', 'Fixture & Co'], ['uk', 'peer', 'chain', 'Test & Co']
  ]);
  assert.match(findings[0].url, /Details\.aspx\?id=77$/);
  assert.match(findings[1].url, /designations\/TST1234\/Entity$/);
});

test('exact field matches never imply a network from token labels or shared EVM address text', async () => {
  const request = fixtures();
  for (const [address, chain] of [[eth, 'base'], [eth, 'optimism'], [eth, 'arbitrum'], [tron, 'tron']]) {
    const { findings } = await screen({ request, chain, address });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].scope, 'address-only');
    assert.match(findings[0].detail, /does not confirm this network/);
  }
});

test('Base58 case is significant and uppercase Bech32 is normalized', async () => {
  const request = fixtures();
  for (const [address, chain] of [[btc, 'bitcoin'], [tron, 'tron'], [sol, 'solana']]) {
    const { findings } = await screen({ request, chain, address: address.toLowerCase(), peers: [address] });
    assert.deepEqual(findings.map(f => f.relationship), ['peer']);
  }
  const { findings } = await screen({ request, chain: 'bitcoin', address: bech.toUpperCase() });
  assert.deepEqual(findings.map(f => f.sourceId), ['ofac', 'uk']);
});

test('truncated, structurally invalid and unexpectedly empty lists fail independently', async () => {
  for (const xml of [
    ofac.slice(0, -15),
    ofac.replace('</sdnEntry>', '</bad>'),
    ofac.replace('<Record_Count>1', '<Record_Count>2'),
    ofac.replace('01/24/2024', '02/31/2024'),
    '<!DOCTYPE sdnList [<!ENTITY x SYSTEM "file:///tmp/test">]>' + ofac,
    ofac.replaceAll('Digital Currency Address', 'Unknown field'),
    ofac.replace(eth, ''),
    '<html>Blocked</html>'
  ]) {
    const request = async url => url.includes('ofac') ? xml : fixtures()(url);
    const { sources, findings } = await screen({ request, address: second, chain: 'ethereum' });
    assert.deepEqual(sources.map(s => s.status), ['error', 'ok', 'ok']);
    assert.deepEqual(findings.map(f => f.sourceId), ['uk']);
    assert.match(sources[0].detail, /validation failed/);
  }
});

test('FBI IC3 matches only historical Ethereum list entries on Ethereum', async () => {
  const request = fixtures();
  const address = synthetic[8].toUpperCase();
  const peers = [synthetic[14], synthetic[14], eth];
  const result = await screen({ address, chain: 'ethereum', peers, request });
  const advisory = result.findings.filter(f => f.sourceId === 'ic3-bybit');
  assert.deepEqual(advisory.map(f => f.relationship), ['direct', 'peer']);
  for (const row of advisory) {
    assert.equal(row.scope, 'chain');
    assert.equal(row.historical, true);
    assert.equal(row.uid, 'I-022625-PSA');
    assert.equal(row.url, 'https://www.ic3.gov/psa/2025/psa250226');
  }
  for (const chain of ['base', 'arbitrum', 'optimism', 'bitcoin', 'solana', 'tron']) {
    const out = await screen({ address, chain, peers, request });
    assert.ok(out.sources.every(s => s.id !== 'ic3-bybit'));
    assert.ok(out.findings.every(f => f.sourceId !== 'ic3-bybit'));
  }
});

test('incomplete, duplicate or ambiguous advisory lists cannot yield clearance', async () => {
  for (const html of [
    bybit.slice(0, -20),
    bybit.replace('Ethereum addresses', 'Polygon addresses'),
    bybit.replace('I-022625-PSA', 'I-000000-PSA'),
    bybit.replace(synthetic[1], synthetic[2]),
    bybit.replace(synthetic[4], 'invalid'),
    bybit.replace('<li>' + synthetic[4] + '</li>', ''),
    bybit.replace('<main', '<script><main').replace('</main>', '</main></script>'),
    bybit.replace('</ul>', '</ul><ul class="addresses"></ul>')
  ]) {
    const request = async url => url.includes('ic3.gov') ? html : fixtures()(url);
    const result = await screen({ address: synthetic[0], chain: 'ethereum', request });
    assert.equal(result.sources.find(s => s.id === 'ic3-bybit').status, 'error');
    assert.equal(result.findings.length, 0);
  }
});

test('refresh errors expose stale cache and stop using it after 24 hours', async t => {
  const start = Date.now();
  let clock = start;
  t.mock.method(Date, 'now', () => clock);
  const get = fixtures();
  const request = async url => {
    if (clock === start) return get(url);
    throw Object.assign(new Error('private message'), {status: 503});
  };
  const query = { request, chain: 'ethereum', address: eth };
  const first = await screen(query);
  assert.equal(first.sources[0].status, 'ok');
  clock += 7 * 3600000;
  const stale = await screen(query);
  assert.equal(stale.sources[0].status, 'partial');
  assert.match(stale.sources[0].detail, /Stale cache.*503/);
  assert.match(stale.findings[0].detail, /Refresh failed/);
  assert.equal(stale.sources[0].checkedAt, first.sources[0].checkedAt);
  clock += 18 * 3600000;
  const expired = await screen(query);
  assert.equal(expired.sources[0].status, 'error');
  assert.equal(expired.findings.length, 0);
  assert.doesNotMatch(JSON.stringify(expired), /private message/);
});

test('the dated Bitcoin-only archive rejects incomplete copies, and reports are explicitly qualified', async () => {
  const rows = Array.from({length: 11178}, (_, n) => ({
    blockchain: 'bitcoin', family: 'Example',
    address: '1' + String(n).padStart(33, '0').replaceAll('0', 'a')
  }));
  const query = { address: rows[2].address, chain: 'bitcoin' };
  const good = await screen({ ...query, request: fixtures(rows) });
  assert.equal(good.sources.at(-1).publishedAt, '2024-10-27');
  assert.equal(good.sources.at(-1).status, 'ok');
  assert.equal(good.findings[0].sourceId, 'ransomwhere');
  assert.match(good.findings[0].detail, /Crowdsourced/);
  const incomplete = await screen({ ...query, request: fixtures(rows.slice(0, 3)) });
  assert.equal(incomplete.sources.at(-1).status, 'error');
  assert.equal(incomplete.findings.length, 0);
});
