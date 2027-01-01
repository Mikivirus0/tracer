'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {attribution,goPlus}=require('../lib/intelligence.cjs');
const {base58,lookup,validateTron,units}=require('../lib/tron.cjs');
const {identify}=require('../server.cjs');
const address='0x'+'1'.repeat(40);
test('CryptoLabel requires a matching response and keeps labels separate from risk findings',async()=>{
 const result=await attribution({address,chain:'ethereum',request:async()=>({query:{chain:'ethereum'},address:{value:address},entity:{category:'exchange',name:'Example'},labels:[{readableType:'Deposit',readableStatus:'Active'}]})});
 assert.equal(result.entity,'Example');assert.equal(result.roles[0].name,'Deposit');assert.equal(result.findings,undefined);
 const wrong=await attribution({address,chain:'ethereum',request:async()=>({query:{chain:'tron'},address:{value:address},labels:[]})});
 assert.equal(wrong.sources[0].status,'error');
});
test('GoPlus ignores non-malicious code presence and records only returned labels',async()=>{
 const result=await goPlus({address,chain:'ethereum',request:async()=>({code:1,result:{phishing_activities:'1',contract_address:'1',mixer:'0'}})});
 assert.equal(result.findings.length,1);assert.match(result.findings[0].title,/Phishing/);
 assert.equal(result.sources[0].status,'partial');
});
test('missing GoPlus result never passes as an empty finding set',async()=>{
 for(const request of [async()=>({code:1,result:{}}),async()=>{throw Object.assign(Error(),{status:429})}]){
 const result=await goPlus({address,chain:'base',request});assert.equal(result.sources[0].status,'error');
 }
});
test('TRON format and raw amounts preserve exact units and reject invalid inputs',()=>{
// TRON fixtures encode a synthetic 20-byte payload with every byte set to 0x4b.
 const addr=base58('414b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b');
 assert.equal(addr,'TGqKsyQQBbxoDtaJbgsDqf8FWQeUWZ3HNr');
 assert.equal(validateTron(addr),true);assert.equal(validateTron(addr.slice(0,-1)+(addr.endsWith('r')?'s':'r')),false);
 assert.equal(identify(addr).chain,'tron');
 assert.equal(units(0),'0');assert.equal(units('1000010'),'1.00001');
 assert.equal(units('999999999999999999999999',9),'999999999999999.999999999');
 assert.equal(units(Number.MAX_SAFE_INTEGER+1),null);assert.equal(units('10',999),null);
});
test('TRON transfer parsing separates native and token events on a page',async()=>{
 const hex='41'+'ab'.repeat(20),other='41'+'cd'.repeat(20),addr=base58(hex);
 const request=async url=>{
 const data=url.includes('/trc20')?[{transaction_id:'d'.repeat(64),token_info:{address:base58(other),decimals:6,symbol:'TEST'},type:'Transfer',from:base58(other),to:addr,value:'1000001'}]:
 url.includes('/transactions')?[{txID:'a'.repeat(64),ret:[{contractRet:'SUCCESS',fee:14}],raw_data:{contract:[{type:'TransferContract',parameter:{value:{amount:5000000,owner_address:hex,to_address:other}}}]}}]:
 [{balance:1000000,trc20:[{[base58(other)]:'1400000'}]}];
 return {data,success:true,meta:{fingerprint:'test'}};
 };
 const r=await lookup({address:addr,request});
 assert.equal(r.balance,'1');assert.equal(r.transactions[0].amount,'5');assert.equal(r.transactions[0].direction,'out');
 assert.equal(r.tokenTransfers[0].direction,'in');assert.equal(r.tokenTransfers[0].amount,'1.000001');
 assert.equal(r.tokens[0].balance,'1.4');assert.deepEqual(JSON.parse(Buffer.from(r.nextCursor,'base64url')),[addr,'test','test']);assert.equal(r.sources[0].status,'ok');
 const seen=[];
 const next=await lookup({address:addr,cursor:r.nextCursor,request:async url=>{
  seen.push(url);return {success:true,data:[],meta:url.includes('/trc20')?{fingerprint:'token2'}:{}};
 }});
 assert.equal(seen.length,2);assert.ok(seen.every(s=>s.endsWith('fingerprint=test')));
 assert.deepEqual(JSON.parse(Buffer.from(next.nextCursor,'base64url')),[addr,null,'token2']);
 const end=await lookup({address:addr,cursor:next.nextCursor,request:async url=>{
  assert.ok(url.includes('/trc20?')&&url.endsWith('fingerprint=token2'));return {success:true,data:[],meta:{}};
 }});
 assert.equal(end.nextCursor,null);assert.equal(end.sources[0].status,'ok');
});
