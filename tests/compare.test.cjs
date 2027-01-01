'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { compareLedgers, tracePayments } = require('../public/compare.js');
const left = '0x' + 'a'.repeat(40), right = '0x' + 'b'.repeat(40);
const p = '0x' + 'c'.repeat(40), q = '0x' + 'd'.repeat(40);
const token = '0x' + 'e'.repeat(40);
const date = day => '2027-01-0' + day + 'T00:00:00.000Z';
const wallet = (address, transactions = [], tokenTransfers = []) =>
  ({ address, chain: 'ethereum', symbol: 'ETH', transactions, tokenTransfers });
const row = (hash, peer, direction = 'out', extra = {}) =>
  ({ hash, peer, direction, amount: '1', time: date(3), url: 'https://example.org/tx/' + hash, status: 'confirmed', ...extra });
const payment = (hash, peer, direction, extra) =>
  row(hash, peer, direction, { contract: token, symbol: 'CREDIT', ...extra });

test('works as a browser script without any dependencies or network access', () => {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/compare.js'), 'utf8'), sandbox);
  assert.equal(typeof sandbox.compareLedgers, 'function');
  assert.equal(typeof sandbox.tracePayments, 'function');
  assert.equal(sandbox.compareLedgers(wallet(left), wallet(right)).direct.length, 0);
});

test('intersects distinct peers and ranks shared addresses by confirmed activity across assets', () => {
  const a = wallet(left, [
    row('a', p, 'out', { time: date(1) }), row('a', p), row('b', p, 'in'),
    row('c', q), row('d', right), row('e', left)
  ], [payment('f', p, 'in', { time: date(8) })]);
  const b = wallet(right, [
    row('x', q, 'in'), row('y', p.toUpperCase(), 'out', { time: date(2) }),
    row('z', p, 'out', { time: date(5) }), row('d', left, 'in'), row('k', 'independent')
  ]);
  const original = structuredClone([a,b]);
  const cmp = compareLedgers(a, b);
  assert.deepEqual(cmp.shared, [
    { address:p, leftCount:3, rightCount:2, first:date(1), last:date(8) },
    { address:q, leftCount:1, rightCount:1, first:date(3), last:date(3) }
  ]);
  assert.equal(cmp.leftCount, 3);
  assert.equal(cmp.rightCount, 4);
  assert.equal(cmp.direct.length, 1);
  assert.deepEqual([a,b], original);
});

test('direct entries are left-relative, include one-sided records, and deduplicate both views', () => {
  const a = wallet(left, [
    row('send', right, 'out', { amount:'1.0000', time:date(1), from:left, to:right }),
    row('send', right), row('receive', right, 'in', { amount:'2', time:date(8) })
  ]);
  const b = wallet(right, [
    row('send', left.toUpperCase(), 'in'), row('onlyRight', left, 'out', { time:date(6), amount:'0.2' })
  ]);
  const cmp=compareLedgers(a,b);
  assert.deepEqual(cmp.direct.map(t=>[t.hash,t.direction,t.amount]),[
    ['receive','in','2'],['onlyRight','in','0.2'],['send','out','1']
  ]);
  assert.equal(cmp.direct[0].symbol,'ETH');
  assert.equal(cmp.direct[0].contract,null);
  assert.equal(cmp.direct[0].url,'https://example.org/tx/receive');
});

test('distinct indexed events stay distinct and an unindexed copy cannot inflate counts', () => {
  const a = wallet(left, [row('tx',right)], [
    payment('tx',right,'out',{logIndex:0}), payment('tx',right,'out',{logIndex:0}),
    payment('tx',right,'out',{logIndex:1}), payment('tx',right,'out',{logIndex:2,contract:q})
  ]);
  const b = wallet(right, [row('tx',left,'in')], [
    payment('tx',left,'in',{logIndex:'1'}), payment('tx',left,'in'),
    payment('tx',left,'in',{logIndex:2,contract:q.toUpperCase()})
  ]);
  const cmp = compareLedgers(a,b);
  assert.equal(cmp.direct.length,4);
  assert.equal(cmp.direct.filter(t=>t.contract===token).length,2);
  assert.equal(cmp.direct.filter(t=>t.contract===q).length,1);
});

