'use strict';
// A run consists of immutable provider pages, a deduplicated working view and a continuation.
const HistoryRun=(()=>{
 const cache=new WeakMap();
 function state(d){
   if(!cache.has(d))cache.set(d,{native:new Set(),events:new Map(),peers:new Set(),visited:new Set(),hits:new Set(),times:new Set()});
   return cache.get(d);
 }
 const fingerprint=t=>JSON.stringify([t.hash,t.logIndex??null,t.operationId??null,t.eventIndex??null,t.contract??null,t.from??null,t.to??null,t.amount??null,t.currencyCode??null,t.direction,t.peer]);
 const token=t=>JSON.stringify([t.contract,t.tokenId,t.currencyCode]);
 const id=t=>JSON.stringify([t.hash,t.operationId??t.eventIndex??null]);
 function validate(d,p){
   if(!p||!Array.isArray(p.transactions)||!Array.isArray(p.tokenTransfers)||!Array.isArray(p.sources)||p.address!==d.address||p.chain!==d.chain)throw Error('The next page did not match this search.');
   const issues=p.sources.filter(s=>!['ofac','uk','ransomwhere','ic3-bybit','screen','kraken','goplus','ens','cryptolabel'].includes(s.id));
   const throttled=issues.some(s=>/rate limit|HTTP 429|throttl/i.test(s.detail));
   if(p.historyStatus==='error'||p.sources.some(s=>s.id==='ledger')||!p.transactions.length&&!p.tokenTransfers.length&&!p.tokens?.length&&
      (issues.some(s=>s.status==='error')&&!issues.some(s=>s.status==='ok')||issues.some(s=>s.status==='partial'&&/history unavailable|unavailable or incomplete|rate limit|request failed/i.test(s.detail))||p.historyGaps?.some(s=>/failed|unavailable/i.test(s)))){
     throw Error(throttled?'Provider rate limit. Wait before resuming.':'Page unavailable. Resume to retry this position.');
   }
 }
 function start(p,kind,runId){
   const d={...p,sources:p.sources.map(s=>({...s})),transactions:[],tokenTransfers:[],findings:[],tokens:[...p.tokens],nextCursor:null,historyGaps:[],run:{id:runId,kind,pages:0,first:null,last:null,log:[],reason:'',running:false,duplicates:0,stored:0}};
   append(d,p,true);
   return d;
 }
 function append(d,p,first=false){
   if(!first)validate(d,p);
   const st=state(d),r=d.run,duplicatesBefore=r.duplicates;
   if(!first)st.visited.add(d.nextCursor);
   let added=0;
   const add=(t,to)=>{
    added++;to.push(t);
    if(t.peer&&t.peer!==d.address&&t.status==='confirmed'&&+t.amount>0)st.peers.add(t.peer);
    if(t.time&&Number.isFinite(Date.parse(t.time))){
      if(!r.first||t.time<r.first)r.first=t.time;
      if(!r.last||t.time>r.last)r.last=t.time;
    }
   };
   for(const t of p.transactions){
     const k=id(t);
     if(st.native.has(k)){r.duplicates++;continue}
     st.native.add(k);add(t,d.transactions);
   }
   // Same-valued event pairs without log indexes can appear within one transaction.
   const local=new Map();
   for(const t of p.tokenTransfers){
     const sig=fingerprint(t),rank=(local.get(sig)||0)+1;local.set(sig,rank);
     if(rank<=(st.events.get(sig)||0)){r.duplicates++;continue}
     st.events.set(sig,rank);add(t,d.tokenTransfers);
   }
   for(const f of p.findings){
    const k=JSON.stringify([f.sourceId,f.address,f.title,f.detail]);
    if(!st.hits.has(k)){st.hits.add(k);d.findings.push(f)}
   }
   d.peerCount=st.peers.size;
   if(!first){
     if(p.tokens.length)d.tokens=[...new Map([...p.tokens,...d.tokens].map(t=>[token(t),t])).values()];
     for(const item of p.sources){
       const prev=d.sources.find(v=>v.id===item.id);
       if(!prev){d.sources.push({...item});continue}
       if(item.status!=='ok'){prev.status='partial';prev.lastWarning=item.detail}
       prev.lastPageAt=p.checkedAt;
     }
   }
   r.pages++;r.updated=p.checkedAt;
   const gaps=new Set([...d.historyGaps,...(p.historyGaps||[])]);
   if(p.historyStatus==='partial'||p.historyStatus==='error')gaps.add('Provider reported incomplete history.');
   if(p.historyCoverage?.skipped)gaps.add('One or more unverified rows were skipped.');
   const src=p.sources.filter(s=>!['ofac','uk','ic3-bybit','ransomwhere','screen','kraken','goplus','cryptolabel','ens','lifi'].includes(s.id));
   for(const s of src){
     if(p.chain==='xrp'&&s.id!==p.historySource)continue;
     if((s.status==='error'||s.status==='partial')&&/unavailable|failed|incomplete|omitted|rate limit|throttl|truncat|unsupported|missing|deferred|page limit|invalid/i.test(s.detail))gaps.add(s.name+' reported partial results. Check the source log.');
   }
   r.log.push({page:r.pages,checkedAt:p.checkedAt,received:p.transactions.length+p.tokenTransfers.length,added,overlap:r.duplicates-duplicatesBefore,
     coverage:p.historyCoverage??null,checks:p.sources.map(s=>({id:s.id,status:s.status,detail:s.detail,checkedAt:s.checkedAt}))});
   d.nextCursor=p.nextCursor||null;
   if(d.nextCursor&&st.visited.has(d.nextCursor)){
     gaps.add('Provider repeated a page marker. Some history may be missing.');d.nextCursor=null;
   }
   if(d.nextCursor&&d.nextCursor.length>4096){gaps.add('Unsupported continuation marker.');d.nextCursor=null}
   if(r.kind==='none')gaps.add('The selected network has no history index.');
   if(r.kind==='outgoing')gaps.add('Only activity signed by this account is available.');
   if(r.kind==='key'&&p.sources.some(s=>s.status==='unconfigured'))gaps.add('A free Ankr key is required for this index.');
   if(p.chain==='bitcoin'&&!d.nextCursor&&Number.isSafeInteger(d.totalTx)&&d.transactions.filter(t=>t.status==='confirmed').length<d.totalTx)gaps.add('Explorer count exceeds the confirmed rows returned.');
   if(p.chain==='xrp'&&!p.historyCoverage?.validated)gaps.add('The ledger range was not verified.');
   if(p.chain==='xrp'&&p.historyCoverage){
     d.historyCoverage={...d.historyCoverage,oldestLedger:p.historyCoverage.oldestLedger??d.historyCoverage?.oldestLedger,
      terminal:p.historyCoverage.terminal,records:d.transactions.length+d.tokenTransfers.length,
      skipped:(first?0:d.historyCoverage?.skipped||0)+(p.historyCoverage.skipped||0)};
   }
   d.historyGaps=[...gaps];
   d.historyComplete=!d.nextCursor&&!gaps.size&&r.kind!=='none'&&(p.chain!=='xrp'||p.historyComplete===true);
   d.historyStatus=d.nextCursor?'more':d.historyComplete?'end':'partial';
   r.reason='';
   return added;
 }
 // A time-indexed queue avoids repeatedly scanning an entire history for pairs.
 function forwarding(rows){
   let head=0;
   const byValue=new Map(),q=[];
   for(const t of rows){
     const time=Date.parse(t.time),amount=+t.amount;
     if(!Number.isFinite(time)||!t.peer||!Number.isFinite(amount)||amount<=0)continue;
     while(head<q.length&&q[head].time<time-3600000){
       const v=q[head++];byValue.get(v.bin).delete(v);
     }
     const bin=Math.floor(Math.log2(amount));
     if(t.direction==='in'){
       if(!byValue.has(bin))byValue.set(bin,new Set());
       const v={time,t,bin};q.push(v);byValue.get(bin).add(v);
     }else if(t.direction==='out'){
       for(const i of [bin-1,bin,bin+1])for(const v of byValue.get(i)||[]){
         if(v.time<time&&v.t.peer!==t.peer&&amount>=+v.t.amount*.8&&amount<=+v.t.amount*1.2)return [v.t,t];
       }
     }
   }
 }
 return {start,append,forwarding};
})();
if(typeof module!=='undefined')module.exports=HistoryRun;
