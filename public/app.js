'use strict';
const $=q=>document.querySelector(q);
const esc=n=>String(n??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])).replace(/[\u202a-\u202e\u2066-\u2069]/g,'');
const I=(name,size=17)=>`<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]||ICONS.info}</svg>`;
const chainNames={auto:'Auto-detect',...Object.fromEntries(Object.entries(NETWORKS).map(([k,v])=>[k,v.name]))};
const explorers=Object.fromEntries(Object.entries(NETWORKS).map(([k,v])=>[k,v.explorerPrefix]));
const short=(s,n=6,m=4)=>s?esc(s.length>n+m+2?s.slice(0,n)+'…'+s.slice(-m):s):'—';
const num=(n,d=4,min=0)=>n==null||!Number.isFinite(+n)?'—':(+n!==0&&Math.abs(+n)<10**-d?'<'+(10**-d).toFixed(d):Number(n).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:min}));
const usd=n=>n==null||!Number.isFinite(+n)?'—':Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n);
const stamp=t=>t?new Date(t).toLocaleString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' UTC':'Unavailable';
const age=t=>{if(!t)return 'Time unknown';const m=Math.max(0,Math.floor((Date.now()-Date.parse(t))/60000));return m<1?'Just now':m<60?m+'m ago':m<1440?Math.floor(m/60)+'h ago':m<43200?Math.floor(m/1440)+'d ago':stamp(t).slice(0,11)};
const iconBtn=(action,name,title,ex='')=>`<button class="iconBtn" title="${esc(title)}" aria-label="${esc(title)}" data-do="${action}" ${ex}>${I(name)}</button>`;
const urlSafe=url=>typeof url==='string'&&/^https:\/\/[^/\s]+\/?/i.test(url);
const external=(url,label,cl='')=>urlSafe(url)?`<a class="${cl}" href="${esc(url)}" target="_blank" rel="noreferrer noopener">${label}</a>`:'';
const blank=(head,detail,icon='inbox')=>`<div class="blank">${I(icon,28)}<strong>${esc(head)}</strong><p>${esc(detail)}</p></div>`;
const chainIcon=(name,size=32)=>!['auto','ethereum','bitcoin'].includes(name)?mark(name,size):`<span class="coin ${esc(name)}" style="width:${size}px;height:${size}px">${name==='ethereum'?`<svg viewBox="0 0 32 32" width="85%" height="85%" aria-hidden="true"><path fill="#829bec" d="M16 1 6.8 16.2 16 12.2Z"/><path fill="#435abe" d="M16 1v11.2l9.2 4Z"/><path fill="#627ce0" d="m6.8 16.2 9.2 5.3v-9.3Z"/><path fill="#303f9b" d="M16 12.2v9.3l9.2-5.3Z"/><path fill="#829bec" d="M6.8 18 16 31v-7.6Z"/><path fill="#435abe" d="M25.2 18 16 31v-7.6Z"/></svg>`:name==='bitcoin'?I('bitcoin',size*.7):name==='auto'?I('globe',size*.74):`<b style="font-size:${size*.32}px">${({base:'B',arbitrum:'ARB',solana:'SOL',tron:'TRX',optimism:'OP'})[name]||''}</b>`}</span>`;
function avatar(address,size=30){
  let seed=0;
  for(const c of String(address))seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  const color=seed%355;
  let blocks='';
  for(let i=0;i<15;i++)if((seed>>i)&1){
    for(const x of new Set([i%3,4-i%3]))blocks+=`<rect x="${x*6+1}" y="${Math.floor(i/3)*6+1}" width="6" height="6" fill="hsl(${color} 63% 56%)"/>`;
  }
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${'hsl('+color+' 72% 89%)'}"><svg width="100%" height="100%" viewBox="0 0 32 32">${blocks}</svg></span>`;
}
const emptyWallet=()=>({sources:[],networks:[],tokens:[],address:null});
let D=emptyWallet(),page='explore',tab='overview',period='all',net='auto',txKind='all',txFilter='all',query='',pageNo=0,config={},controller=null,selectedCase=null,shownRows=[],graphZoom=false,sortNewest=true;
const defaultState={deep:true,checkpoints:true,agency:[],watches:[],history:[],cases:[],alerts:[],monitor:false,remember:true,sweep:true};
let saved;
// Keep existing data in its original browser storage without making an extra copy.
let settingsKey='tracer.v1';
try{
 if(localStorage.getItem(settingsKey)===null&&localStorage.getItem('tracefold.v1')!==null)settingsKey='tracefold.v1';
 saved={...defaultState,...JSON.parse(localStorage.getItem(settingsKey))};
}catch{saved={...defaultState}}
if(!Array.isArray(saved.agency))saved.agency=[];
for(const name of ['cases','alerts','history','watches'])saved[name]=saved[name].filter(d=>!d.demo&&NETWORKS[d.chain]);
function persist(){try{localStorage.setItem(settingsKey,JSON.stringify(saved));return true}catch{toast('Storage unavailable. Changes will last only for this session.');return false}}
const key=d=>d.chain+':'+d.address;
const record=d=>({address:d.address,chain:d.chain,checkedAt:d.checkedAt});
const statusText={ok:'Checked',error:'Unavailable',partial:'Partial',unconfigured:'Key needed'};
let toastTimer;
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3100)}
function modal(title,body,wide=false){
 const m=$('#modal');m.className=wide?'wide':'';
 m.innerHTML=`<div class="dialogHead"><h2 id="dialogTitle">${esc(title)}</h2>${iconBtn('close','x','Close dialog')}</div><div class="dialogBody">${body}</div>`;
 if(!m.open)m.showModal();
}
function popup(el,html){
 const p=$('#popup');p.innerHTML=html;p.hidden=false;
 const r=el.getBoundingClientRect();
 p.style.left=Math.max(10,Math.min(r.right-p.offsetWidth,innerWidth-p.offsetWidth-12))+'px';
 p.style.top=Math.max(8,Math.min(r.bottom+7,innerHeight-p.offsetHeight-8))+'px';
}
const selectedTx=()=>D.transactions.filter(t=>t.status==='confirmed'&&['in','out'].includes(t.direction)&&t.amount!=null&&+t.amount>0&&
 (period==='all'||t.time&&Date.parse(D.checkedAt)-Date.parse(t.time)<=Number(period)*86400000));
function combine(rows){
 const map=new Map();
 for(const t of rows){
  if(!t.peer)continue;
  const amount=Number(t.peerAmount??t.amount);
  if(!Number.isFinite(amount)||amount<=0)continue;
  if(!map.has(t.peer))map.set(t.peer,{address:t.peer,in:0,out:0,count:0,last:t.time});
  const item=map.get(t.peer);item[t.direction]+=amount;item.count++;
  if(t.time>item.last)item.last=t.time;
 }
 return [...map.values()].sort((a,b)=>(b.in+b.out)-(a.in+a.out));
}
const sum=(rows,dir)=>rows.reduce((s,t)=>s+(t.direction===dir?Number(t.amount):0),0);
const signalsCache=new WeakMap();
function signals(d){const cached=signalsCache.get(d);if(cached&&cached.count===d.transactions.length)return cached.list;const list=makeSignals(d);signalsCache.set(d,{count:d.transactions.length,list});return list}
function makeSignals(d){
 const rows=d.transactions.filter(t=>t.status==='confirmed'&&+t.amount>0&&['in','out'].includes(t.direction)).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
 const out=rows.filter(t=>t.direction==='out'&&t.peer),list=[];
 const pair=HistoryRun.forwarding(rows);
 if(pair){
  const [r,t]=pair;
  const mins=Math.ceil((Date.parse(t.time)-Date.parse(r.time))/60000);
  list.push({title:'Rapid forwarding pattern',detail:num(r.amount,8)+' '+d.symbol+' came in. About '+mins+' minutes later, '+num(t.amount,8)+' '+d.symbol+' went to a different address. Timing alone cannot link the funds.',hash:t.hash,inboundHash:r.hash});
 }
 const top=combine(out).sort((a,b)=>b.out-a.out)[0];
 const share=top?.out/sum(rows,'out');
 if(out.length>=5&&share>=.55)list.push({title:'Concentrated outflows',detail:num(share*100,1)+'% of outgoing native value in the loaded records went to one peer. This rule requires at least five transfers with identified peers and a share of 55% or more.',address:top.address});
 return list.map(f=>({...f,sourceId:'local',relationship:'pattern'}));
}
const findings=()=>[...D.findings,...agencyHits(D),...signals(D)];
const checks=()=>D.sources.filter(s=>['ofac','uk','ransomwhere','goplus','screen','ic3-bybit','fbi-stake'].includes(s.id));
const srcName=id=>id==='agency'?'Agency list':id==='local'?'Activity rule':D.sources.find(s=>s.id===id)?.name||id;
const label=a=>short(a);
const addressBtn=(a,size=24)=>a?`<button class="peer" data-do="peer" data-val="${esc(a)}" title="${esc(a)}">${avatar(a,size)}<span>${label(a)}</span></button>`:'—';
function assessment(){
 const results=findings();
 const gaps=checks().some(s=>s.status!=='ok')||!checks().length;
 if(results.some(x=>x.relationship==='direct'&&x.scope==='chain'&&x.sourceId==='ofac'))return ['Priority',3,'Check identifier'];
 if(results.some(x=>x.relationship!=='pattern'))return ['Elevated',2,'Verify source'];
 if(results.length)return ['Review',1,'Review activity'];
 if(D.nextCursor||D.historyGaps?.length||gaps||!D.transactions.length||D.sources.some(s=>['routescan','ankr','ledger','trongrid','solana-rpc'].includes(s.id)&&s.status!=='ok'))return ['Limited',-1,'Coverage gaps'];
 return ['Routine',0,'No observed flags'];
}