test('ignores pending, failed, unverified, ambiguous, self, mismatched and nonpositive records', () => {
  const invalid = ['0','0.00','-1','',null,NaN,Infinity,'unknown','0e10','1 BTC',1e45];
  const a = wallet(left, [
    ...invalid.map((amount,i)=>row('bad'+i,right,'out',{amount})),
    row('pending',right,'in',{status:'pending'}), row('failed',right,'in',{status:'failed'}),
    row('unvalidated',right,'in',{validated:false}),row('unknown',null),row('mixed',right,'other'),
    row('wrongEndpoint',right,'out',{from:p,to:right}),row('crossChain',right,'in',{chain:'polygon'}),
    row('self',left),row('ambiguous',right,'in',{peerAmbiguous:true}),row('noID',right,'out',{hash:null})
  ],[payment('noContract',right,'in',{contract:null})]);
  assert.deepEqual(compareLedgers(a,wallet(right)),{leftCount:0,rightCount:0,direct:[],shared:[]});
});

test('different networks, same address and shared transaction IDs alone are insufficient', () => {
  const a=wallet(left,[row('tx',p)]), b=wallet(right,[row('tx',q)]);
  const empty={leftCount:0,rightCount:0,direct:[],shared:[]};
  assert.deepEqual(compareLedgers(a,{...b,chain:'polygon'}),empty);
  assert.deepEqual(compareLedgers(a,{...b,address:left.toUpperCase()}),empty);
  assert.deepEqual(compareLedgers(a,b).direct,[]);
  assert.deepEqual(compareLedgers(a,b).shared,[]);
  assert.deepEqual(compareLedgers(null,null),empty);
});

test('case-sensitive addresses remain distinct and amounts never round through floats', () => {
  const a={...wallet('Alice',[row('precise','bob','out',{amount:'0.000000000000000000000000123'}),
    row('tiny','Bob','out',{amount:'1e-19',url:'javascript:invalid'})]),chain:'solana',symbol:'SOL'};
  const b={...wallet('Bob',[row('x','bob')]),chain:'solana',symbol:'SOL'};
  const cmp=compareLedgers(a,b);
  assert.deepEqual(cmp.shared.map(s=>s.address),['bob']);
  assert.equal(cmp.direct.length,1);
  assert.equal(cmp.direct[0].amount,'0.0000000000000000001');
  assert.equal(cmp.direct[0].url,null);
});

test('uncertain UTXO attributions are omitted and a single-output transfer excludes the fee', () => {
  const a={...wallet('A',[
    row('noEvidence','B'),row('change','B','out',{inputCount:1,outputCount:2,peerAmount:'0.5'}),
    row('joint','B','out',{inputCount:2,outputCount:1,peerAmount:'0.4'}),
    row('simple','B','out',{inputCount:1,outputCount:1,amount:'1.001',peerAmount:'1'})
  ]),chain:'bitcoin',symbol:'BTC'};
  const b={...wallet('B',[row('simple','A','in',{inputCount:1,outputCount:1,peerAmount:'1'})]),
    chain:'bitcoin',symbol:'BTC'};
  assert.deepEqual(compareLedgers(a,b).direct.map(t=>[t.hash,t.amount]),[['simple','1']]);
});

test('conflicting copies of the same native or indexed transfer are withheld', () => {
  const a=wallet(left,[row('native',right)],[payment('token',right,'out',{logIndex:1})]);
  const b=wallet(right,[row('native',left,'out')],[payment('token',left,'in',{logIndex:1,amount:'2'})]);
  assert.equal(compareLedgers(a,b).direct.length,0);
});

