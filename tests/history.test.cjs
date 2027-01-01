'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const history=require('../public/history.js'),{analyzeLedger}=require('../public/intel.js');
const time=(n=0)=>new Date(1750000000000+n*1000).toISOString();
const move=(n,direction='in',peer='a')=>({hash:'event'+n,amount:'5.00000001',status:'confirmed',peer,direction,time:time(n)});
const p=(ids,next,options={})=>({chain:'ethereum',symbol:'ETH',address:'address',transactions:ids.map(n=>move(n)),
  tokenTransfers:[],tokens:[],findings:[],sources:[{id:'rpc',status:'ok'}],checkedAt:time(),nextCursor:next,...options});
const start=first=>history.start(first,'indexed','run');
test('100,000 distinct activity rows with 500 pages reach an explicit provider end',()=>{
 const page=i=>p(Array.from({length:200},(_,j)=>100000-(200*i+j)),i===499?null:'page-'+(i+1));
 const d=start(page(0));
 for(let i=1;i<500;i++)history.append(d,page(i));
 assert.equal(d.transactions.length,100000);assert.equal(d.run.pages,500);assert.equal(d.run.first,time(1));
 assert.equal(d.run.last,time(100000));assert.equal(d.historyComplete,true);assert.equal(d.nextCursor,null);
 const all=analyzeLedger(d);assert.equal(all.hashes,100000);assert.equal(all.assets[0].received,'500000.001');
});
test('cyclic page pointers stop the scan and cannot claim history completion',()=>{
 const d=start(p([4,3],'A'));history.append(d,p([3,2],'B'));history.append(d,p([1],'A'));
 assert.equal(d.transactions.length,4);assert.equal(d.run.duplicates,1);assert.equal(d.nextCursor,null);
 assert.equal(d.historyComplete,false);assert.match(d.historyGaps[0],/repeated/);
});
test('two identical token events on one page and an overlapping next page',()=>{
 const t={...move(4),symbol:'ABC',contract:'Token',from:'a',to:'b'};
 const d=start(p([],'A',{tokenTransfers:[t,t]}));
 history.append(d,p([],null,{tokenTransfers:[t,t,{...t,hash:'different'}]}));
 assert.equal(d.tokenTransfers.length,3);assert.equal(d.run.duplicates,2);
});
test('a failed page leaves the marker intact and allows retry',()=>{
 const d=start(p([3],'A'));
 assert.throws(()=>history.append(d,p([],null,{sources:[{id:'ledger',status:'error'}]})),/unavailable/);
 assert.equal(d.nextCursor,'A');assert.equal(d.run.pages,1);assert.equal(d.transactions.length,1);
 assert.throws(()=>history.append(d,p([],null,{address:'another'})),/did not match/);
 history.append(d,p([2],null));assert.equal(d.historyStatus,'end');assert.equal(d.transactions.length,2);
});
test('unsupported and partially indexed chains retain warnings after a nominal page end',()=>{
 for(const kind of ['none','outgoing'])assert.equal(history.start(p([],null),kind,'run').historyComplete,false);
 const d=start(p([3],'one',{historyGaps:['Missing transfer page']}));
 history.append(d,p([2],null));assert.equal(d.historyComplete,false);assert.equal(d.historyGaps.length,1);
});
test('XRP page bounds and missed entries survive history accumulation',()=>{
 const xr=(ids,next,skipped)=>p(ids,next,{chain:'xrp',historyStatus:next?'partial':'complete',historyComplete:!next,
  historyCoverage:{validated:true,ledgerMin:10,ledgerMax:100,records:ids.length,skipped,oldestLedger:ids.at(-1),terminal:!next}});
 const d=start(xr([80,70],'after',1));history.append(d,xr([60],null,0));
 assert.equal(d.historyComplete,false);assert.equal(d.historyCoverage.records,3);assert.equal(d.historyCoverage.skipped,1);
 assert.equal(d.historyCoverage.oldestLedger,60);assert.equal(d.historyCoverage.terminal,true);
});
test('a provider can return empty pages with a legitimate continuation',()=>{
 const d=start(p([],'one'));history.append(d,p([],'two'));history.append(d,p([2],null));
 assert.equal(d.historyComplete,true);assert.equal(d.run.pages,3);assert.equal(d.transactions.length,1);
});
test('time indexed forwarding pairs exclude old receipts and same peers',()=>{
 assert.equal(history.forwarding([move(1),move(10,'out')]),undefined);
 assert.equal(history.forwarding([move(1),move(3602,'out','b')]),undefined);
 assert.equal(history.forwarding([move(1),move(3601,'out','b')])[0].hash,'event1');
});