const chainEntries=Object.entries(NETWORKS);
const evmIds=chainEntries.filter(([,n])=>n.family==='EVM').map(([key])=>key);
const featured=['bitcoin','ethereum','xrp','solana','tron','bsc','polygon','base','arbitrum','avalanche','optimism','cosmos','litecoin','dogecoin','cardano','stellar','ton','polkadot','sui','aptos','near'];
const ordered=chainEntries.sort(([k,a],[p,b])=>(featured.includes(k)?featured.indexOf(k):999)-(featured.includes(p)?featured.indexOf(p):999)||a.name.localeCompare(b.name));
const icons={
 cosmos:['#252946','<g fill="none" stroke="#c4cef9" stroke-width="1.1">'+[0,60,120].map(a=>'<ellipse cx="16" cy="16" rx="12.7" ry="4.9" transform="rotate('+a+' 16 16)"/>').join('')+'</g><circle cx="16" cy="16" r="2.5" fill="white"/>'],
 dogecoin:['#b6943c','<path fill="none" stroke="white" stroke-width="3.4" d="M11 7h5a9 9 0 0 1 0 18h-5Z"/><path stroke="white" stroke-width="2" d="M6 16h12"/>'],
 stellar:['#131824','<g fill="none" stroke="white" stroke-width="2.2"><path d="M6.4 17A10 10 0 0 1 23 9M25.6 15A10 10 0 0 1 9 23M3 20 28 7M4 25 29 12"/></g>'],
 cardano:['#1458b8','<g fill="white">'+Array.from({length:6},(_,i)=>'<g transform="rotate('+i*60+' 16 16)"><circle cx="16" cy="11.2" r="1.9"/><circle cx="16" cy="3.6" r=".9"/><circle cx="20.6" cy="8" r="1.2"/></g>').join('')+'</g>'],
 arbitrum:['#213147','<path d="M16 3 27 9v14l-11 6-11-6V9Z" stroke="#b2c3d5" fill="none" stroke-width="1.5"/><path fill="#fff" d="M7 23 14 9h3l-7.6 15.5zM11 25l7.7-16h3L13.2 26Z"/><path fill="#35a6ec" d="m16 23 2-4 3.3 6.4-3.2 1.7zm3-6 2-4 4.5 9.4-3 1.8z"/>'],
 optimism:['#ed233d','<text x="16" y="21" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-style="italic" font-size="14" fill="#fff">OP</text>'],
 xrp:['#202c3c','<path d="m5 6 7 7q4 4 8 0l7-7M5 26l7-7q4-4 8 0l7 7" fill="none" stroke="white" stroke-width="2.8"/>'],
 solana:['#151a25','<path fill="#5cf1bf" d="M7 6h21l-4 5H3Z"/><path fill="#72bbf3" d="M3 14h21l4 5H7Z"/><path fill="#b77bfb" d="M7 22h21l-4 5H3Z"/>'],
 bsc:['#f2b516','<path fill="white" d="m16 3 8 8-3 3-5-5-5 5-3-3zm0 26-8-8 3-3 5 5 5-5 3 3zm-13-13 3-3 3 3-3 3zm10 0 3-3 3 3-3 3zm10 0 3-3 3 3-3 3z"/>'],
 tron:['#e63144','<path fill="none" stroke="white" stroke-width="1.45" stroke-linejoin="round" d="M5 5 24 8 28 13 15 28 5 5 16 15 28 13M15 28l1-13 8-7"/>'],
 polygon:['#7e47df','<path fill="none" stroke="white" stroke-width="2.8" stroke-linejoin="round" d="M14 13 9 10l-6 4v7l6 3 14-9 6 3v-7l-6-3-14 9M17 19l6 3 6-4"/>'],
 avalanche:['#e84142','<path fill="#fff" d="m16 4 4 8-7 13H4zm6 12 5 9H17z"/>'],
 base:['#2458f5','<path fill="#fff" d="M4 15a12 12 0 1 1 0 2h15v-2Z"/>'],
 litecoin:['#3664b6','<path fill="#fff" d="M14 5h5l-3 10 5-2-.6 2-5 2-1 4h9l-1.3 5H7l2.4-7-3 .9.7-2.2 3-.9z"/>']
};
function mark(name,size){
 if(icons[name])return `<span class="coin" style="width:${size}px;height:${size}px;background:${icons[name][0]}"><svg width="93%" height="93%" viewBox="0 0 32 32" aria-hidden="true">${icons[name][1]}</svg></span>`;
 const letters=({optimism:'OP',arbitrum:'ARB'})[name]||(NETWORKS[name]?.symbol||name).slice(0,3).toUpperCase();
 const hue=[...name].reduce((v,c)=>v*7+c.charCodeAt(0),0)%340;
 return `<span class="coin" style="width:${size}px;height:${size}px;background:hsl(${hue},48%,44%);color:white;font-size:${size*.32}px;font-weight:670">${esc(letters)}</span>`;
}
function radar(){
 const marks=[['bitcoin',89,25,50],['ethereum',24,58,54],['xrp',51,14,38],['solana',69,83,43],['tron',9,22,35],['bsc',90,65,29],['polygon',37,88,29]];
 return `<div class="radarArt" aria-hidden="true"><svg class="radarGrid" viewBox="0 0 400 266" preserveAspectRatio="xMidYMid slice"><g stroke="#72bbaf" fill="none"><circle cx="200" cy="133" r="64" opacity=".47"/><circle cx="200" cy="133" r="102" stroke-dasharray="3 5" opacity=".62"/><circle cx="200" cy="133" r="151" opacity=".32"/><circle cx="200" cy="133" r="193" opacity=".22"/></g><g stroke="#61ac9b" opacity=".65" stroke-width="1.2" stroke-dasharray="3 4"><path d="M200 133 356 66M200 133 96 154M200 133 204 37M200 133 276 221M200 133 36 58M200 133 360 173M200 133 148 235"/></g><g fill="#31ad99"><circle cx="54" cy="97" r="4"/><circle cx="275" cy="64" r="4"/><circle cx="297" cy="160" r="3"/><circle cx="123" cy="67" r="3"/><circle cx="183" cy="195" r="4"/></g></svg>
 <span class="radarCore"><img src="mark.svg" alt=""></span>${marks.map(([n,x,y,size])=>`<span class="planet" style="left:${x}%;top:${y}%">${chainIcon(n,size)}</span>`).join('')}</div>`;
}
function directoryRows(items){
 return items.map(([k,n])=>`<button data-do="pickNetwork" data-val="${esc(k)}" class="networkTile ${net===k?'chosen':''}">${chainIcon(k,36)}<div><b>${esc(n.name)}</b><small>${esc(n.symbol)} · ${esc(n.family==='Other'?n.tokens||'Mainnet':n.family)}</small></div>${I(net===k?'check':'chevron-right',15)}</button>`).join('');
}
function landing(){
 return `<section class="card welcome"><div class="hello"><div class="eyebrow"><span></span>WALLET INTELLIGENCE</div>
 <h1>Investigate a wallet</h1><p>Check balances, trace transfers and screen a public address against available intelligence sources.</p>
 <button class="btn primary" data-do="focus">${I('search',17)}Enter wallet address <kbd>/</kbd></button>
 <div class="helloStats"><span><b>${chainEntries.length}</b> network configurations</span><span><b>${evmIds.length}</b> EVM networks</span></div></div>${radar()}</section>
 <section class="directory"><div class="pageHead"><div><h2>Network directory</h2><p>Use auto-detect above or select a network to start.</p></div>
 <div class="actions"><label class="miniSearch">${I('search',16)}<input id="dirFilter" aria-label="Find a network" placeholder="Find network or asset"></label>
 <select id="familyFilter" aria-label="Network family"><option value="">All families</option>${[...new Set(chainEntries.map(([,n])=>n.family))].sort().map(f=>`<option>${f}</option>`).join('')}</select></div></div>
 <div id="dirGrid" class="dirGrid">${directoryRows(ordered.slice(0,16))}</div><div class="dirSummary"><small id="dirCount">16 of ${chainEntries.length} networks</small><button class="textBtn" id="dirMore" data-do="dirMore">Show all ${I('chevron-down',14)}</button></div></section>
 <p class="privacyLine">${I('lock-keyhole',14)} Public addresses only. History pages are saved locally by default. Searches share the address with relevant providers. ${saved.sweep?'EVM searches include a cross-network scan.':''} <button class="textBtn" data-do="nav" data-val="settings">Privacy settings</button></p>`;
}
function matchNet([k,n],value){
 return [k,n.name,n.symbol,n.family,n.prefix,n.chainId,n.provider,n.tokens].some(x=>x!=null&&String(x).toLowerCase().includes(value.trim().toLowerCase()));
}
function filterDirectory(expanded=false){
 const q=$('#dirFilter').value,group=$('#familyFilter').value;
 const list=ordered.filter(p=>(!group||p[1].family===group)&&matchNet(p,q));
 const rows=expanded?list:list.slice(0,16);
 $('#dirGrid').innerHTML=directoryRows(rows)||blank('No matches','Search for a name or a symbol such as XRP.');
 $('#dirCount').textContent=rows.length+' of '+list.length+' networks';
 $('#dirMore').style.display=rows.length===list.length?'none':'inline-flex';
}
function picker(switching=false,choices=null,queryAddress=null,message=''){
 const list=ordered.filter(([k])=>choices?choices.includes(k):!switching||evmIds.includes(k));
 const history={indexed:'History',outgoing:'Signed activity',key:'Free key for history',none:'Balance'};
 const make=q=>(!q&&!switching&&!choices?`<button data-do="pickNetwork" data-val="auto">${chainIcon('auto',32)}<div><b>Auto-detect</b><small>Select by address format</small></div></button>`:'')+list.filter(p=>matchNet(p,q)).map(([k,n])=>{
  const account=switching?[D,...D.networks].find(x=>x.chain===k):null;
  return `<button data-do="${choices?'chooseFormat':switching?'chain':'pickNetwork'}" data-val="${k}" data-addr="${esc(queryAddress)}">${chainIcon(k,31)}<div><b>${esc(n.name)}</b><small>${esc(n.symbol)} · ${esc(n.family)} ${n.chainId?'· '+n.chainId:''}</small></div><span>${account?.balance!=null?num(account.balance,6)+' '+esc(n.symbol):history[n.history]||'Balance'}</span>${I('chevron-right',15)}</button>`;
 }).join('');
 modal(choices?'Confirm the public address':switching?'Inspect another network':'Select a network',`${message?'<p class="hint">'+esc(message)+'</p>':''}<label class="miniSearch">${I('search',16)}<input id="networkFilter" placeholder="Network, ticker, prefix or chain ID" aria-label="Search networks"></label>
 <div class="networkPicker" id="networkPicker">${make('')}</div>`);
 const el=$('#networkFilter');el.oninput=()=>$('#networkPicker').innerHTML=make(el.value)||blank('Network not found','Try another name.');el.focus();
}
let wideController=null,assetFilter='',assetGroup='held';
const tokenId=t=>[t.contract,t.tokenId??'',t.currencyCode??''].join(':');
function allNetworkRows(){
 return [D,...D.networks].map(x=>({...x,status:x.chain===D.chain?(D.balance==null?'error':D.corroboration==='stale'?'partial':'ok'):x.status,tokens:x.tokens||[],hasFunds:+x.balance>0||x.tokens?.some(t=>Number(t.balance)>0),isPrimary:x.chain===D.chain})).sort((x,y)=>Number(y.isPrimary)-Number(x.isPrimary)||Number(y.hasFunds)-Number(x.hasFunds)||y.tokens.length-x.tokens.length||Number(y.nonce>0)-Number(x.nonce>0));
}
function portfolioInfo(){
 const list=allNetworkRows(),n=list.filter(x=>x.hasFunds).length,failed=list.filter(x=>x.status==='error').length;
 const tokens=list.reduce((sum,x)=>sum+x.tokens.filter(t=>Number(t.balance)>0).length,0);
 return `<button class="portfolioInfo" data-do="tab" data-val="assets"><span>${I('layers',16)} ${D.scanning?'Scanning networks · '+list.length+' / '+evmIds.length:D.scanError?'Scan interrupted':n+' networks with holdings'} ${failed?' · '+failed+' unavailable':''}</span><span>${tokens} token balances ${I('arrow-right',15)}</span></button>`;
}
async function scanPortfolio(d){
 if(wideController)wideController.abort();
 const job=wideController=new AbortController();
 d.scanning=true;d.scanError=false;
 const paint=()=>{
  if(D!==d)return;
  const box=$('#portfolioBox');if(box)box.innerHTML=portfolioInfo();
  if(tab==='assets'&&$('#holdings'))renderPortfolio();
 };
 paint();
 try{
  const result=await fetchWallet(d.address,d.chain,null,job.signal,msg=>{
   if(msg.stage==='network'){
    d.networks=[...d.networks.filter(x=>x.chain!==msg.network.chain),msg.network];
    paint();
   }
  },'/api/network-scan');
  if(job.signal.aborted||d!==D)return;
  d.networks=result.networks;
  if(result.source){
   d.sources=d.sources.filter(s=>s.id!=='lifi');
   d.sources.push({...result.source,checkedAt:new Date().toISOString()});
  }
  d.tokens=distinct([...result.selectedTokens,...d.tokens],tokenId);
  d.scanComplete=true;
 }catch(e){if(!job.signal.aborted)d.scanError=true}
 finally{
  if(job===wideController){
   wideController=null;d.scanning=false;
   if(d===D&&page==='explore'&&!$('#modal').open&&tab!=='transactions'&&tab!=='assets')render();
   paint();
  }
 }
}
function networkTable(){
 const all=allNetworkRows(),filter=assetFilter.toLowerCase();
 const holdings=all.flatMap(n=>n.tokens.map(t=>({...t,chain:n.chain}))).filter(t=>[t.contract,t.symbol,t.name,chainNames[t.chain]].some(v=>v?.toLowerCase().includes(filter)));
 const rows=all.filter(n=>(assetGroup==='all'||n.hasFunds||n.isPrimary||assetGroup==='issues'&&n.status!=='ok')&&(assetGroup!=='issues'||['partial','error'].includes(n.status))&&(matchNet([n.chain,NETWORKS[n.chain]],filter)||filter&&holdings.some(t=>t.chain===n.chain)));
 const network=rows.length?`<div class="scroller netScroll"><table><thead><tr><th>Network</th><th>Native balance</th><th>Tokens</th><th>History</th><th>Read status</th><th></th></tr></thead><tbody>
 ${rows.map(n=>{
  const cfg=NETWORKS[n.chain],status=n.isPrimary?(D.balance==null?'error':D.corroboration==='stale'?'partial':'ok'):n.status;
  return `<tr><td><button class="peer" data-do="chain" data-val="${n.chain}">${chainIcon(n.chain,28)}${esc(cfg.name)}${n.isPrimary?'<em>Open</em>':''}</button></td>
  <td title="${esc(n.balance)}">${n.balance==null?'Unavailable':num(n.balance,8)+' '+esc(cfg.symbol)}</td><td>${n.tokens.length}</td>
  <td>${cfg.history==='indexed'?'Indexed':cfg.history==='key'?(config.ankr?'Ankr':'Free key'):cfg.history==='outgoing'?'Signed only':'—'}</td>
  <td><button data-do="networkDetail" data-val="${n.chain}" class="pill ${status}" title="${esc(n.detail)}">${statusText[status]||'Unknown'} ${I('info',12)}</button></td>
  <td>${n.isPrimary?'':iconBtn('chain','arrow-right','Investigate '+cfg.name,'data-val="'+n.chain+'"')}</td></tr>`;
 }).join('')}</tbody></table></div>`:blank('No matching networks','Check your filters.');
 const tokenList=holdings.length?`<div class="scroller"><table><thead><tr><th>Asset</th><th>Network</th><th>Contract, mint or issuer</th><th>Source</th><th class="number">Balance</th></tr></thead><tbody>${holdings.map(t=>`<tr>
 <td title="${esc(t.name)}"><strong>${esc(t.symbol)}</strong> ${t.raw?'<em>Raw</em>':''}${t.frozen?'<em>Freeze flag</em>':''}${t.tokenId!=null?' #'+esc(t.tokenId):''}</td><td>${esc(chainNames[t.chain])}</td>
 <td title="${esc(t.contract)}">${short(t.contract,10,7)} ${t.contract?iconBtn('copy','copy','Copy identifier','data-val="'+esc(t.contract)+'"'):''}</td><td>${esc(t.source==='lifi'?'LI.FI':t.source||NETWORKS[t.chain].provider)}</td>
 <td class="number" title="${esc(t.balance)}">${num(t.balance,10)}</td></tr>`).join('')}</tbody></table></div>`:blank('No matching token balances','Provider coverage varies. An empty list cannot rule out other holdings.','coins');
 const obligations=(D.issuedObligations||[]).filter(t=>[t.contract,t.symbol,t.currencyCode].some(s=>s?.toLowerCase().includes(filter)));
 const debts=obligations.length?`<div class="cardHead"><h2>Negative trust line balances <em>${obligations.length}</em></h2></div><div class="scroller"><table><thead><tr><th>Asset</th><th>Counterparty</th><th>Freeze flag</th><th class="number">Balance</th></tr></thead><tbody>${obligations.map(t=>`<tr><td title="${esc(t.currencyCode)}">${esc(t.symbol)}</td><td>${addressBtn(t.contract)}</td><td>${t.frozen?'Yes':'No'}</td><td class="number">−${esc(t.balance)}</td></tr>`).join('')}</tbody></table></div>`:'';
 return network+debts+`<div class="cardHead"><h2>Tokens <em>${holdings.length}</em></h2>${more()}</div><p class="hint">Balances from loaded networks. Verify contracts and units. Token names and metadata can be misleading.</p>`+tokenList;
}
function renderPortfolio(){
 const el=$('#holdings');
 if(!el)return;
 const before=[...el.querySelectorAll('.scroller')].map(s=>[s.scrollLeft,s.scrollTop]);
 el.innerHTML=networkTable();
 el.querySelectorAll('.scroller').forEach((s,i)=>{if(before[i])s.scroll(...before[i])});
}
function assetsView(){
 const evm=evmIds.includes(D.chain);
 return `<section class="card"><div class="cardHead"><h2>Balances</h2><div class="row">${evm?`<button class="btn" data-do="scanAll">${I('layers',15)}Scan EVM</button><button class="btn primary" data-do="tokenCheck">${I('plus',15)}Check contract</button>`:''}</div></div>
 ${D.chain==='xrp'?`<p class="hint">${D.trustLineCount??'Unknown'} trust lines checked · ${D.issuedObligations?.length||0} negative balances · XRP includes reserves. ${D.validatedLedger?'Ledger '+D.validatedLedger:''}</p>`:''}
 <div class="filters"><label class="miniSearch">${I('search',15)}<input id="assetFilter" aria-label="Search balances" placeholder="Token, contract or network" value="${esc(assetFilter)}"></label>
 ${evm?`<select id="assetGroup" aria-label="Network visibility">${Object.entries({held:'Holdings & selected',all:'All checked networks',issues:'Incomplete checks'}).map(([k,v])=>`<option value="${k}" ${assetGroup===k?'selected':''}>${v}</option>`).join('')}</select>`:''}</div>
 <div id="holdings">${networkTable()}</div></section>`;
}
function checkAsset(){
 modal('Check a token contract',`<form class="stack" id="tokenForm"><p class="message">Read a contract on ${esc(chainNames[D.chain])} for ${short(D.address)}. This only sends a read request to the network.</p>
 <label>Token standard<select name="kind" id="kindChoice"><option>ERC-20</option><option>ERC-721</option><option>ERC-1155</option></select></label>
 <label>Contract address<input name="contract" required maxlength="42" pattern="0x[0-9a-fA-F]{40}" placeholder="0x…" autocomplete="off"></label>
 <label id="idLabel" style="display:none">Token ID<input name="tokenId" id="idValue" inputmode="numeric" maxlength="78" pattern="[0-9]+"></label>
 <p class="message" id="tokenStatus" role="status"></p><button class="btn primary" type="submit">Check balance</button></form>`);
 $('#kindChoice').onchange=e=>{const nft=e.target.value!=='ERC-20';$('#idLabel').style.display=nft?'flex':'none';$('#idValue').required=nft};
 $('#tokenForm').onsubmit=async e=>{
  e.preventDefault();const form=e.target,status=$('#tokenStatus'),subject=D,btn=form.querySelector('button');btn.disabled=true;
  status.textContent='Checking contract…';
  try{
   const res=await fetch('/api/asset',{method:'POST',headers:{'content-type':'application/json','x-tracer':'1'},body:JSON.stringify({...Object.fromEntries(new FormData(form)),address:D.address,chain:D.chain})});
   const result=await res.json();if(!res.ok)throw Error(result.message);
   if(subject!==D)return;
   D.tokens=distinct([...D.tokens,result],tokenId);
   status.textContent='Balance · '+result.balance+' '+result.symbol+(result.tokenId!=null?' #'+result.tokenId:'');
   if($('#holdings'))renderPortfolio();
  }catch(e){status.textContent=e.message}finally{btn.disabled=false}
 };
}