test('a payment trail selects earliest arrival over fewer hops without amount matching', () => {
  const a = wallet(left, [
    row('late-direct',right,'out',{time:date(8)}), row('start',p,'out',{time:date(1),amount:'10'})
  ]);
  const mid = wallet(p, [
    row('start',left,'in',{time:date(1),amount:'10'}), row('loop',left,'out',{time:date(2)}),
    row('continue',q,'out',{time:date(3),amount:'125'}),row('slower',right,'out',{time:date(7)})
  ]);
  const b = wallet(right,[row('finish',q,'in',{time:date(4),amount:'0.0001'})]);
  const ledgers = [b,mid,a], before = structuredClone(ledgers);
  const paths = tracePayments(ledgers,left,right);
  assert.equal(paths.length,1);
  assert.equal(paths[0].symbol,'ETH');
  assert.equal(paths[0].contract,null);
  assert.deepEqual(paths[0].steps.map(t=>[t.from,t.to,t.hash,t.amount]),[
    [left,p,'start','10'],[p,q,'continue','125'],[q,right,'finish','0.0001']
  ]);
  assert.deepEqual(tracePayments(ledgers,a,b),paths);
  assert.deepEqual(tracePayments(ledgers,right,left),[]);
  assert.deepEqual(ledgers,before);
});

test('trails keep native transfers, different contracts and token IDs separate',()=>{
  const a=wallet(left,[row('native',right,'out',{time:date(5)})],[
    payment('t1',p,'out',{time:date(1)}),
    payment('other',q,'out',{contract:p,time:date(1)}),
    payment('nft1',q,'out',{contract:q,tokenId:'1',time:date(1)})
  ]);
  const b=wallet(right,[],[
    payment('t2',p,'in',{time:date(2)}),
    payment('wrongContract',q,'in',{contract:token,time:date(4)}),
    payment('nft2',q,'in',{contract:q,tokenId:'2',time:date(3)})
  ]);
  const paths=tracePayments([a,b],left,right);
  assert.deepEqual(paths.map(x=>[x.contract,x.steps.map(t=>t.hash)]),[
    [token,['t1','t2']],[null,['native']]
  ]);
});

test('events at equal times, reversed times, or within one transaction cannot form a trail',()=>{
  const a=wallet(left,[row('tx',p,'out',{time:date(3),operationId:'1'})]);
  for (const [hash,time] of [['later',date(3)],['earlier',date(2)],['tx',date(4)],['absent',null]]) {
    const b=wallet(right,[row(hash,p,'in',{time,operationId:'2'})]);
    assert.deepEqual(tracePayments([a,b],left,right),[]);
  }
});

test('trails reject unresolved, failed, fee-only and ambiguous routing evidence',()=>{
  const rows=[
    row('unknown',null),row('failed',right,'out',{status:'failed'}),
    row('pending',right,'out',{status:'pending'}),row('uncertain',right,'out',{peerAmbiguous:true}),
    row('net',right,'out',{feeInclusive:true}),row('route',right,'out',{method:'path_payment_strict_send'}),
    row('partial',right,'out',{partialPaymentEnabled:true}),row('zero',right,'out',{amount:'0'})
  ];
  assert.deepEqual(tracePayments([wallet(left,rows)],left,right),[]);
  assert.deepEqual(tracePayments([{...wallet(left,[row('joint',right)]),chain:'bitcoin'}],left,right),[]);
  assert.deepEqual(tracePayments([wallet(left,[row('self',left)])],left,left),[]);
});

test('the same issuer with different codes and addresses on different networks never bridge',()=>{
  const a={...wallet(left,[],[payment('x1',p,'out',{currencyCode:'USD',time:date(1)})]),chain:'xrp'};
  const b={...wallet(right,[],[payment('x2',p,'in',{currencyCode:'EUR',time:date(2)})]),chain:'xrp'};
  assert.deepEqual(tracePayments([a,b],left,right),[]);
  const l=wallet(left,[row('a',p,'out',{time:date(1)})]);
  const r={...wallet(right,[row('b',p,'in',{time:date(2)})]),chain:'polygon'};
  assert.deepEqual(tracePayments([l,r],left,right),[]);
  assert.deepEqual(tracePayments([l,r],l,r),[]);
});

test('the sweep uses an earlier direct payment when it beats an indirect chain',()=>{
  const a=wallet(left,[row('direct',right,'out',{time:date(2)}),row('indirect',p,'out',{time:date(1)})]);
  const b=wallet(right,[row('direct',left,'in',{time:date(2)}),row('late',p,'in',{time:date(3)})]);
  const [path]=tracePayments([a,b],left.toUpperCase(),right);
  assert.deepEqual(path.steps,[{from:left,to:right,hash:'direct',amount:'1',time:date(2),url:'https://example.org/tx/direct'}]);
});
