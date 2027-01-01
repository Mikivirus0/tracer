'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const code = fs.readFileSync(require.resolve('../public/agency.js'), 'utf8');
const owner = '0x' + 'ab'.repeat(20);
const peer = '0x' + 'cd'.repeat(20);
const third = '0x' + 'ef'.repeat(20);
function fixture() {
  const context = {
    module: { exports: {} }, NETWORKS: {
      ethereum: { name:'Ethereum', family:'EVM', symbol:'ETH' },
      base: { name:'Base', family:'EVM', symbol:'ETH' },
      tron: { name:'TRON', family:'TRON', symbol:'TRX' }
    },
    saved: { agency: [] }, persist: () => true, confirm: () => true,
    heading: () => '', esc: x => String(x).replaceAll('<','&lt;').replaceAll('>','&gt;')
  };
  vm.runInNewContext(code, context);
  return { context, ...context.module.exports };
}

test('agency records are network-scoped, normalized and safe in textareas', () => {
  const { context, replace } = fixture();
  replace(owner.toUpperCase() + ' | </textarea><script>test()</script>\n' + peer + ', case 5', 'ethereum');
  replace(peer, 'base');
  const result = context.agencyHits({ chain:'ethereum', address:owner });
  assert.equal(result.length, 1);
  assert.equal(result[0].scope, 'chain');
  assert.equal(result[0].relationship, 'direct');
  assert.equal(context.agencyHits({ chain:'base', address:owner }).length, 0);
  assert.equal(context.agencyHits({ chain:'ethereum', address:owner, demo:true }).length, 0);
  assert.equal(context.saved.agency.length, 3);
  const html = context.agencyView();
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /case 5/);
});

test('only confirmed positive directional transfers create peer evidence, one finding per peer', () => {
  const { hits, replace } = fixture();
  replace([owner,peer,third].join('\n'), 'ethereum');
  const send = { status:'confirmed', direction:'out', amount:'1', peer:third };
  const report = hits({
    chain:'ethereum', address:owner,
    transactions:[{...send,status:'failed'}, {...send,status:'pending'}, {...send,amount:'0.0'},
      {...send,amount:'-1'}, {...send,direction:'self'}, {...send,peer:owner}, {...send,peerAmount:'0'}],
    tokenTransfers:[{...send,peer,hash:'hit',amount:'0.00000000000000000001'}, {...send,peer,hash:'again'}]
  });
  assert.equal(report.length, 2);
  assert.equal(report[1].relationship, 'peer');
  assert.equal(report[1].address, peer);
  assert.equal(report[1].hash, 'hit');
  assert.equal(report[1].sourceId, 'agency');
});

test('malformed input, duplicates and failed persistence cannot partially replace records', () => {
  const { context, replace } = fixture();
  replace(owner, 'ethereum');
  const before = context.saved.agency;
  assert.throws(() => replace(peer + '\nnot an address', 'ethereum'), /line 2/);
  assert.throws(() => replace(peer + '\n' + peer.toUpperCase(), 'ethereum'), /Duplicate/);
  assert.throws(() => replace(peer, '__proto__'), /network/);
  context.confirm = () => false;
  assert.equal(replace('', 'ethereum'), false);
  context.confirm = () => true;
  context.persist = () => false;
  assert.throws(() => replace(peer, 'ethereum'), /storage/);
  context.persist = () => { throw Error(); };
  assert.throws(() => replace(peer, 'ethereum'), /storage/);
  assert.equal(context.saved.agency, before);
});

test('base58 case remains significant and edits preserve the other networks', () => {
  const { context, replace, hits } = fixture();
  const addr = 'T' + 'a'.repeat(33);
  replace(addr + '\tTRX example', 'tron');
  replace(owner, 'ethereum');
  replace('', 'ethereum');
  assert.equal(context.saved.agency.length, 1);
  assert.equal(hits({ address:addr, chain:'tron' }).length, 1);
  assert.equal(hits({ address:addr.toUpperCase(), chain:'tron' }).length, 0);
});