function directoryView(){
 const history={indexed:'Indexed',key:'Optional free key',outgoing:'Signed only',none:'Balance only'};
 const rows=q=>ordered.filter(p=>matchNet(p,q)).map(([k,n])=>`<tr><td><button class="peer" data-do="directoryPick" data-val="${k}">${chainIcon(k,28)} ${esc(n.name)}</button></td><td>${esc(n.symbol)}</td><td>${esc(n.family)} ${n.chainId?' · '+n.chainId:n.prefix?' · '+esc(n.prefix):''}</td><td>${history[n.history]||'Balance'}</td><td>${esc(n.tokens||'Native only')}</td><td>${esc(n.provider)}</td></tr>`).join('');
 const initial=rows('');
 setTimeout(()=>{const field=$('#lookupNet');if(field)field.oninput=()=>$('#directoryData').innerHTML=rows(field.value)||'<tr><td colspan="6">No matching networks</td></tr>'},0);
 return heading('Networks',chainEntries.length+' public mainnet configurations. Some ecosystems have separate EVM and native account formats. Click a network to use it in search.')+
 `<section class="card"><div class="cardHead"><label class="miniSearch">${I('search',16)}<input id="lookupNet" aria-label="Filter networks" placeholder="Find network, provider or token"></label></div>
 <div class="scroller"><table><thead><tr><th>Network</th><th>Asset</th><th>Family</th><th>History</th><th>Token support</th><th>Provider</th></tr></thead><tbody id="directoryData">${initial}</tbody></table></div></section>`;
}


