'use strict';
const SavedRuns=(()=>{
 let db;
 async function databaseName(){
  // Use an existing archive in place when upgrading an older workspace.
  const current='tracer.runs',legacy='tracefold.runs';
  if(typeof indexedDB.databases==='function'){
   const names=(await indexedDB.databases()).map(d=>d.name);
   return names.includes(legacy)&&!names.includes(current)?legacy:current;
  }
  return settingsKey==='tracer.v1'?current:legacy;
 }
 function open(){
  return db??=databaseName().then(name=>new Promise((resolve,reject)=>{
   const req=indexedDB.open(name,1);
   req.onupgradeneeded=()=>{req.result.createObjectStore('runs');req.result.createObjectStore('pages')};
   req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
  }));
 }
 async function action(mode,run){
  const db=await open();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(['pages','runs'],mode);
   let value;
   tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(tx.error);
   run(tx.objectStore('pages'),tx.objectStore('runs'),v=>value=v);
  });
 }
 const range=id=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);
 const write=(d,p)=>action('readwrite',(pages,runs)=>{
   const r=d.run;
   const meta={id:r.id,address:d.address,chain:d.chain,at:d.checkedAt,updated:r.updated,more:!!d.nextCursor,pages:r.pages,rows:d.transactions.length+d.tokenTransfers.length,status:d.historyStatus};
   pages.add(p,[r.id,r.pages]);runs.put(meta,r.id);
 });
 const read=async id=>{
   const d=await action('readonly',(pages,_,finish)=>{
    let wallet;
    const cursor=pages.openCursor(range(id));
    cursor.onsuccess=()=>{
      const c=cursor.result;
      if(!c){finish(wallet);return}
      try{
       if(wallet)HistoryRun.append(wallet,c.value);
       else wallet=HistoryRun.start(c.value,NETWORKS[c.value.chain].history,id);
      }catch{cursor.transaction.abort();return}
      c.continue();
    }
   });
   if(!d)throw Error('Unavailable');
   d.run.stored=d.run.pages;d.run.restored=true;
   return d;
 };
 const list=()=>action('readonly',(_,runs,finish)=>{const q=runs.getAll();q.onsuccess=()=>finish(q.result.sort((a,b)=>b.updated.localeCompare(a.updated)))});
 const remove=id=>action('readwrite',(p,r)=>{if(id){p.delete(range(id));r.delete(id)}else{p.clear();r.clear()}});
 return {write,read,list,remove};
})();
let deepJob=null,assetKey='native',filters={},analysisCache=new WeakMap(),historyRender=0;
function analyzed(d){
 const a=analysisCache.get(d);
 if(a&&a.pages===d.run?.pages)return a.result;
 const result=analyzeLedger(d);analysisCache.set(d,{pages:d.run?.pages,result});return result;
}
function day(s){return s?String(s).slice(0,10):'—'}
const rowsCount=d=>d.transactions.length+d.tokenTransfers.length;
const scopeStatus=d=>d.run.running?'Retrieving history':d.nextCursor?(d.run.reason?'Paused':'More available'):d.run.kind==='none'?'Balances only':d.historyComplete?'End of provider history':'Limited coverage';
function resetRun(){
 stopRun();wideController?.abort();wideController=null;assetKey='native';filters={};
}
function stopRun(message='Paused by analyst'){
 if(deepJob){
   deepJob.controller.abort();deepJob.wallet.run.running=false;deepJob.wallet.run.reason=message;deepJob=null;
 }
}
function scopePanel(){
 const r=D.run;
 if(!r)return '';
 const warning=!!D.historyGaps.length||r.storageError;
 const status=D.nextCursor?(r.running?'<button class="btn" data-do="pauseRun">'+I('pause',14)+'Pause</button>':'<button class="btn primary" data-do="resumeRun">'+I('play',14)+'Retrieve all</button>'):'';
 return `<div class="depthStrip ${r.running?'fetching':warning?'limited':''}">
  <div><div class="depthTitle"><span class="depthDot"></span><strong>${scopeStatus(D)}</strong><b>${num(rowsCount(D),0)} records</b><b>${num(r.pages,0)} page${r.pages===1?'':'s'}</b><span>${day(r.first)} – ${day(r.last)} UTC</span></div>
  <div class="depthNote">${r.reason?esc(r.reason)+' · ':''}${r.storageError?'Storage unavailable · in memory only':r.stored?'Saved locally through page '+num(r.stored,0):'Current session'}${D.historyGaps.length?' · '+D.historyGaps.length+' coverage warning(s)':''}${r.restored?' · Saved snapshot':''}</div></div>
  <div class="row"><button class="textBtn" data-do="scope">Coverage ${I('info',14)}</button>${status}</div></div>`;
}
function refreshRun(d,force=false){
 if(D!==d||page!=='explore')return;
 const holder=$('#depth');
 if(holder)holder.innerHTML=scopePanel();
 const delay=rowsCount(d)>50000?18000:rowsCount(d)>10000?9000:3600;
 if(!$('#modal').open&&!document.activeElement?.matches('input,textarea,select')&&(force||Date.now()-historyRender>delay)){
   historyRender=Date.now();
   const scroll=window.scrollY;
   if(tab==='transactions'&&!force){$('#rows').innerHTML=rowTable(false);return}
   if(['assets','sources','peers'].includes(tab)&&!force)return;
   render();window.scrollTo(0,scroll);
 }
}
async function checkpoint(d,p){
 if(!saved.checkpoints||d.run.erased||d.run.storageError||d.run.stored+1!==d.run.pages)return;
 try{await SavedRuns.write(d,p);d.run.stored=d.run.pages}
 catch{d.run.storageError=true}
}
async function opened(p){
 const d=HistoryRun.start(p,NETWORKS[p.chain].history,crypto.randomUUID());
 D=d;assetFilter='';assetGroup='held';assetKey='native';filters={};resetTab();$('#address').value='';net='auto';
 if(saved.remember){saved.history=[record(D),...saved.history.filter(x=>key(x)!==key(D))].slice(0,50);persist()}
 $('#modal').close();render();window.scrollTo(0,0);
 if(evmIds.includes(d.chain)&&saved.sweep)scanPortfolio(d);
 await checkpoint(d,p);
 if(D!==d)return;
 if(saved.deep&&d.nextCursor&&!d.run.reason&&!deepJob)runAll(d);
 else refreshRun(d);
}
async function runAll(d,one=false){
 if(!d.nextCursor||deepJob||D!==d)return;
 const job=deepJob={controller:new AbortController(),wallet:d};
 d.run.running=true;d.run.reason='';
 refreshRun(d);historyRender=Date.now();
 try{
  while(d.nextCursor&&d===D&&deepJob===job){
   const delay=d.chain==='solana'?3800:d.chain==='tron'?1550:NETWORKS[d.chain].family==='Cosmos SDK'?2200:NETWORKS[d.chain].family==='EVM'?1800:1000;
   await new Promise(ok=>setTimeout(ok,delay));
   if(deepJob!==job||d!==D)return;
   let p;
   for(let attempt=0;;attempt++){
     try{
       p=await fetchWallet(d.address,d.chain,d.nextCursor,job.controller.signal);
       if(deepJob!==job||d!==D)return;
       HistoryRun.append(d,p);
       break;
     }catch(error){
       if(error.name==='AbortError'||attempt>=2||!/Page unavailable|interrupted|Failed to fetch|did not finish/.test(error.message))throw error;
       const seconds=attempt===0?6:20;
       d.run.reason='No page returned. Retrying the same position in '+seconds+' seconds';
       refreshRun(d);
       await new Promise(ok=>setTimeout(ok,seconds*1000));
       if(deepJob!==job||d!==D)return;
       d.run.reason='Retrying the same position';refreshRun(d);
     }
   }
   await checkpoint(d,p);
   if(deepJob!==job||d!==D)return;
   const throttled=p.sources.some(s=>/rate limit|throttl|HTTP 429/i.test(s.detail));
   if(d.nextCursor&&throttled){d.run.reason='Rate limit reported. Allow the provider to recover before resuming.';break}
   if(d.nextCursor&&p.historyGaps?.some(g=>/request failed|temporarily unavailable|retry/i.test(g))){d.run.reason='A stream failed. Review coverage and resume.';break}
   if(one)break;
   refreshRun(d);
  }
 }catch(e){if(e.name!=='AbortError')d.run.reason=e.message||'Connection interrupted. Resume to retry.'}
 finally{
   if(deepJob===job){d.run.running=false;deepJob=null;refreshRun(d,true)}
 }
}
function coverageDialog(){
 const r=D.run;const coverage=D.historyCoverage;
 modal('History coverage',`<div class="prose"><h2>${scopeStatus(D)}</h2><p>${num(rowsCount(D),0)} rows across ${num(r.pages,0)} pages · ${num(r.duplicates,0)} overlapping rows removed. Times span ${stamp(r.first)} to ${stamp(r.last)}. Last page retrieved ${stamp(r.updated)}.</p>
 ${coverage?.validated?`<p>Validated ledger range requested from ${num(coverage.ledgerMin,0)} to ${num(coverage.ledgerMax,0)}. The earliest returned payment can be newer.</p>`:''}
 <p>${D.nextCursor?'A provider continuation remains. Keep this tab open to retrieve the remaining indexed pages.':'There is no next marker available.'} Providers can prune history, omit transfer classes, change indexes or return gaps. An exhausted index does not certify the entire lifetime of a wallet.</p>
 ${[r.reason,...D.historyGaps,...(D.notes||[])].filter(Boolean).map(n=>`<p>${esc(n)}</p>`).join('')}
 <h2>Page log</h2><p>Recent 50 pages shown. The investigation JSON includes every page summary and source status.</p></div>
 <div class="scroller"><table><thead><tr><th>Page</th><th>Retrieved</th><th>Rows added</th><th>Checks with issues</th></tr></thead><tbody>${r.log.slice(-50).reverse().map(p=>`<tr><td>${p.page}</td><td>${stamp(p.checkedAt)}</td><td>${p.added} / ${p.received}</td><td>${p.checks.filter(c=>c.status!=='ok').map(c=>esc(c.id)).join(', ')||'—'}</td></tr>`).join('')}</tbody></table></div>`,true);
}
async function showArchives(){
 const box=$('#archives');if(!box)return;
 try{
   const savedRuns=await SavedRuns.list();
   box.innerHTML=savedRuns.length?savedRuns.map(m=>`<section class="entry">${chainIcon(m.chain,36)}<div><h3>${short(m.address,10,7)} · ${esc(chainNames[m.chain])}</h3><p>${num(m.rows,0)} rows · ${num(m.pages,0)} pages · ${stamp(m.updated)} · ${m.more?'Paused at checkpoint':m.status==='end'?'End of provider history':'Limited coverage'}</p></div>
   <div class="actions"><button class="btn" data-do="restoreRun" data-val="${esc(m.id)}">Open</button>${iconBtn('deleteRun','trash-2','Remove saved history','data-val="'+esc(m.id)+'"')}</div></section>`).join(''):blank('No archived investigations','Start a lookup with checkpoints enabled in Settings.');
 }catch{box.innerHTML=blank('Browser storage unavailable','Allow local browser storage to save investigation pages.')}
}
function archives(){
 queueMicrotask(showArchives);
 return heading('Investigations','Saved history pages on this device. Open an investigation to resume it or compare wallets.')+
 `<section class="card" id="archives"></section><section class="card prose"><h2>Saved scope</h2><p>Each checkpoint contains the selected network’s normalized ledger records, source checks and screening results. Live EVM sweeps and manual contract checks stay separate. Opened snapshots retain the original source dates. Start a new search to retrieve recent activity and recheck lists.</p><button class="btn danger" data-do="clearRuns">Erase archived investigations</button></section>`;
}
async function restore(id){
 if(controller)return;
 resetRun();modal('Opening investigation','<p class="message">Reading saved ledger pages…</p>');
 try{
   const d=await SavedRuns.read(id);
   if(!$('#modal').open)return;
   D=d;resetTab();assetGroup='held';assetFilter='';$('#address').value='';net='auto';$('#modal').close();nav('explore');
 }catch{$('#modal').close();toast('Unable to open the selected investigation.')}
}


