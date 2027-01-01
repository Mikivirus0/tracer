'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {chains,lookup,validate}=require('../lib/alt.cjs');
const {units}=require('../lib/alt-common.cjs');
const addresses={
// Synthetic mainnet encodings use fixed byte patterns and checksums. Null-account fixtures test zero-byte handling.
  litecoin:'ltc1q857n60fa857n60fa857n60fa857n60faqsjra0',
  dogecoin:'DApCzt3fdkWFZXdg98cRJg7PYogntu4Zxc',
  dash:'XgTGApbfMAghZwfdU34Cxo8XVhTTurGnt4',
  bitcoincash:'bitcoincash:qpqyqszqgpqyqszqgpqyqszqgpqyqszqgq36szv5lk',
  stellar:'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
  cardano:'addr1q9q5zs2pg9q5zs2pg9q5zs2pg9q5zs2pg9q5zs2pg9q5zs2zgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpyysjzgfpq0z05sf',
  xrp:'rf3eiMJjbvvgxuYvQ2NVWgSXefYuL5Ar5h',
  tezos:'tz1RrzRR1hHdY7ens27hRAu8y7XonPUzoFuj',
  algorand:'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY5HFKQ',
  ton:'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c',
  hedera:'0.0.999999999999997'
};
const peer='rfKGcNzD5weyji8io87kDPSRdVP7fFGV1C';
const hash='a'.repeat(64);
const run=(chain,request,cursor=null)=>lookup({chain,address:addresses[chain],request,cursor});
test('supported mainnets have specific public address validation and reject mistyped addresses',()=>{
  assert.equal(Object.keys(chains).length,11);
  for(const [chain,s] of Object.entries(addresses)){
    assert.equal(validate(s,chain),s,chain);
    assert.equal(validate(s.slice(0,-1)+(s.endsWith('A')?'B':'A'),chain),null,chain);
    assert.equal(validate(hash,chain),null,chain);
    assert.equal(validate('1234567890',chain),null,chain);
    assert.equal(validate('17QaVBpxmHX88LQq1PbsZjwNdBJkSRM2gr',chain),null,chain);
    assert.equal(validate('../tx',chain),null,chain);
  }
  assert.equal(validate(addresses.bitcoincash.slice(12),'bitcoincash'),addresses.bitcoincash);
  assert.equal(validate('0:'+hash,'ton'),'0:'+hash);
  assert.equal(validate(addresses.litecoin.toUpperCase(),'litecoin'),addresses.litecoin);
});
test('unsafe native values are unknown, exact provider strings preserve precision',()=>{
  assert.equal(units(9007199254740992,8),null);
  assert.equal(units('90071992547409931',8),'900719925.47409931');
  assert.equal(units('0',6),'0');
  assert.equal(units(null,6),null);
});
function xrpl({backup=90,main=100,skip=false,same=false}={}){
  const calls=[];
  const request=async(url,options)=>{
    const {method,params:[args]}=JSON.parse(options.body);
    const second=url.includes('honeycluster');
    const latest=second?backup:main;
    calls.push({args,method,second});
    if(!second&&skip)throw new Error('private');
    const result={validated:true,status:'success',ledger_index:latest,account:addresses.xrp};
    if(method==='account_info')result.account_data={Account:addresses.xrp,Balance:second&&!same?'5000001':'1000001'};
    else if(method==='ledger')result.ledger={close_time_iso:new Date().toISOString()};
    else if(method==='account_lines'){
      result.lines=[{account:peer,currency:'USD',balance:args.marker?'-2':'1.2e-7'}];
      if(!args.marker)result.marker=hash;
    }else if(method==='account_tx'){
      result.ledger_index_min=1;
      result.ledger_index_max=latest;
      const payment=(n,value,success=true)=>({
        hash:String(n).repeat(64),validated:true,ledger_index:args.marker?.ledger??latest,
        close_time_iso:'2026-01-01T10:00:00Z',
        meta:{TransactionResult:success?'tesSUCCESS':'tecFAILED',delivered_amount:value},
        tx_json:{TransactionType:'Payment',Fee:'12',Account:peer,Destination:addresses.xrp,
          DestinationTag:0,Flags:0x20000,DeliverMax:'1000000000'}
      });
      result.transactions=[payment(1,'123'),payment(2,{value:'1.1',currency:'USD',issuer:peer}),payment(3,'99',false)];
      if(!args.marker)result.marker={ledger:80,seq:1};
    }
    return {result};
  };
  return {calls,request};
}
test('latest validated XRP ledger wins and dated discrepancies stay visible',async()=>{
  const {request,calls}=xrpl();
  const r=await run('xrp',request);
  assert.equal(r.balance,'1.000001');
  assert.equal(r.validatedLedger,100);
  assert.equal(r.historySource,'xrpl-cluster');
  assert.equal(r.corroboration,'stale');
  assert.equal(r.sources[1].status,'partial');
  assert.match(r.sources[1].detail,/10 ledgers/);
  assert.equal(r.transactions[0].amount,'0.000123');
  assert.equal(r.transactions[0].fee,'0.000012');
  assert.equal(r.transactions[0].destinationTag,0);
  assert.equal(r.transactions[0].partialPaymentEnabled,true);
  assert.equal(r.transactions[1].status,'failed');
  assert.equal(r.transactions[1].amount,null);
  assert.equal(r.tokenTransfers[0].amount,'1.1');
  assert.equal(r.tokens[0].balance,'0.00000012');
  assert.equal(r.trustLineCount,2);
  assert.equal(r.issuedObligations[0].balance,'2');
  assert.equal(calls.find(c=>c.method==='account_lines'&&c.args.marker).args.ledger_index,100);
  assert.equal(calls.find(c=>c.method==='account_tx').args.limit,200);
  assert.equal(r.historyStatus,'more');
  assert.equal(r.historyComplete,false);
  assert.equal(r.historyCoverage.terminal,false);
  assert.equal(r.historyCoverage.records,3);
  assert.equal(r.nextCursor,'80:1:1:100');
  const older=await run('xrp',request,r.nextCursor);
  assert.deepEqual(calls.at(-1).args.marker,{ledger:80,seq:1});
  assert.equal(calls.at(-1).args.ledger_index_min,1);
  assert.equal(calls.at(-1).args.ledger_index_max,100);
  assert.equal(older.nextCursor,null);
  assert.equal(older.historyComplete,true);
  assert.equal(older.historyStatus,'complete');
  assert.equal(older.historyCoverage.terminal,true);
});
test('newer backup and recovery from upstream outage retain source-specific history markers',async()=>{
  for(const opt of [{backup:105},{skip:true}]){
    const {request,calls}=xrpl(opt);
    const r=await run('xrp',request);
    assert.equal(r.balance,'5.000001');
    assert.equal(r.historySource,'honeycluster');
    assert.equal(r.nextCursor,'h:80:1:1:'+(opt.backup||90));
    await run('xrp',request,r.nextCursor);
    assert.equal(calls.at(-1).second,true);
    assert.doesNotMatch(JSON.stringify(r),/private/);
  }
});
test('identical ledger indices with conflicting balances flag both sources',async()=>{
  const r=await run('xrp',xrpl({backup:100}).request);
  assert.equal(r.corroboration,'mismatch');
  assert.ok(r.sources.every(s=>s.status==='partial'));
});
test('XRP rejects invalid pagination and unvalidated data',async()=>{
  await assert.rejects(run('xrp',()=>{},'../tx'));
  const r=await run('xrp',async()=>({result:{validated:false,status:'success'}}));
  assert.equal(r.balance,null);
  assert.equal(r.historyComplete,false);
  assert.equal(r.historyStatus,'error');
  assert.equal(r.historyCoverage.terminal,false);
  assert.ok(r.sources.every(s=>s.status==='error'));
});
test('XRP does not report end of history on outages, stalled cursors or changed ranges',async()=>{
  const current='80:1:1:100';
  const invalid=await run('xrp',async()=>{throw Object.assign(new Error('busy'),{status:429})},current);
  assert.equal(invalid.historyStatus,'error');
  assert.equal(invalid.historyComplete,false);
  assert.equal(invalid.historyCoverage.terminal,false);
  const {request}=xrpl();
  const stale=await run('xrp',async (...args)=>{
    const res=await request(...args);
    res.result.marker={ledger:80,seq:1};
    return res;
  },current);
  assert.equal(stale.historyStatus,'partial');
  assert.equal(stale.nextCursor,null);
  assert.equal(stale.historyCoverage.terminal,false);
  const changed=await run('xrp',xrpl({main:101}).request,current);
  assert.equal(changed.historyStatus,'error');
  assert.equal(changed.historyCoverage.validated,false);
});
test('XRP dropping a malformed row prevents a false complete result',async()=>{
  const {request}=xrpl();
  const page=await run('xrp',async(...args)=>{
    const res=await request(...args);
    res.result.transactions[0].validated=false;
    return res;
  },'80:1:1:100');
  assert.equal(page.historyCoverage.skipped,1);
  assert.equal(page.historyCoverage.records,2);
  assert.equal(page.historyCoverage.terminal,true);
  assert.equal(page.historyStatus,'partial');
  assert.equal(page.historyComplete,false);
});
test('BCH mixed inputs never assign the net change to an individual recipient',async()=>{
  const address=addresses.bitcoincash;
  const r=await run('bitcoincash',async url=>url.endsWith('/balance')?{address,confirmed:25,txs:2}:
    [{txid:hash,fee:3,block:{height:2},time:1700000000,inputs:[{address,value:100},{address:'unknown',value:50}],
      outputs:[{address,value:25},{address:'other',value:122}]}]);
  assert.equal(r.balance,'0.00000025');
  assert.equal(r.transactions[0].amount,'0.00000075');
  assert.equal(r.transactions[0].peer,null);
});
test('BlockCypher confirms exact units and keeps pending transactions separate',async()=>{
  const address=addresses.litecoin;
  const r=await run('litecoin',async()=>({address,balance:123,n_tx:2,hasMore:true,unconfirmed_n_tx:1,
    txs:[{hash,confirmations:0,vin_sz:1,vout_sz:1,block_height:-1,
      inputs:[{addresses:['LRiqdLyXu4dKmcixP8iJC7W5q5bJzJKmi7'],output_value:90}],
      outputs:[{addresses:[address],value:80}]}]}));
  assert.equal(r.transactions[0].status,'pending');
  assert.equal(r.transactions[0].amount,'0.0000008');
  assert.equal(r.balance,'0.00000123');
});
test('Stellar issued payments and native amounts remain distinct',async()=>{
  const address=addresses.stellar;
  const r=await run('stellar',async url=>url.includes('payments?')?{_embedded:{records:[
    {transaction_hash:hash,asset_type:'credit_alphanum4',to:address,amount:'1.0000001',asset_code:'USD',
      type:'payment',transaction_successful:true}
  ]}}:{account_id:address,balances:[{asset_type:'native',balance:'0.001'}]});
  assert.equal(r.balance,'0.001');
  assert.equal(r.transactions.length,0);
  assert.equal(r.tokenTransfers[0].amount,'1.0000001');
});
test('Cardano retains history metadata if the detail endpoint fails',async()=>{
  const r=await run('cardano',async url=>{
    if(url.includes('address_txs'))return [{tx_hash:hash,block_height:10,block_time:1700000000}];
    if(url.includes('address_assets'))return [];
    if(url.includes('address_info'))return [{address:addresses.cardano,balance:'1000000'}];
    throw new Error('offline');
  });
  assert.equal(r.balance,'1');
  assert.equal(r.transactions[0].amount,null);
  assert.equal(r.sources[0].status,'partial');
});
test('Tezos and Hedera distinguish unknown fields from zero',async()=>{
  const tezos=await run('tezos',async url=>url.includes('/accounts/')?{address:addresses.tezos,balance:0}:[]);
  assert.equal(tezos.balance,'0');
  assert.match(tezos.sources[0].detail,/Powered by TzKT API/);
  const hedera=await run('hedera',async url=>url.includes('/transactions')?{transactions:[]}:
    url.includes('/tokens')?{tokens:[]}:{account:addresses.hedera,balance:{balance:123}});
  assert.equal(hedera.balance,'0.00000123');
});
test('Algorand and TON paged records use controlled RPC targets and exact balances',async()=>{
  const algo=await run('algorand',async url=>url.includes('transactions?')?{transactions:[],'next-token':'ABC=='}:
    {account:{address:addresses.algorand,amount:2000000}});
  assert.equal(algo.nextCursor,'ABC==');
  const ton=await run('ton',async url=>{
    assert.ok(url.includes('end_lt=34'));
    return {transactions:[{hash:Buffer.alloc(32).toString('base64'),account:'0:'+'0'.repeat(64),lt:'33',
      finality:'finalized',account_state_before:{balance:'1000000000'},account_state_after:{balance:'999999999'}}]};
  },'34');
  assert.equal(ton.transactions[0].amount,'0.000000001');
  assert.equal(ton.transactions[0].direction,'out');
});