function sidebar(){
 const item=(id,name,icon,count=0)=>`<button data-do="nav" data-val="${id}" class="navItem ${page===id?'active':''}" title="${name}">${I(icon,19)}<span>${name}</span>${count?'<em>'+count+'</em>':''}</button>`;
 $('#sidebar').innerHTML=`<button class="brand" data-do="nav" data-val="explore"><img src="mark.svg" alt="">Tracer</button>
 <nav><small>Workspace</small>
 ${item('explore','Wallet explorer','scan-search')}
 ${item('archives','Investigations','archive')}
 ${item('watch','Watchlist','star',saved.watches.length)}
 ${item('cases','Case files','folders',saved.cases.length)}
 ${item('history','Search history','history')}
 <small>Intelligence</small>
 ${item('agency','Agency list','shield-check',saved.agency.length)}
 ${item('alerts','Alerts','bell',saved.alerts.filter(x=>!x.read).length)}
 ${item('directory','Networks','layers',chainEntries.length)}
 ${item('library','Data sources','database')}
 </nav>
 <div class="sideBottom">
 <button class="monitor" data-do="nav" data-val="watch"><span class="led ${saved.monitor?'on':''}"></span><span>Monitoring ${saved.monitor?'on':'off'}</span>${I('chevron-right',14)}</button>
 ${item('guide','Field guide','book-open')}
 ${item('settings','Settings','settings')}
 <div class="user"><div>LA</div><section><strong>Local analyst</strong><span>Private workspace</span></section></div></div>`;
}
function bar(){
 const value=$('#address')?.value||'';
 $('#bar').innerHTML=`${iconBtn('navToggle','menu','Open navigation','id="mobileMenu"')}
 <form id="search" autocomplete="off">
 <div class="field">${I('search',20)}<input id="address" aria-label="Public wallet address" placeholder="Search a wallet address" value="${esc(value)}" maxlength="200" spellcheck="false" autocapitalize="off" required><kbd>/</kbd>
 <button id="network" type="button" data-do="network" aria-label="Choose search network">${chainIcon(net,22)}<span>${chainNames[net]}</span>${I('chevron-down',14)}</button></div>
 <button class="btn primary" type="submit">${I('scan-line',18)}<span>Investigate</span></button>
 </form>
 <div class="barEnd">${D.address?`<button class="mode" data-do="newSearch" title="Close this result and start another search">${I("plus",15)}<span>New search</span></button>`:`<button class="mode" data-do="nav" data-val="directory" title="Network directory"><i></i><span>Live lookup</span>${I("chevron-down",13)}</button>`}
 <div class="vline"></div>${iconBtn('guide','circle-help','Open field guide')}${iconBtn('alerts','bell','Open alerts',saved.alerts.some(x=>!x.read)?'data-unread="1"':'')}</div>`;
}
function header(){
 const watched=saved.watches.some(x=>key(x)===key(D));
 const balMissing=D.balance==null&&D.transactions.length===0;
 const problems=D.sources.filter(x=>x.status!=='ok');
 return `<div class="walletHead"><div class="subject">${chainIcon(D.chain,53)}<div>
 <div class="walletTitle"><h1 title="${esc(D.address)}">${short(D.address,8,6)}</h1>${iconBtn('copy','copy','Copy public address','data-val="'+esc(D.address)+'"')}
 ${external(explorers[D.chain]+D.address,I('external-link',16),'iconBtn')}</div>
 <div class="walletMeta">${evmIds.includes(D.chain)?`<button class="switchChain" data-do="switchChain">${chainNames[D.chain]} ${I('chevron-down',13)}</button>`:chainNames[D.chain]}
 ${D.ensName?'<b>·</b><bdi>ENS · '+esc(D.ensName)+'</bdi>':''}${D.entity||D.roles?.length?'<b>·</b><button class="switchChain" data-do="tab" data-val="sources" title="Unverified third-party attribution">Provider labels</button>':D.isContract!=null?'<b>·</b>'+(D.isContract?'Contract':D.delegation?'Delegated account':'Wallet address'):''}
 <b>·</b><span title="${stamp(D.checkedAt)}">Scanned ${age(D.checkedAt).toLowerCase()}</span>${iconBtn('refresh','refresh-cw','Run a new lookup')}</div></div></div>
 <div class="actions"><button class="btn ${watched?'tint':''}" data-do="watch">${I('star')}${watched?'Watching':'Watch'}</button><button class="btn" data-do="case">${I('folder-plus')}Save case</button><button class="btn dark" data-do="export">${I('download',16)}Export ${I('chevron-down',14)}</button></div></div>
 ${problems.length||balMissing?`<button class="notice" data-do="tab" data-val="sources">${I('circle-alert')} ${balMissing?'No primary ledger snapshot. ':''}${problems.length?problems.length+' source check'+(problems.length===1?'':'s')+' need'+(problems.length===1?'s':'')+' review. ':''}${D.corroboration==='stale'?'An older ledger was excluded from the displayed balance. ':''}Review coverage ${I('arrow-right',15)}</button>`:''}
 ${D.chain==='xrp'&&D.validatedLedger?`<div class="ledgerInfo">${I('layers',14)} Validated ledger ${num(D.validatedLedger,0)} · ${stamp(D.ledgerTime)} · ${esc(srcName(D.balanceSource))}</div>`:''}
 <div class="tabs">${[['overview','Overview'],['transactions','Transactions'],['analysis','Financial intel'],['peers','Counterparties'],['assets','Assets'],['findings','Findings',findings().length],['sources','Sources',D.sources.length]].map(([id,name,n])=>`<button data-do="tab" data-val="${id}" class="${tab===id?'selected':''}">${name}${n?`<em class="${id==='findings'?'warn':''}">${n}</em>`:''}</button>`).join('')}</div>`;
}
function spark(mode,color){
 const rows=[...selectedTx()].filter(t=>t.time).reverse();
 if(rows.length<5)return '';
 const length=Math.min(24,rows.length),bins=Array(length).fill(0);
 rows.forEach((t,i)=>{bins[Math.floor(i*length/rows.length)]+=mode==='net'?(t.direction==='in'?1:-1)*Number(t.amount):mode===t.direction?+t.amount:0});
 if(mode==='net')for(let i=1;i<length;i++)bins[i]+=bins[i-1];
 const lo=Math.min(...bins),hi=Math.max(...bins);
 if(hi===lo)return '';
 const points=bins.map((n,i)=>[i*103/(length-1),33-(n-lo)/(hi-lo)*28]);
 let path='M'+points[0].join(' ');
 for(let i=1;i<length;i++){
  const [x,y]=points[i],a=points[i-1],w=(x-a[0])*.48;
  path+=' C'+(a[0]+w)+' '+a[1]+' '+(x-w)+' '+y+' '+x+' '+y;
 }
 return `<svg class="spark" viewBox="-1 0 106 41" aria-hidden="true"><defs><linearGradient id="g${mode}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity=".015"/></linearGradient></defs><path d="${path}V41H0Z" fill="url(#g${mode})"/><path d="${path}" fill="none" stroke="${color}" stroke-width="1.85" vector-effect="non-scaling-stroke"/></svg>`;
}
function activityBars(){
 const rows=D.transactions.filter(t=>t.time);
 if(rows.length<5)return '';
 const times=rows.map(t=>Date.parse(t.time)),min=times.reduce((a,b)=>Math.min(a,b),Infinity),range=times.reduce((a,b)=>Math.max(a,b),-Infinity)-min;
 const bins=Array(22).fill(0);
 for(const t of times)bins[Math.min(21,Math.floor((t-min)/(range||1)*22))]++;
 return `<svg class="spark bars" viewBox="0 0 110 40">${bins.map((n,i)=>{
 const h=34*n/Math.max(...bins);return `<rect width="3" height="${h}" x="${5*i}" y="${39-h}" rx="1.5" fill="#8394ac"/>`}).join('')}</svg>`;
}
function metrics(){
 const rows=selectedTx(),sym=D.symbol;
 const total=dir=>rows.length?sum(rows,dir):null;
 const cash=n=>n==null?'No value returned':D.price?(n>0&&n*D.price<.01?'&lt;$0.01':usd(n*D.price)):'USD unavailable';
 const amountOf=n=>num(n,n!=null&&n<0.1?8:n<1||D.chain==='xrp'?6:4);
 const panel=(icon,title,amount,sub,spark,cls,hint)=>`<button data-do="metricInfo" class="card metric ${cls} ${amount.split(' ')[0].length>8||sub.length>14?'longValue':''}" title="${esc(hint)}"><div class="metricName">${I(icon,16)} ${title}</div><strong>${amount}</strong><span>${sub}</span>${spark}</button>`;
 const unit=` <small>${sym}</small>`;
 return `<section class="metrics">
 ${panel('wallet','Native balance',amountOf(D.balance)+unit,cash(D.balance),spark('net','#4779ed'),'blue','Current native balance. Chart shows cumulative net flow for loaded transfers.')}
 ${panel('arrow-down-left','Received',amountOf(total('in'))+unit,cash(total('in')),spark('in','#0bad8e'),'teal','Confirmed inflows within the selected loaded records')}
 ${panel('arrow-up-right','Sent',amountOf(total('out'))+unit,cash(total('out')),spark('out','#8565e9'),'violet','Confirmed outflows within the selected loaded records')}
 ${panel('arrow-right-left','Transactions',(D.totalTxType==='approx'?'≈ ':D.totalTxType==='lowerBound'?'≥ ':'')+num(D.totalTx??(D.transactions.length||null),0),D.totalTx==null?'Loaded records':num(D.transactions.length,0)+' loaded',activityBars(),'slate','Native transactions by provider count. Bars show activity across the loaded time range.')}
 </section>`;
}
function flow(full=false){
 const peers=combine(selectedTx());
 const count=full?6:3;
 const a=peers.filter(t=>t.in).sort((x,y)=>y.in-x.in).slice(0,count),b=peers.filter(t=>t.out).sort((x,y)=>y.out-x.out).slice(0,count);
 const positions=n=>n===1?[50]:Array.from({length:n},(_,i)=>14+72*i/(n-1));
 const center=`<div class="hub"><div class="halo">${chainIcon(D.chain,60)}</div><b>${short(D.address)}</b></div>`;
 const side=(rows,inbound)=>{
  const dir=inbound?'in':'out';
  if(!rows.length)return `<span class="noFlow ${dir}">No resolved peers</span>`;
  return rows.map((p,i)=>{
    const y=positions(rows.length)[i];
    const weight=Math.sqrt(p[dir]/rows[0][dir]);
    const mid=50+(y-50)*.31, fill=inbound?'#12ad91':'#8468e6';
    const path=`M 21 ${y} C 35 ${y} 34 ${mid} 50 ${mid}`;
    return `<div class="flowLink ${dir}"><button class="node" data-do="peer" data-val="${esc(p.address)}" style="top:${y}%" title="${esc(p.address)}">${avatar(p.address,31)}<span><b>${label(p.address)}</b><small>${num(p[dir],3)} ${D.symbol}</small></span></button>
    <svg class="strand" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" fill="none" stroke="${fill}" stroke-width="${3+weight*11}" stroke-opacity=".22" vector-effect="non-scaling-stroke"/><path d="${path}" fill="none" stroke="${fill}" stroke-width="1.4" stroke-opacity=".9" vector-effect="non-scaling-stroke"/></svg>
    <span class="direction" style="top:${(y+mid)*.5}%;color:${fill};transform:translate(-50%,-50%) rotate(${(inbound?1:-1)*(mid-y)*.92}deg)">${I('chevron-right',16)}</span></div>`;
  }).join('');
 };
 return `<section class="card flow ${full?'expanded':''}"><div class="cardHead"><h2>Fund flow ${iconBtn('flowInfo','info','How the flow map works')}</h2><div class="row">${!full?`<button class="selector" data-do="range">${period==='all'?'All loaded':period+' days'} ${I('chevron-down',14)}</button>${iconBtn('expand','maximize-2','Expand flow map')}`:''}</div></div>
 <div class="graph"><div class="legends"><span><i></i> Inflow</span><span>Outflow <i></i></span></div>
 ${peers.length?`<div class="diagram">${side(a,true)}${side(b,false)}${center}</div>`:blank('No resolved transfers','No confirmed native transfers with identifiable peers in this range. Try the transaction table.','waypoints')}</div>
 <button data-do="tab" data-val="peers" class="flowFoot"><span>${I('network',16)} ${peers.length} counterparties</span><span>View all ${I('arrow-right',14)}</span></button></section>`;
}
function gauge(){
 const [level,index]=assessment();
 const colors=['#1bb28d','#efaa38','#f47f43','#e45459'];
 return `<div class="gauge"><svg viewBox="0 0 206 108" width="196" height="103" aria-hidden="true">
 ${Array.from({length:40},(_,i)=>`<rect x="100.8" y="7" rx="1.7" height="17" width="4.35" fill="${index<0?'#d0d9e2':colors[Math.floor(i/10)]}" transform="rotate(${-87.75+4.5*i} 103 102)"/>`).join('')}
 ${index<0?'':`<g transform="rotate(${-67.5+45*index} 103 102)"><path d="M103 27 98 36 108 36Z" fill="#192638"/></g>`}</svg>
 <b>${level}</b><small>Review priority</small></div>`;
}
function screening(){
 const row=(name,ids,icon)=>{
  const list=D.sources.filter(s=>ids.includes(s.id)),hits=D.findings.filter(f=>ids.includes(f.sourceId)).length;
  const gap=list.some(s=>s.status!=='ok')||!list.length;
  const pattern=!ids.length,n=pattern?signals(D).length:hits;
  const missing=pattern?!D.transactions.length:gap;
  return `<div class="screenRow">${I(icon,16)}<span>${name}</span><b class="${n?'amber':missing?'dim':'green'}">${n?I('circle-alert',14):missing?I('circle-help',14):I('circle-check',14)} ${n?num(n,0)+(pattern?' flagged':' to review'):missing?'Limited':pattern?'No flags':'No match'}</b></div>`;
 };
 const abuseIds=['goplus','ransomwhere','ic3-bybit'];
 const abuse=checks().some(s=>abuseIds.includes(s.id));
 return `<section class="card screening"><div class="cardHead"><h2>Risk screening ${iconBtn('riskInfo','info','How priority is assigned')}</h2>${I('shield-check',20)}</div>
 ${gauge()}<div class="screenRows">${abuse?row('Sanctions lists',['ofac','uk'],'landmark'):row('OFAC identifiers',['ofac'],'landmark')}${abuse?row('Abuse indicators',abuseIds,'shield-alert'):row('UK list mentions',['uk'],'shield-alert')}${row('Activity patterns',[],'activity')}</div>
 <button class="flowFoot" data-do="tab" data-val="findings"><span>${findings().length} findings</span><span>View details ${I('arrow-right',14)}</span></button></section>`;
}
function overview(){return metrics()+`<div class="overviewGrid">${flow()}${screening()}</div>`+table(true)}