function reportTable(columns,rows,empty){
 return rows.length?`<div class="scroller reportScroll"><table><thead><tr>${columns.map(c=>'<th>'+esc(c)+'</th>').join('')}</tr></thead><tbody>${rows.map(cells=>'<tr>'+cells.map(s=>'<td>'+s+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`:`<p class="hint">${esc(empty)}</p>`;
}
const fmtAmount=n=>{
 const [a,b]=String(n??'').split('.');
 if(!/^-?\d+$/.test(a))return '—';
 return '<span title="'+esc(n)+'">'+esc(a.replace(/\B(?=(\d{3})+(?!\d))/g,','))+(b?'.'+esc(b.slice(0,10))+(b.length>10?'…':''):'')+'</span>';
};
const reportMetric=(name,value,note)=>`<div><small>${esc(name)}</small><strong>${value}</strong><small>${esc(note)}</small></div>`;
const txLink=hash=>hash?`<button class="hash" data-do="related" data-val="${esc(hash)}">${short(hash,8,5)}</button>`:'—';
function flowReport(){
 const a=analyzed(D),g=a.assets.find(x=>x.key===assetKey)||a.assets[0];
 const comparison=`<section class="card"><div class="cardHead"><h2>Compare wallets</h2><button class="btn" data-do="compare">${I('network',16)}Choose investigation</button></div><p class="hint">Find direct payments and shared counterparties in two saved histories on this network.</p></section>`;
 const head=`<section class="card"><div class="cardHead"><h2>Financial intelligence</h2>
 <button class="textBtn" data-do="download" data-val="analysis">${I('download',15)}Export analysis</button></div>
 <div class="reportGrid">${reportMetric('Unique transactions',num(a.hashes,0),num(a.rows,0)+' activity rows')}${reportMetric('Active days',num(a.activeDays,0),'UTC calendar days')}${reportMetric('Counterparties',num(a.peerCount,0),'Resolved across assets')}${reportMetric('Failed transactions',num(a.failed,0),num(a.pending,0)+' pending')}</div>
 <p class="hint">${day(a.first)} – ${day(a.last)} UTC · ${esc(scopeStatus(D))}. Totals use confirmed incoming and outgoing movements in the retrieved pages. Net changes can include fees. Unidentified assets omitted from totals · ${num(a.unknownAssetRows,0)}.</p></section>`;
 if(!g)return head+comparison;
 const months=g.months.slice(-24),max=Math.max(1e-120,...months.flatMap(m=>[+m.received,+m.sent]));
 const chart=months.length?`<div class="monthGraph">${months.map(m=>`<div title="${esc(m.month)} · Received ${esc(m.received)} · Sent ${esc(m.sent)}"><div><i style="height:${100*Number(m.received)/max}%"></i><i style="height:${100*Number(m.sent)/max}%"></i></div><small>${esc(m.month.slice(2).replace('-','/'))}</small></div>`).join('')}</div>`:'';
 const assets=`<section class="card"><div class="cardHead"><h2>Asset flows</h2><select aria-label="Asset to analyze" id="assetReport">${a.assets.map((x,i)=>`<option value="${i}" ${x===g?'selected':''}>${esc(x.symbol)} · ${x.native?'Native':short(x.contract,9,7)} · ${x.rows} rows</option>`).join('')}</select></div>
 <div class="reportGrid">${reportMetric('Received',fmtAmount(g.received),num(g.inCount,0)+' inflows')}${reportMetric('Sent',fmtAmount(g.sent),num(g.outCount,0)+' outflows')}${reportMetric('Net flow',fmtAmount(g.net),g.symbol)}${reportMetric('Counterparties',num(g.peerCount,0),num(g.unresolved,0)+' transfers without peers')}</div>
 <p class="hint">${esc(g.symbol)} · ${g.native?esc(D.symbol)+' on '+esc(chainNames[D.chain]):'Contract or issuer '+esc(g.contract)} · ${g.missingAmount} missing amounts · ${g.undated} undated flows. Hover over rounded amounts for exact values.</p>
 <div class="cardHead"><h2>Monthly activity</h2><div class="legends"><span><i></i> Received</span><span>Sent <i></i></span></div></div>
 ${chart}${months.length?'<p class="hint">Most recent '+months.length+' active months · YY/MM · UTC</p>':''}
 ${reportTable(['Month','Received','Sent','Net','Transfers'],[...g.months].reverse().map(m=>[esc(m.month),fmtAmount(m.received),fmtAmount(m.sent),fmtAmount(m.net),num(m.inCount+m.outCount,0)]),'No dated flows.')}</section>`;
 const peers=`<section class="card"><div class="cardHead"><h2>Top counterparties · ${esc(g.symbol)}</h2><span>Top 20 by amount</span></div>
 ${reportTable(['Address','Received','Sent','Net','Transfers','Last seen'],g.peers.map(p=>[addressBtn(p.address),fmtAmount(p.received),fmtAmount(p.sent),fmtAmount(p.net),num(p.inCount+p.outCount,0),day(p.last)]),'No resolved peers in this asset.')}</section>`;
 const largest=`<section class="card"><div class="cardHead"><h2>Largest movements · ${esc(g.symbol)}</h2></div>
 ${reportTable(['Transaction','UTC time','Direction','Amount','Peer'],g.largest.map(t=>[txLink(t.hash),stamp(t.time),t.direction==='in'?'Received':'Sent',fmtAmount(t.amount),addressBtn(t.peer)]),'No amounts reported.')}</section>`;
 const tags=a.tags.length?`<section class="card"><div class="cardHead"><h2>XRP payment tags <em>${a.tags.length}</em></h2></div>
 <p class="hint">The 100 most frequent tags are shown here. A tag can route a payment at a shared service. Confirm attribution independently. Export analysis for every tag.</p>
 ${reportTable(['Tag','Type','Transactions','First seen','Last seen'],a.tags.slice(0,100).map(t=>[`<button class="hash" data-do="tagFilter" data-val="${esc(t.kind+':'+t.tag)}">${esc(t.tag)}</button>`,esc(t.kind),num(t.count,0),day(t.first),day(t.last)]),'')}</section>`:'';
 const patterns=a.patterns.filter(p=>p.key===g.key);
 const rules=`<section class="card"><div class="cardHead"><h2>Activity patterns · ${esc(g.symbol)}</h2></div><p class="hint">Review the strongest or latest example per rule. Fan-in and fan-out use five or more distinct peers in an hour. Return payments look for a transfer back to a peer within 24 hours and 5% of an inflow. Neither rule establishes intent or traces individual funds.</p>
 ${patterns.map(p=>`<section class="entry"><div class="tile">${I('activity',18)}</div><div><h3>${esc(p.title)}</h3><p>${esc(p.detail)}</p>${p.address?addressBtn(p.address):''} ${txLink(p.inboundHash||p.firstHash)} ${txLink(p.hash)}</div></section>`).join('')||'<p class="hint">No matching patterns in the retrieved activity.</p>'}</section>`;
 return head+assets+rules+comparison+peers+largest+tags;
}
async function compareAttempts(id){
 try{
  const wallet=D;
  if(!id){
    const list=(await SavedRuns.list()).filter(r=>r.chain===D.chain&&r.address!==D.address);
    modal('Compare wallet histories',`<p class="message">Select another saved ${esc(chainNames[D.chain])} investigation. Comparison runs locally using the retrieved records.</p>`+(list.length?list.map(m=>`<section class="entry">${chainIcon(m.chain,32)}<div><h3>${short(m.address,10,8)}</h3><p>${stamp(m.at)} · ${m.rows} rows</p></div><button data-do="compare" data-val="${esc(m.id)}" class="btn">Compare</button></section>`).join(''):blank('No other wallet saved','Search a second address on this network with checkpoints enabled. Then open Financial intel to compare it with this one.')));
    return;
  }
  const other=await SavedRuns.read(id);if(wallet!==D)return;
  const result=compareLedgers(wallet,other);
  const report={createdAt:new Date().toISOString(),scope:'Retrieved rows only. An address link does not establish common control.',left:{...record(wallet),rows:rowsCount(wallet),status:scopeStatus(wallet)},right:{...record(other),rows:rowsCount(other),status:scopeStatus(other)},...result};
  modal('Comparison · '+chainNames[wallet.chain],`<div class="prose"><h2>${short(wallet.address,9,6)} ↔ ${short(other.address,9,6)}</h2>
  <p>${report.left.rows} vs ${report.right.rows} activity rows · ${esc(report.left.status)} / ${esc(report.right.status)}. Amounts and directions use the first wallet’s perspective. Only resolved movements are included. Shared peers can be public services.</p>
  <p>Find paths uses the latest saved investigation for each other address on this network. This reads local data only.</p>
  <div class="row"><button class="btn primary" id="traceSaved">Find paths</button><button class="btn" id="saveComparison">Export full comparison</button></div></div><div id="savedPaths"></div><div class="prose"><h2>Direct transfers · ${result.direct.length}</h2><p>Showing up to 100 rows per table.</p></div>
  ${reportTable(['Transaction','Direction','Amount','UTC time'],result.direct.slice(0,100).map(t=>[external(t.url,short(t.hash),'hash')||short(t.hash),t.direction==='in'?'In':'Out',fmtAmount(t.amount)+' '+esc(t.symbol),stamp(t.time)]),'No direct payment found in the available rows.')}
  <div class="cardHead"><h2>Shared counterparties · ${result.shared.length}</h2></div>
  ${reportTable(['Address','First wallet','Second wallet','First seen','Last seen'],result.shared.slice(0,100).map(p=>[addressBtn(p.address),p.leftCount,p.rightCount,day(p.first),day(p.last)]),'No shared peer found in this scope.')}`,true);
  $('#traceSaved').onclick=()=>traceSaved(wallet,other,report);
  $('#saveComparison').onclick=()=>download(JSON.stringify(report,null,2),'comparison-'+wallet.chain+'.json');
 }catch{toast('Could not open saved history for comparison.')}
}
function filterFields(){
 return `<div class="moreFilters">${[['from','Start date · UTC','date'],['to','End date · UTC','date'],['low','Min. amount','number'],['high','Max. amount','number'],['tag','Payment tag','text']].map(([k,label,type])=>`<label>${label}<input type="${type}" ${type==='number'?'min="0" step="any"':''} data-field="${k}" value="${esc(filters[k]||'')}" placeholder="Any"></label>`).join('')}<button class="textBtn" data-do="resetFilters">Reset filters</button></div>`;
}
function filterTx(t){
 if(filters.from&&(!t.time||day(t.time)<filters.from)||filters.to&&(!t.time||day(t.time)>filters.to))return false;
 if(filters.low&&(t.amount==null||+t.amount<+filters.low)||filters.high&&(t.amount==null||+t.amount>+filters.high))return false;
 if(filters.tag){
   const tag=filters.tag.trim().toLowerCase(),a=String(t.sourceTag??''),b=String(t.destinationTag??'');
   if(![a,b,'source:'+a,'destination:'+b].includes(tag))return false;
 }
 return true;
}
function includeTx(t){
 return filterTx(t)&&(txKind==='all'||(txKind==='native'?!t.symbol:t.symbol))&&(txFilter==='all'||txFilter===t.direction||txFilter===t.status)&&
 (!query||[t.hash,t.peer,t.from,t.to,t.symbol,t.contract,t.method,t.symbol?null:D.symbol,t.sourceTag,t.destinationTag,t.currencyCode].some(s=>s!=null&&String(s).toLowerCase().includes(query.toLowerCase())));
}