const more=()=>D.nextCursor&&!D.run?.running?'<button class="btn" data-do="older">'+I('history',15)+'Load one page</button>':'';
function table(preview=false){
 const options=(choices,selected)=>Object.entries(choices).map(([k,v])=>`<option value="${k}" ${k===selected?'selected':''}>${v}</option>`).join('');
 return `<section class="card ledger"><div class="cardHead"><h2>${preview?'Recent transactions':'Transaction history'}</h2>
 ${preview?`<button class="textBtn" data-do="tab" data-val="transactions">View all ${I('arrow-right',15)}</button>`:more()}</div>
 ${preview?'':`<div class="filters"><label class="miniSearch">${I('search',16)}<input id="filter" aria-label="Filter loaded records" placeholder="Hash, address, token or tag" value="${esc(query)}"></label><select id="kind" aria-label="Filter by asset class">${options({all:'All assets',native:D.symbol,token:'Token transfers'},txKind)}</select><select id="direction" aria-label="Filter by type">${options({all:'All activity',in:'Received',out:'Sent',pending:'Pending',failed:'Failed',self:'Self'},txFilter)}</select></div>${filterFields()}`}
 <div id="rows">${rowTable(preview)}</div></section>`;
}
function rowTable(preview){
 const rows=[...D.transactions,...D.tokenTransfers].filter(t=>preview||includeTx(t));
 rows.sort((a,b)=>((Date.parse(b.time)||Infinity)-(Date.parse(a.time)||Infinity))*(preview||sortNewest?1:-1));
 const start=preview?0:pageNo*15;
 shownRows=rows.slice(start,start+(preview?6:15));
 if(!shownRows.length)return blank('No matching transactions',D.transactions.length||D.tokenTransfers.length?'Try another filter or load older records.':'Check provider coverage in Sources.','search');
 return `<div class="scroller"><table><thead><tr><th>Transaction hash</th><th>Type</th><th>Counterparty</th><th class="number">Amount</th><th>Status</th><th>${preview?'Time':'<button data-do="sort">Time '+I(sortNewest?'arrow-down':'arrow-up',13)+'</button>'}</th><th></th></tr></thead><tbody>
 ${shownRows.map((t,i)=>{
 const c=t.direction==='in'?'in':t.direction==='out'?'out':'other';
 return `<tr><td><button data-do="tx" data-val="${i}" class="hash">${short(t.hash,8,6)}</button></td>
 <td><span class="type ${c}">${I(c==='in'?'arrow-down-left':c==='out'?'arrow-up-right':'arrow-right-left',15)} ${c==='in'?'Received':c==='out'?'Sent':t.direction==='self'?'Self':'Other'}</span></td>
 <td>${addressBtn(t.peer,22)}</td><td class="number" title="${esc(t.amount)}"><strong class="${t.status==='failed'?'failed':c==='in'?'green':''}">${t.amount==null?'—':(c==='in'?'+':c==='out'?'−':'')+num(t.amount,6)+' '+esc(t.symbol||D.symbol)}</strong></td>
 <td><span class="pill ${t.status==='confirmed'?'ok':t.status==='failed'?'error':'partial'}"><i></i>${esc(t.status)}</span></td><td title="${stamp(t.time)}">${age(t.time)}</td>
 <td>${iconBtn('tx','chevron-right','View transaction details','data-val="'+i+'"')}</td></tr>`;
 }).join('')}</tbody></table></div>
 ${preview?'':`<div class="pagination"><span>${start+1}–${start+shownRows.length} of ${num(rows.length,0)} loaded records</span>${iconBtn('prev','chevron-left','Previous page',pageNo?'':'disabled')}${iconBtn('next','chevron-right','Next page',start+15>=rows.length?'disabled':'')}</div>`}`;
}
function peersView(){
 const peers=combine(selectedTx()),leads=findings();const start=pageNo*75;
 return `<section class="card"><div class="cardHead"><h2>Counterparties <em>${peers.length}</em></h2><div class="row"><button class="selector" data-do="range">${period==='all'?'All loaded':period+' days'} ${I('chevron-down',14)}</button>${more()}</div></div>
 <p class="hint">Confirmed native transfers with a resolved peer, sorted by combined value. One person may control many addresses. A service can represent many people.</p>
 ${peers.length?`<div class="scroller"><table><thead><tr><th>Counterparty</th><th>Transfers</th><th>Received</th><th>Sent</th><th>Latest</th><th>Findings</th></tr></thead><tbody>${peers.slice(start,start+75).map(p=>`<tr><td>${addressBtn(p.address,29)}</td><td>${p.count}</td><td>${num(p.in,6)} ${D.symbol}</td><td>${num(p.out,6)} ${D.symbol}</td><td>${age(p.last)}</td><td>${leads.filter(x=>x.address===p.address).length}</td></tr>`).join('')}</tbody></table></div><div class="pagination"><span>${start+1}–${Math.min(start+75,peers.length)} of ${num(peers.length,0)} counterparties</span>${iconBtn('previousPeers','chevron-left','Previous counterparties',pageNo?'':'disabled')}${iconBtn('nextPeers','chevron-right','Next counterparties',start+75>=peers.length?'disabled':'')}</div>`:blank('No resolved peers','Try another period or open the transaction history.')}</section>`;
}
function findingsView(){
 const list=findings();
 return `<section class="card"><div class="cardHead"><h2>Review findings <em>${list.length}</em></h2><button class="textBtn" data-do="riskInfo">Methodology ${I('info',15)}</button></div>
 <p class="hint">Review leads only. A match can arise from an unsolicited transfer, a service address or an unverified token log. Confirm the exact network, event and source record before acting.</p>
 ${list.map((f,i)=>`<section class="entry"><div class="tile alert">${I('triangle-alert',20)}</div><div><span class="overline">${esc(srcName(f.sourceId))} · ${({pattern:'Activity pattern',direct:'Searched address',peer:'Peer address'})[f.relationship]}</span><h3>${esc(f.title)}</h3><p>${esc(f.detail)}</p>
 ${f.address?addressBtn(f.address):''} ${f.hash&&!f.inboundHash?txLink(f.hash):f.hash?`<button class="textBtn" data-do="evidenceIn" data-val="${i}">View inflow ${I('arrow-down-left',15)}</button> &nbsp; <button class="textBtn" data-do="evidenceTx" data-val="${i}">View outflow ${I('arrow-up-right',15)}</button>`:''}</div>${external(f.url,'Source '+I('external-link',15),'textBtn')}</section>`).join('')||blank('No findings in returned data','An incomplete or empty result cannot establish that a wallet is safe. Review coverage below.','shield-check')}</section>
 ${sourceList(checks(),'Screening coverage')}`;
}
function sourceList(list,title='Source coverage'){
 return `<section class="card"><div class="cardHead"><h2>${title} <em>${list.length}</em></h2><button class="textBtn" data-do="nav" data-val="library">Data sources ${I('arrow-right',15)}</button></div>
 <p class="hint">${stamp(D.checkedAt)+' · '+D.peerCount+' unique peers observed in loaded records. Source descriptions refer to the opening page. Open Coverage for the page log and review publication dates.'}</p>
 ${list.map(s=>`<section class="entry"><div class="tile">${I(['ofac','uk'].includes(s.id)?'landmark':'database',19)}</div><div><h3>${esc(s.name)} ${external(s.url,I('external-link',14))}</h3><p>${esc(s.detail)}${s.lastWarning?' · '+esc(s.lastWarning):''}</p><small>${s.lastPageAt?'Latest page '+stamp(s.lastPageAt)+' · ':''}${s.checkedAt?'Retrieved '+stamp(s.checkedAt):''}${s.credit?' · '+external(s.license,esc(s.credit)):''}</small></div><span class="pill ${s.status}">${I(s.status==='ok'?'circle-check':'circle-alert',14)}${statusText[s.status]||'Check'}</span></section>`).join('')}</section>`;
}
function sourcesView(){
 return sourceList(D.sources)+`<section class="card prose"><h2>Scope and limits</h2><p>${D.transactions.length} native records and ${D.tokenTransfers.length} token events loaded. Counts can differ across providers due to indexing delays, change outputs, failed calls and token events.</p>
 ${(D.notes||[]).map(s=>'<p>'+esc(s)+'</p>').join('')}
 ${D.networks.length?`<p>Cross-network checks returned ${D.networks.filter(n=>n.balance!=null).length} native balances across ${D.networks.length} additional networks. <button class="textBtn" data-do="tab" data-val="assets">Inspect individual checks ${I("arrow-right",14)}</button></p>`:''}
 ${D.received!=null?`<p>Confirmed BTC funding total ${num(D.received,8)} · Spent ${num(D.spent,8)} · Unspent outputs ${num(D.utxoCount,0)} · Pending transactions ${num(D.pendingTotal,0)}</p>`:''}
 ${D.priceTime?'<p>Kraken rate retrieved '+stamp(D.priceTime)+'.</p>':''}
 ${D.delegation?'<p>Delegated code address · '+esc(D.delegation)+'</p>':''}
 ${'<p>For a separate manual check, see '+external('https://www.chainabuse.com/','Chainabuse community reports ↗')+'. Tracer does not send your address to this site.</p>'}
 </section>`;
}
function detail(title,rows,actions=''){
 modal(title,`<div class="detail">${rows.filter(x=>x[1]!=null).map(([k,v])=>`<div><span>${esc(k)}</span><div>${v}</div></div>`).join('')}</div><div class="dialogActions">${actions}</div>`);
}
function showTx(t){
 const unit=esc(t.symbol||D.symbol);
 detail('Transaction details',[
 ['Hash',esc(t.hash)+' '+iconBtn('copy','copy','Copy transaction ID','data-val="'+esc(t.hash)+'"')],
 ['Network',chainNames[D.chain]],['Status',esc(t.status)],['Time',stamp(t.time)],['Ledger validated',t.validated===true?'Yes':null],['Transaction index',t.transactionIndex],['Engine result',esc(t.engineResult)||null],['Partial payment flag',t.partialPaymentEnabled==null?null:t.partialPaymentEnabled?'Enabled':'Disabled'],
 [t.slot?'Slot':D.chain==='xrp'?'Ledger':'Block',t.slot??t.block],[t.status==='failed'&&t.attemptedAmount!=null?'Attempted amount':'Amount',t.amount==null?'Unavailable':esc(t.attemptedAmount??t.amount)+' '+unit],
 ['Fee for transaction',t.fee==null?null:esc(t.fee)+' '+D.symbol],['Fee attribution',esc(t.feeNote)||null],['Method',esc(t.method)||null],['Destination tag',t.destinationTag],['Source tag',t.sourceTag],['Peer',t.peer?addressBtn(t.peer):'Unresolved'],
 ['From',esc(t.from||(t.direction==='out'?D.address:t.direction==='in'?t.peer:null))||null],['To',esc(t.to||(t.direction==='out'?t.peer:t.direction==='in'?D.address:null))||null],['Contract or issuer',esc(t.contract)||null],['Currency code',esc(t.currencyCode)||null],['Log or event index',t.logIndex??t.eventIndex],['Inputs / outputs',t.inputCount!=null?t.inputCount+' / '+t.outputCount:null],['Peer amount',t.peerAmount==null?null:esc(t.peerAmount)+' '+D.symbol],['Net token changes',t.tokenChanges?.length?t.tokenChanges.map(x=>esc(x.change)+' '+external(x.url,esc(x.symbol))).join('<br>'):null],['Interpretation',esc(t.peerNote)||null],['Source',esc(srcName(t.source)||'Chain data')]],
 external(t.url,'View on explorer '+I('external-link',15),'btn dark'));
}
function peerDetails(a){
 const rows=D.transactions.filter(t=>t.peer===a&&t.status==='confirmed').map(t=>({...t,amount:t.peerAmount??t.amount}));
 const other=D.tokenTransfers.filter(t=>t.peer===a);
 detail('Address details',[
 ['Address',esc(a)+' '+iconBtn('copy','copy','Copy address','data-val="'+esc(a)+'"')],['Network',chainNames[D.chain]],
 ['Native records',rows.length],['Received from peer',num(sum(rows,'in'),7)+' '+D.symbol],['Sent to peer',num(sum(rows,'out'),7)+' '+D.symbol],['Token events',other.length],['Review items',findings().filter(f=>f.address===a).length],['Scope','Loaded records only. Verify peer attribution independently.']],
 `<button class="btn" data-do="related" data-val="${esc(a)}">Related records</button>${`<button class="btn primary" data-do="pivot" data-val="${esc(a)}">Investigate ${I('arrow-right',16)}</button>`}`);
}


const providers=[
 ['OFAC SDN List','All networks','Exact published digital currency identifiers. Network scope depends on the listed asset.','https://ofac.treasury.gov/sanctions-list-service'],
 ['UK Sanctions List','Selected address formats','Matches against address strings extracted from crypto-related text in Other Information. Read the complete record.','https://www.gov.uk/government/publications/the-uk-sanctions-list'],
 ['Ransomwhere','Bitcoin','Historical archive of reported ransomware addresses, version 1.1.0, October 2024.','https://doi.org/10.5281/zenodo.13999026'],
 ['GoPlus Security','Supported EVM networks, TRON & Solana','Checks provider labels on the subject address, including phishing and mixer flags.','https://gopluslabs.io/en/aml-api'],
 ['Blockstream','Bitcoin','Confirmed totals, mempool activity, history, inputs and outputs.','https://blockstream.info/'],
 ['mempool.space','Bitcoin','Independent summary and history fallback.','https://mempool.space/docs/api/rest'],
 ['BlockCypher','BTC, ETH, LTC, DOGE & DASH','Balance and count checks on Bitcoin and Ethereum. Activity and balances on Litecoin, Dogecoin and Dash.','https://www.blockcypher.com/dev/'],
 ['PublicNode','EVM','Balance, nonce, code and selected token calls on supported mainnets.','https://publicnode.com/'],
 ['Routescan','Supported EVM networks','Indexed history, token holdings and transfer events.','https://docs.routescan.io/getting-started/get-started'],
 ['Ankr','EVM','Optional history indexer for supported networks. Requires a free Freemium token with Advanced API access.','https://www.ankr.com/docs/advanced-api/overview/'],
 ['ENS Ideas','Ethereum','Reverse ENS name, potentially cached for 24 hours. Names do not establish identity.','https://ensideas.com/about'],
 ['Solana RPC','Solana','Finalized signatures, net SOL changes and token account balances.','https://solana.com/docs/references/clusters'],
 ['TronGrid','TRON','Account, native activity and recent TRC-20 transfers. Anonymous requests are throttled.','https://developers.tron.network/docs/api'],
 ['Kraken','Supported assets','Latest native asset to USD trade at retrieval. No address is sent.','https://docs.kraken.com/api/docs/rest-api/get-ticker-information/'],
 ['CryptoLabel','BTC, Ethereum & TRON','Entity and address role labels where available. Roles have separate source, method and status fields.','https://cryptolabel.io/docs'],
 ['FBI IC3 · Bybit advisory','Ethereum','Historical addresses listed in the FBI public advisory dated 26 February 2025.','https://www.ic3.gov/psa/2025/psa250226'],
 ['LI.FI','EVM','Indexed portfolio and a filtered token catalog for direct balance checks.','https://docs.li.fi/sdk/token-management'],
 ['Cosmos Directory','Cosmos SDK','Native balances, bank assets and indexed transfer events on supported chains.','https://cosmos.directory/'],
 ['XRPL Cluster','XRP Ledger','Validated balance, issued assets and payment history.','https://xrplcluster.com/'],
 ['Honeycluster','XRP Ledger','Second validated balance and ledger comparison.','https://honeycluster.io/'],
 ['Koios','Cardano','Payment-address activity and native assets.','https://api.koios.rest/'],
 ['Stellar Horizon','Stellar','Payment operations and issued asset balances.','https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/accounts'],
 ['TzKT','Tezos','Transaction operations, fees and FA token balances. Powered by TzKT API.','https://tzkt.io/'],
 ['Blockchain.com Haskoin','Bitcoin Cash','UTXO totals and confirmed transactions.','https://github.com/jprupp/haskoin-store/blob/master/docs/api.md'],
 ['Nodely / AlgoNode','Algorand','Payments, asset transfers and token balances.','https://dev.algorand.co/resources/nodely/'],
 ['Hedera Mirror Node','Hedera','Transaction records and token relationships.','https://docs.hedera.com/reference/rest-api/accounts'],
 ['TON Center','TON','Account transactions and jetton wallets.','https://docs.ton.org/api/v3/blockchain-data/get-transactions'],
 ['NEAR RPC','NEAR','Finalized account amount excluding locked funds.','https://docs.near.org/api/rpc/introduction'],
 ['FastNEAR','NEAR','Fungible token balances.','https://docs.fastnear.com/api'],
 ['NearBlocks','NEAR','Address transaction history.','https://api.nearblocks.io/api-docs/pricing'],
 ['Sui GraphQL','Sui','Coin balances and transactions affecting the address.','https://www.docs.sui.io/develop/accessing-data/graphql/query-with-graphql'],
 ['Aptos Labs','Aptos','APT, USDC and signed transactions only.','https://aptos.dev/build/apis'],
 ['Polkadot Asset Hub','Polkadot','Free, reserved and frozen balances.','https://polkadot.js.org/docs/asset-hub-polkadot/storage/'],
 ['Kusama Asset Hub','Kusama','Free, reserved and frozen balances.','https://polkadot.js.org/docs/asset-hub-kusama/storage/']
];
const heading=(title,desc,actions='')=>`<div class="pageHead"><div><h1>${title}</h1><p>${desc}</p></div><div class="actions">${actions}</div></div>`;
function library(){
 return heading('Data sources','Shared providers and datasets. See Networks for individual chain providers and supported assets.')+
 `<section class="card">${providers.map(([n,chain,desc,url],i)=>{
 const off=(config.routescan===false&&i===8)||(config.privateBtc&&[4,5].includes(i))||(config.privateSol&&i===11)||(config.goplus===false&&i===3)||(config.cryptolabel===false&&i===14)||(config.lifi===false&&i===16);
 const status=off?'Disabled':i===9&&!config.ankr?'Free key needed':i===12&&config.tron?'Key configured':'No key needed';
 return `<section class="entry"><div class="tile">${I(i<=1?'landmark':i<=3?'shield-check':'database',18)}</div><div><h3>${external(url,n+' '+I('external-link',14))}</h3><p>${chain} · ${desc}</p></div><span class="pill ${status==='Free key needed'?'partial':''}">${status}</span></section>`;
 }).join('')}</section><div class="prose card"><h2>Before commercial use</h2><p>Free access can have volume, licensing and redistribution limits. See SOURCES.md for deployment decisions. Provider status for your current search appears in the Sources tab.</p><p>Contains public sector information licensed under the ${external('https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/','Open Government Licence v3.0.')}</p><p>Jack Cable (2024), ${external('https://doi.org/10.5281/zenodo.13999026','Ransomwhere v1.1.0')}. Address and family fields extracted. ${external('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')}.</p></div>`;
}
function guide(){
 return heading('Field guide','How a transaction becomes part of the blockchain and what an address can tell you.')+`<section class="card prose"><h2>Follow a payment</h2>
 <p>A blockchain is a shared ledger. Each block includes a reference to the previous block, so network participants can verify the order of the records. A wallet manages the keys that authorize actions. The public address is enough for a lookup.</p>
 <div class="steps">${[['pencil','Sign','The sender’s wallet creates a transfer and signs it using a private key.'],['radio','Broadcast','The signed request travels to network nodes, which check the signature and spending rules.'],['layers','Include','A miner or validator includes valid transactions in a block. Other nodes verify it.'],['check-check','Confirm','Bitcoin confidence grows with later blocks. Ethereum validators can finalize a block by voting.']].map(([i,h,s])=>`<div><div class="tile">${I(i,21)}</div><h3>${h}</h3><p>${s}</p></div>`).join('')}</div>
 <p>Bitcoin spends earlier outputs and often sends change back to the sender. Ethereum executes account instructions. A failed contract call can still use a fee. A token transfer may be logged alongside the native transaction.</p>
 <p>${external('https://bitcoin.org/en/how-it-works','Bitcoin transactions ↗')} &nbsp; ${external('https://ethereum.org/developers/docs/transactions/','Ethereum transactions ↗')}</p></section>
 <section class="card prose"><h2>Investigate an address</h2><ol>
 <li>Paste a public address into search. Auto-detect opens Ethereum for a 20-byte hex address. If enabled, a background sweep checks other EVM balances. Open Assets to inspect the results. Choose Sui or Aptos explicitly for 32-byte addresses and never paste signing keys. A single address can refer to different accounts or code on different chains.</li>
 <li>Check Sources for missing data, stale feeds and list publication dates. A no-match result covers only the returned records.</li>
 <li>Open a counterparty or transaction. Inspect the direction, event, amount, hash and fee. Retrieval follows older pages automatically by default. Pause, resume or open Coverage to review the range and any unresolved gaps. Financial intel includes separate totals by asset, monthly activity and examples of timing patterns. Compare two saved addresses on the same network. Agency list matches are checked locally. Unknown peers and unpriced assets stay unresolved.</li>
 <li>Check each lead against the original source. Separate an address match from an indirect connection. An unsolicited token event can be fabricated. Shared custodial addresses can serve many customers.</li>
 <li>Save a case with your notes and export a private snapshot. Use an approved case system for evidence retention. The local history can be changed or deleted.</li></ol>
 <button class="btn" data-do="riskInfo">Review rules ${I('arrow-right',15)}</button> <button class="btn" data-do="nav" data-val="library">Data sources</button></section>`;
}
function settings(){
 return heading('Settings','Local workspace and provider configuration.')+`<section class="card prose"><h2>Data and privacy</h2>
 <p>Live searches send the public address to the relevant blockchain and intelligence services. Those services can observe the request and IP address. Sanctions and Ransomwhere matching happen locally. Enter public addresses only.</p>
 <p>Case notes, watches and alerts are stored in this browser profile without application-level encryption. Search history can retain the last 50 lookups. Investigation archives persist separately until erased. Use a trusted machine and browser profile.</p>
 <label class="check"><input type="checkbox" id="deep" ${saved.deep?'checked':''}> Retrieve all available history after each search</label><p>Follows provider pages while this tab stays open. Busy wallets can take hours and consume substantial bandwidth, browser memory and provider quota. Pause any time. Watch checks use the newest page only.</p><label class="check"><input type="checkbox" id="checkpoints" ${saved.checkpoints?'checked':''}> Save investigation checkpoints locally</label><p>Normalized results, including counterparties, are retained in this browser without encryption. Disable before a sensitive search. Manage saved results in Investigations.</p><label class="check"><input type="checkbox" id="sweep" ${saved.sweep?'checked':''}> Scan all ${evmIds.length} EVM networks for a 0x address</label><p>When enabled, manual EVM searches send the address to the listed RPC providers and LI.FI. When disabled, only selected-chain requests run. Watches always use their selected network.</p><label class="check"><input type="checkbox" id="remember" ${saved.remember?'checked':''}> Save search history on this device</label>
 <div class="row"><button class="btn" data-do="clearHistory">Clear history</button><button class="btn danger" data-do="erase">Erase local workspace</button></div></section>
 <section class="card prose"><h2>Free service configuration</h2>
 <p>Optional keys stay in the local server. Set environment variables or copy settings.example to .env, then restart Tracer. Never store wallet keys here.</p>
 <div class="detail">${[['ANKR_API_KEY',config.ankr?'Configured':'Optional · indexed history on 13 additional EVM networks'],['TRONGRID_API_KEY',config.tron?'Configured':'Optional · free account for a separate rate allowance'],['BTC_ESPLORA_URL',config.privateBtc?'Custom endpoint':'Public explorers'],['SOLANA_RPC_URL',config.privateSol?'Custom endpoint':'Public Solana RPC'],['ROUTESCAN_ENABLED',config.routescan?'Enabled on 10 EVM networks':'Disabled'],['LIFI_ENABLED',config.lifi?'Portfolio and token directory enabled':'Disabled'],['CRYPTOLABEL_ENABLED',config.cryptolabel?'Enabled on supported networks':'Disabled'],['GOPLUS_ENABLED',config.goplus?'Enabled on supported networks':'Disabled']].map(([k,v])=>`<div><code>${k}</code><div>${v}</div></div>`).join('')}</div>
 <div class="row"><button class="btn" data-do="nav" data-val="library">Source directory</button></div></section>`;
}
const categories={history:['Search history','Recent searches on this device. Opening an address runs a new lookup.','Run a live investigation to see it here.','history'],
 watch:['Watchlist','Compare the latest activity and new findings. Automatic checks run every 15 minutes while this tab is open. Watches use the selected network.','Select Watch on a wallet to track it here.','watches'],
 cases:['Case files','Your notes and scan summaries are saved in this browser profile.','Select Save case on a wallet to start a case.','cases'],
 alerts:['Alerts','Changes observed during watchlist checks. A polling gap can miss intermediate activity.','Watch an address and run a check to compare snapshots.','alerts']};