async function traceSaved(wallet,other,report){
 const button=$('#traceSaved'),container=$('#savedPaths');button.disabled=true;button.textContent='Checking saved history…';
 try{
   const wallets=[wallet,other],seen=new Set(wallets.map(w=>w.address));
   for(const m of await SavedRuns.list()){
    if(!container.isConnected)return;
    if(m.chain!==wallet.chain||seen.has(m.address))continue;
    wallets.push(await SavedRuns.read(m.id));seen.add(m.address);
   }
   const forward=tracePayments(wallets,wallet.address,other.address);
   const reverse=tracePayments(wallets,other.address,wallet.address);
   const candidates=[...forward,...reverse];
   report.paths={scope:'One time-ordered path per asset in each direction. The same funds and common control cannot be inferred.',investigations:wallets.map(w=>({...record(w),rows:rowsCount(w),coverage:scopeStatus(w)})),candidates};
   const describe=p=>`<section class="traceResult"><b>${short(p.steps[0].from)} → ${short(p.steps.at(-1).to)} · ${esc(p.symbol)} · ${p.steps.length} transfer${p.steps.length===1?'':'s'}</b>
    ${p.contract?`<p>Contract or issuer · ${esc(p.contract)}</p>`:''}
    ${p.steps.map((s,i)=>`<div class="traceStep"><span>${i+1}</span><div><b title="${esc(s.from)}">${short(s.from,9,6)}</b> → <b title="${esc(s.to)}">${short(s.to,9,6)}</b><small>${stamp(s.time)} · ${fmtAmount(s.amount)} ${esc(p.symbol)}</small></div>${external(s.url,short(s.hash,9,5),'hash')||short(s.hash)}</div>`).join('')}</section>`;
   container.innerHTML=`<div class="prose"><h2>Candidate paths · ${candidates.length}</h2><p>Checked ${wallets.length} investigations. One earliest time-ordered route per asset and direction is shown. Amounts can differ. The same funds or common ownership cannot be inferred. Export the comparison to preserve the paths.</p></div>`+(candidates.map(describe).join('')||blank('No route found in these records','Other addresses or earlier records may be missing.'));
   button.textContent='Paths checked';
 }catch(e){button.disabled=false;button.textContent='Retry path search';container.innerHTML=blank('Path search unavailable','Check saved histories and available browser memory.')}
}