let monitoring=false;
function collection(){
 const [title,desc,empty,k]=categories[page],items=saved[k];
 const actions=page==='history'&&items.length?'<button class="btn" data-do="clearHistory">Clear history</button>':page==='alerts'&&items.length?'<button class="btn" data-do="read">Mark all read</button>':page==='watch'?`<button class="btn ${saved.monitor?'tint':''}" data-do="toggleMonitor">${I('radio')} Auto ${saved.monitor?'on':'off'}</button><button class="btn primary" data-do="checkWatches" ${!items.length||monitoring?'disabled':''}>${I('refresh-cw',16)} ${monitoring?'Checking…':'Check now'}</button>`:'';
 return heading(title,desc,actions)+`<section class="card">${items.length?items.map((d,i)=>`<section class="entry">
 ${chainIcon(d.chain,38)}<div><h3>${esc(d.title)||short(d.address,10,8)} ${d.state?'<em>'+esc(d.state)+'</em> ':''}${page==='alerts'&&!d.read?'<em>New</em>':''}</h3>
 <p>${d.title?short(d.address)+' · ':''}${chainNames[d.chain]} · ${stamp(d.checkedAt)}${d.summary?' · '+esc(d.summary):''}</p>${d.notes?'<p class="clamp">'+esc(d.notes)+'</p>':''}</div>
 <div class="actions">${page==='cases'?`<button class="btn" data-do="editCase" data-val="${i}">Open case</button>`:''}
 ${iconBtn('reopen','arrow-right','Investigate this address','data-val="'+i+'"')}${iconBtn('remove','trash-2','Remove from '+title,'data-val="'+i+'"')}</div></section>`).join(''):blank('No '+(page==='history'?'searches':page==='watch'?'watched addresses':title.toLowerCase())+' yet',empty,page==='alerts'?'bell':page==='cases'?'folders':page==='watch'?'star':'history')}</section>`;
}
function editCase(i=null){
 selectedCase=i;
 const c=i===null?{...record(D),title:chainNames[D.chain]+' · '+short(D.address),notes:'',summary:assessment()[0]+' · '+findings().length+' findings · '+D.transactions.length+' native records',state:'Open'}:saved.cases[i];
 modal(i===null?'Save case':'Case file',`<form id="caseForm" class="stack"><div class="hint">${esc(c.address)}<br>${stamp(c.checkedAt)} · ${esc(c.summary)}</div>
 <label>Case name<input required maxlength="100" name="title" value="${esc(c.title)}"></label><label>Status<select name="state">${['Open','In review','Closed'].map(s=>`<option ${s===c.state?'selected':''}>${s}</option>`).join('')}</select></label>
 <label>Analyst notes<textarea name="notes" rows="5" maxlength="6000" placeholder="Record the evidence, uncertainty and next action.">${esc(c.notes)}</textarea></label>
 <div class="dialogActions">${i!==null?'<button type="button" class="btn" data-do="caseDownload">Download notes</button>':''}<button class="btn primary" type="submit">Save case</button></div></form>`);
 $('#caseForm').onsubmit=e=>{
  e.preventDefault();
  const fields=Object.fromEntries(new FormData(e.target));
  if(!fields.title.trim())return;
  const data={...c,...fields,updatedAt:new Date().toISOString()};
  if(i===null)saved.cases.unshift(data);else saved.cases[i]=data;
  const ok=persist();$('#modal').close();render();if(ok)toast('Case saved on this device');
 };
}
function render(){
 sidebar();bar();
 const body=page==='directory'?directoryView():page==='explore'&&!D.address?landing():page==='explore'?header()+'<div id="depth">'+scopePanel()+'</div>'+(evmIds.includes(D.chain)?'<div id="portfolioBox">'+portfolioInfo()+'</div>':'')+({overview,analysis:flowReport,transactions:table,peers:peersView,assets:assetsView,findings:findingsView,sources:sourcesView})[tab]():
 page==='archives'?archives():page==='agency'?agencyView():page==='library'?library():page==='guide'?guide():page==='settings'?settings():collection();
 const credits=[
   D.chain==='tezos'&&external('https://api.tzkt.io','Powered by TzKT API'),D.sources.some(s=>s.id==='lifi')&&external('https://li.fi/','LI.FI'),
   D.sources.some(s=>s.id==='routescan')&&external('https://routescan.io','Powered by Routescan.io APIs'),
   D.sources.some(s=>s.id==='goplus')&&external('https://gopluslabs.io/','Powered by GoPlus Security')
 ].filter(Boolean).join(' · ');
 $('#main').innerHTML=body+`<footer><div>${page==='explore'?credits:''}</div><span>Tracer · Local workspace</span></footer>`;
}


async function fetchWallet(address,chain,cursor,signal,update,endpoint='/api/investigate'){
 if(location.protocol==='file:')throw Error('Start Tracer with Start Tracer.cmd and open the local dashboard for live searches.');
 const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Tracer':'1'},body:JSON.stringify({address,chain,cursor}),signal});
 if(!res.ok){const error=await res.json();throw Object.assign(Error(error.message||'Unable to connect to the local service.'),{choices:error.choices})}
 const stream=res.body.pipeThrough(new TextDecoderStream()).getReader();
 let buffer='';
 while(true){
  const {value,done}=await stream.read();
  if(done)break;
  buffer+=value;
  const lines=buffer.split('\n');buffer=lines.pop();
  for(const line of lines.filter(Boolean)){
   const msg=JSON.parse(line);
   if(msg.stage==='done')return msg.data;
   if(msg.stage==='error')throw Error(msg.message);
   update?.(msg);
  }
 }
 throw Error('Connection interrupted. Try again.');
}
const distinct=(arr,fn)=>[...new Map(arr.map(t=>[fn(t),t])).values()];
function resetTab(){tab='overview';page='explore';period='all';query='';pageNo=0;txFilter=txKind='all';sortNewest=true}
async function search(address,chain='auto'){
 stopRun('Paused when another search started');
 if(controller)controller.abort();
 if(wideController){wideController.abort();wideController=null;D.scanning=false}
 const local=controller=new AbortController();
 const sources=[];
 const update=msg=>{
  if(msg?.sources)sources.push(...msg.sources);
  const status=$('#progressStatus');
  if(status)status.textContent=sources.length?sources.length+' checks returned · '+sources.map(s=>s.name).join(', '):'Checking the ledger and public lists. A first download can take up to 30 seconds.';
 };
 modal('Investigating address',`<div class="loading"><div class="scanAnim">${I('scan-search',28)}</div><h3>${short(address,12,9)}</h3><p id="progressStatus"></p><button class="btn" data-do="cancel">Cancel</button></div>`);update();
 try{
  const data=await fetchWallet(address,chain,null,local.signal,update);
  if(local.signal.aborted)return;
  await opened(data);
 }catch(e){
  if(e.choices){picker(false,e.choices,address,e.message);return}
  if(e.name!=='AbortError')modal('Search unavailable',`<p class="message">${esc(e.message==='Failed to fetch'?'The local server is unavailable. Restart Tracer and try again.':e.message)}</p><div class="dialogActions"><button class="btn primary" data-do="focus">Return to search</button></div>`);
 }finally{if(controller===local)controller=null}
}
function snapshot(d){
 return {...record(d),tx:d.transactions[0]?.hash??null,token:d.tokenTransfers[0]?.hash??null,balance:d.balance,
   leads:[...d.findings,...agencyHits(d),...signals(d)].map(x=>[x.sourceId,x.title,x.address].join('|')),summary:num(d.balance,6)+' '+d.symbol+' · '+(d.findings.length+agencyHits(d).length+signals(d).length)+' findings'+(d.sources.some(s=>s.status!=='ok')?' · Partial coverage':'')};
}
async function poll(){
 if(monitoring||!saved.watches.length)return;
 monitoring=true;
 if(page==='watch')render();
 for(const w of [...saved.watches]){
  if(!saved.watches.includes(w))continue;
  let change=[];
  try{
   const data=await fetchWallet(w.address,w.chain,null,AbortSignal.timeout(50000));
   if(!saved.watches.includes(w))continue;
   const s=snapshot(data);
   if(s.tx&&s.tx!==w.tx)change.push('Latest native transaction changed');
   if(s.token&&s.token!==w.token)change.push('Latest token transfer changed');
   if(s.balance!=null&&w.balance!=null&&s.balance!==w.balance)change.push('Balance changed');
   if(s.leads.some(x=>!w.leads.includes(x)))change.push('New review finding');
   if(!s.tx)s.tx=w.tx;
   if(!s.token)s.token=w.token;
   if(s.balance==null)s.balance=w.balance;
   if(data.sources.some(x=>x.status==='error'))s.leads=[...new Set([...s.leads,...w.leads])];
   Object.assign(w,s);
  }catch{w.summary='Check failed · last successful scan shown';change.push('Watchlist check failed')}
  if(change.length&&saved.watches.includes(w))saved.alerts.unshift({...record(w),checkedAt:new Date().toISOString(),title:change.join(' · '),read:false});
  saved.alerts=saved.alerts.slice(0,200);persist();
 }
 monitoring=false;
 if(page==='watch'||page==='alerts')render();else {sidebar();bar()}
 toast('Watchlist check finished');
}
setInterval(()=>{if(saved.monitor)poll()},15*60*1000);
function download(content,name,type='application/json'){
 const url=URL.createObjectURL(new Blob([content],{type}));
 const a=document.createElement('a');a.href=url;a.download='Tracer-'+name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
async function exportData(type){
 const name=D.chain+'-'+D.address.slice(0,10)+'-'+D.checkedAt.slice(0,10);
 const attribution=[
 D.chain==='tezos'?'Powered by TzKT API https://api.tzkt.io':'',D.sources.some(s=>s.id==='lifi')?'LI.FI https://li.fi/':'',
 D.sources.some(s=>s.id==='routescan')?'Powered by Routescan.io APIs https://routescan.io':'',
 D.sources.some(s=>s.id==='goplus')?'Powered by GoPlus Security https://gopluslabs.io':'',
 ...D.sources.filter(s=>s.credit).map(s=>s.credit+' '+s.license)].filter(Boolean).join(' · ');
 const disclaimer='Internal analysis only. Loaded records can be incomplete. Source flags and activity rules require independent verification.';
 const cases=saved.cases.filter(c=>key(c)===key(D));
 if(type==='analysis'){
   download(JSON.stringify({scope:scopeStatus(D),checkedAt:D.checkedAt,address:D.address,chain:D.chain,attribution,disclaimer,coverageWarnings:D.historyGaps,...analyzed(D)},null,2),name+'-analysis.json');return;
 }
 if(type==='json'){
  const {nextCursor,...report}=D;
  const content=JSON.stringify({attribution,disclaimer,exportedAt:new Date().toISOString(),moreAvailable:!!nextCursor,priority:assessment()[0],scope:scopeStatus(D),agencyMatches:agencyHits(D),activitySignals:signals(D),financialIntel:analyzed(D),...report},null,2);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content));
  const hex=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  download(content,name+'.json');
  modal('Investigation exported','<p class="message">Record this SHA-256 digest separately to check the exported JSON for later changes. It verifies the file bytes only.</p><div class="fingerprint">'+hex+'</div><div class="dialogActions">'+iconBtn('copy','copy','Copy digest','data-val="'+hex+'"')+'<button class="btn" id="saveDigest">Save checksum</button></div>');
  $('#saveDigest').onclick=()=>download(hex+'  Tracer-'+name+'.json\n',name+'.sha256','text/plain');
 }else if(type==='csv'||type==='filtered'){
  const fields=['network','subject','scope','scan_utc','hash','time','status','method','direction','peer','from','to','source_tag','destination_tag','transaction_index','validated','engine_result','partial_payment_enabled','amount','asset','fee_native','block_or_slot','contract','currency_code','log_index','operation_id','source','source_url','attribution'];
  const cell=value=>{let s=String(value??'');if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
  const rows=[...D.transactions,...D.tokenTransfers].filter(t=>type!=='filtered'||includeTx(t)).map(t=>[D.chain,D.address,(type==='filtered'?'Filtered · ':'')+scopeStatus(D),D.checkedAt,t.hash,t.time,t.status,t.method,t.direction,t.peer,t.from,t.to,t.sourceTag,t.destinationTag,t.transactionIndex,t.validated,t.engineResult,t.partialPaymentEnabled,t.amount,t.symbol||D.symbol,t.fee,t.block??t.slot,t.contract,t.currencyCode,t.logIndex??t.eventIndex,t.operationId,t.source,t.url,attribution]);
  download('\uFEFF'+[fields,...rows].map(row=>row.map(cell).join(',')).join('\r\n'),name+'.csv','text/csv;charset=utf-8');
 }else{
  const report=document.createElement('article');report.id='printReport';
  report.innerHTML=`<h1>Tracer · Wallet investigation</h1><p>${esc(D.address)}<br>${chainNames[D.chain]} · ${stamp(D.checkedAt)} · ${assessment()[0]}</p>
 <p>${esc(disclaimer)}</p><h2>Ledger snapshot</h2><p>Native balance ${esc(D.balance??'unavailable')} ${D.symbol} · ${D.transactions.length} native records and ${D.tokenTransfers.length} token events loaded. ${D.nextCursor?'Additional pages available.':''}</p>
 <h2>History coverage</h2><p>${esc(scopeStatus(D))} · ${D.run.pages} pages · ${day(D.run.first)} – ${day(D.run.last)} UTC. ${esc(D.historyGaps.join(' '))}</p>
 <h2>Asset flows</h2>${analyzed(D).assets.map(a=>'<p>'+esc(a.symbol)+' '+esc(a.contract)+' · Received '+esc(a.received)+' · Sent '+esc(a.sent)+' · Net '+esc(a.net)+'</p>').join('')}
 <h2>Review items</h2>${findings().map(f=>`<p><b>${esc(f.title)} · ${esc(srcName(f.sourceId))}</b><br>${esc(f.address||f.hash)}<br>${esc(f.detail)}<br>${esc(f.url)}</p>`).join('')||'<p>None in the returned data.</p>'}
 <h2>Source checks</h2>${D.sources.map(s=>`<p><b>${esc(s.name)} · ${statusText[s.status]}</b> ${esc(s.detail)}<br>${esc(s.url)}</p>`).join('')}
 ${cases.length?'<h2>Saved case notes</h2>'+cases.map(c=>'<p>'+esc(c.title)+' · '+esc(c.state)+'<br>'+esc(c.notes)+'</p>').join(''):''}
 <p>${esc(attribution)}</p>`;
  document.body.append(report);window.print();setTimeout(()=>report.remove(),1000);
 }
}
const menuBtn=(action,value,text,icon='',extra='')=>`<button data-do="${action}" data-val="${esc(value)}">${icon?I(icon,16):''}${text}${extra}</button>`;
function ask(title,description,callback){
 modal(title,`<p class="message">${esc(description)}</p><div class="dialogActions"><button class="btn" data-do="close">Cancel</button><button class="btn dark" id="confirm">Confirm</button></div>`);
 $('#confirm').onclick=()=>{$('#modal').close();callback();persist();render()};
}
function nav(target){
 page=target;document.body.classList.remove('navOpen');render();window.scrollTo(0,0);
}

document.addEventListener('submit',e=>{
 if(e.target.id==='search'){e.preventDefault();search($('#address').value.trim(),net)}
});
document.addEventListener('input',e=>{
 if(e.target.dataset.field){filters[e.target.dataset.field]=e.target.value;pageNo=0;$('#rows').innerHTML=rowTable(false);return}
 if(e.target.id==='dirFilter')filterDirectory();
 if(e.target.id==='assetFilter'){assetFilter=e.target.value;renderPortfolio()}
 if(e.target.id==='filter'){query=e.target.value;pageNo=0;$('#rows').innerHTML=rowTable(false)}
});
document.addEventListener('change',e=>{
 if(e.target.id==='deep'||e.target.id==='checkpoints'){
   saved[e.target.id]=e.target.checked;if(!saved.deep)stopRun();persist();return
 }
 if(e.target.id==='assetReport'){assetKey=analyzed(D).assets[Number(e.target.value)]?.key||'native';render();return}
 if(e.target.id==='familyFilter'){filterDirectory();return}
 if(e.target.id==='assetGroup'){assetGroup=e.target.value;renderPortfolio();return}
 if(e.target.id==='sweep'){saved.sweep=e.target.checked;if(!saved.sweep)wideController?.abort();persist();return}
 if(e.target.id==='remember'){saved.remember=e.target.checked;persist();return}
 if(e.target.id==='kind')txKind=e.target.value;
 else if(e.target.id==='direction')txFilter=e.target.value;
 else return;
 pageNo=0;$('#rows').innerHTML=rowTable(false);
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){$('#popup').hidden=true;document.body.classList.remove('navOpen')}
 if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)&&!$('#modal').open){e.preventDefault();$('#address').focus()}
});
$('#modal').addEventListener('cancel',()=>controller?.abort());
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-do]'),m=$('#modal'),popupBox=$('#popup');
 popupBox.hidden=true;
 if(!b){if(e.target===m){const r=m.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom){controller?.abort();m.close()}}return}
 const act=b.dataset.do,v=b.dataset.val;

 if(['nav','tab','reopen','related','pivot','focus'].includes(act))m.close();
 switch(act){
 case 'navToggle':document.body.classList.toggle('navOpen');break;
 case 'closeNav':document.body.classList.remove('navOpen');break;
 case 'nav':nav(v);break;
 case 'guide':case 'alerts':nav(act);break;

case 'network':picker();break;
 case 'switchChain':picker(true);break;
 case 'dirMore':filterDirectory(true);break;
 case 'pickNetwork':m.close();net=v;if(page==='explore'&&!D.address)render();else bar();$('#address').focus();window.scrollTo(0,0);break;
 case 'chooseFormat':m.close();search(b.dataset.addr,v);break;
 case 'tokenCheck':checkAsset();break;
 case 'scanAll':if(!D.scanning)scanPortfolio(D);else toast('Network scan in progress');break;
 case 'networkDetail':{
   if(v===D.chain){tab='sources';render();break}
   const n=D.networks.find(n=>n.chain===v);
   detail(chainNames[v],[['Provider',esc(n.provider)],['Height',n.height],['Native balance',esc(n.balance??'Unavailable')+' '+esc(NETWORKS[v].symbol)],['Nonce',n.nonce],['RPC details',esc(n.detail)],['Checked',stamp(n.checkedAt)]]);
   break;
 }
 case 'newSearch':case 'directoryPick':
  resetRun();D=emptyWallet();resetTab();net=v||'auto';
  if(act==='newSearch')$('#address').value='';
  nav('explore');$('#address').focus();break;

 case 'chain':m.close();if(v!==D.chain)search(D.address,v);else{tab='overview';render()}break;
 case 'net':net=v;bar();$('#address').focus();break;
 case 'focus':$('#address').focus();$('#address').select();break;
 case 'copy':try{await navigator.clipboard.writeText(v);if(m.open){b.innerHTML=I('check',16)}else toast('Copied to clipboard')}catch{modal('Copy this value','<p class="message">'+esc(v)+'</p>')}break;
 case 'cancel':case 'close':controller?.abort();m.close();break;
 case 'refresh':search(D.address,D.chain);break;
 case 'tab':filters={};tab=v;pageNo=0;query='';txKind=txFilter='all';nav('explore');break;
 case 'range':popup(b,[['all','All loaded'],['30','30 days'],['7','7 days'],['1','1 day']].map(([n,t])=>menuBtn('period',n,t,'',period===n?I('check',15):'')).join(''));break;
 case 'period':period=v;pageNo=0;render();break;
 case 'previousPeers':case 'nextPeers':pageNo+=act==='nextPeers'?1:-1;render();window.scrollTo(0,0);break;
 case 'expand':modal('Largest counterparties',flow(true),true);break;
 case 'peer':peerDetails(v);break;
 case 'tx':showTx(shownRows[+v]);break;
 case 'evidenceIn':showTx(D.transactions.find(t=>t.hash===findings()[+v].inboundHash));break;
 case 'evidenceTx':showTx(D.transactions.find(t=>t.hash===findings()[+v].hash));break;
 case 'pivot':search(v,D.chain);break;
 case 'related':filters={};tab='transactions';query=v;pageNo=0;txKind=txFilter='all';render();break;
 case 'prev':case 'next':case 'sort':
  if(act==='sort'){sortNewest=!sortNewest;pageNo=0}else pageNo+=act==='next'?1:-1;
  $('#rows').innerHTML=rowTable(false);break;
 case 'older':runAll(D,true);break;
 case 'pauseRun':stopRun();render();break;
 case 'resumeRun':runAll(D);break;
 case 'scope':coverageDialog();break;
 case 'restoreRun':restore(v);break;
 case 'compare':compareAttempts(v);break;
 case 'clearRuns':case 'deleteRun':ask(v?'Remove saved investigation?':'Erase all archived investigations?', 'This permanently removes the selected checkpoints from this browser.',()=>{
  if(!v||D.run?.id===v){stopRun();if(D.run){D.run.stored=0;D.run.erased=true}}
  SavedRuns.remove(v).then(showArchives).catch(()=>toast('Unable to remove saved records.'));
 });break;
 case 'tagFilter':case 'resetFilters':filters=v?{tag:v}:{};tab='transactions';query='';txKind=txFilter='all';pageNo=0;render();break;
 case 'watch':{
  const i=saved.watches.findIndex(w=>key(w)===key(D));
  if(i<0)saved.watches.unshift(snapshot(D));else saved.watches.splice(i,1);
  const ok=persist();render();if(ok)toast(i<0?'Added to watchlist':'Removed from watchlist');break}
 case 'toggleMonitor':saved.monitor=!saved.monitor;persist();render();break;
 case 'checkWatches':poll();break;
 case 'case':editCase();break;
 case 'editCase':editCase(+v);break;
 case 'caseDownload':download(JSON.stringify({...saved.cases[selectedCase],...Object.fromEntries(new FormData($('#caseForm')))},null,2),'case.json');break;
 case 'export':popup(b,menuBtn('download','print','Print / PDF with case notes','printer')+menuBtn('download','csv','Transactions CSV','file-spreadsheet')+(tab==='transactions'?menuBtn('download','filtered','Filtered CSV','file-spreadsheet'):'')+menuBtn('download','json','Investigation JSON','file-json')+menuBtn('download','analysis','Financial analysis','activity'));break;
 case 'download':exportData(v);break;
 case 'reopen':{const d=saved[categories[page][3]][+v];search(d.address,d.chain);break}
 case 'read':saved.alerts.forEach(x=>x.read=true);persist();render();break;
 case 'remove':{const a=saved[categories[page][3]],item=a[+v];ask('Remove this entry?','The selected local record will be deleted.',()=>{if(a.includes(item))a.splice(a.indexOf(item),1)});break}
 case 'clearHistory':ask('Clear search history?','This deletes the list of recent searches from this browser.',()=>saved.history=[]);break;
 case 'erase':ask('Erase local workspace?','This removes all cases, watches, alerts, agency entries, settings, search history and archived investigations from this browser.',()=>{saved={...defaultState,watches:[],history:[],cases:[],alerts:[],agency:[],monitor:false,remember:true,sweep:true,deep:true,checkpoints:true};resetRun();SavedRuns.remove().catch(()=>toast('Unable to clear investigation archives.'));D=emptyWallet();resetTab();$('#address').value=''});break;
 case 'riskInfo':modal('How review priority works',`<div class="prose"><p>A triage aid for analysts. It does not estimate the probability of a crime.</p><p><b>Priority</b> means an exact subject identifier on OFAC with a matching asset. <b>Elevated</b> means another list, provider or peer lead. <b>Review</b> means a local activity rule fired.</p><p><b>Routine</b> means no observed flags in the checked records. <b>Limited</b> means insufficient screening or ledger data without a finding. Check Sources for omissions at every level.</p><p>The rules look for amounts within 20% sent to a different address within one hour of receipt, or a peer receiving at least 55% of outflows with at least five resolved outgoing transfers. They use all loaded confirmed native transfers. Ordinary activity can meet either threshold.</p></div>`);break;
 case 'flowInfo':modal('How to read fund flow','<div class="prose"><p>Green paths show incoming value and purple paths show outgoing value. The map ranks peers separately on each side. Width reflects relative value within that side. Select a peer for details.</p><p>Only confirmed native activity with a resolved peer is shown. Bitcoin change, pooled transactions, contracts and token logs can make attribution unreliable. Totals may differ from the map.</p></div>');break;
 case 'metricInfo':modal('What the numbers cover',`<div class="prose"><p><b>Native balance</b> · ${D.balance==null?'Unavailable':esc(D.balance)+' '+D.symbol}</p><p>The native balance excludes tokens. USD estimates apply the latest retrieved rate to every amount. They do not reflect prices at transaction time.</p><p>Received and sent cover confirmed native activity in the selected loaded window. For BTC and SOL, values show net change including applicable fees. EVM totals omit internal calls. A dash means the amount is unavailable.</p><p>The lines show cumulative net flow, incoming and outgoing value by successive groups of records. The bars show transaction counts over equal time intervals. The total comes from the provider where available.</p>${D.notes?.map(n=>'<p>'+esc(n)+'</p>').join('')||''}</div>`);break;
 }
});
render();
if(location.protocol!=='file:')fetch('/api/config').then(r=>r.json()).then(c=>{config=c;if(['settings','library'].includes(page))render()}).catch(()=>toast('Start the local server for live lookups.'));
