'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const settings=path.join(__dirname,'.env');
if(require.main===module&&fs.existsSync(settings)) process.loadEnvFile(settings);
const {request}=require('./lib/net.cjs');
const {lookups,EVM,SYMBOL}=require('./lib/intelligence.cjs');
const {screen,warm}=require('./lib/screen.cjs');
const {networks,providers,identify}=require('./lib/registry.cjs');
const portfolio=require('./lib/portfolio.cjs');
const port=Number(process.env.TRACEFOLD_PORT||4587);
const files={'index.html':'text/html; charset=utf-8','app.css':'text/css','app.js':'text/javascript','icons.js':'text/javascript','inter.woff2':'font/woff2','mark.svg':'image/svg+xml'};
for(const file of ['history','intel','desk','compare','agency'])files[file+'.js']='text/javascript';
const failure=(id,name)=>({sources:[{id,name,status:'error',detail:'This check could not be completed.'}]});
async function investigate({address,chain,symbol,cursor},emit){
  const ctx={address,chain,request,cursor};
  const startedAt=new Date().toISOString();
  emit({stage:'start',address,chain,symbol,startedAt});
  let data={address,chain,symbol,startedAt,sources:[],findings:[],networks:[],transactions:[],tokenTransfers:[],tokens:[]};
  function merge(part,stage){
    const {sources=[],findings=[],...rest}=part;
    data={...data,...rest,sources:[...data.sources,...sources.map(s=>({checkedAt:new Date().toISOString(),...s}))],findings:[...data.findings,...findings]};
    emit({stage,sources:sources.map(s=>({name:s.name,status:s.status}))});
  }
  const warming=warm(request,chain).catch(()=>{});
  const jobs=cursor?[]:lookups(ctx).map(p=>p.then(r=>merge(r,'context')));
  const provider=providers[chain];
  if(!cursor&&EVM[chain]&&process.env.LIFI_ENABLED!=='false'){
    const choices=await portfolio.catalog(request);
    ctx.extraTokens=(choices[chain]||[]).slice(0,14);
  }
  let ledger;
  try{ledger=await provider.lookup(ctx)}catch{ledger=failure('ledger','Blockchain data')}
  merge(ledger,'ledger');
  const peers=[...new Set([...data.transactions,...data.tokenTransfers].filter(t=>t.status==='confirmed'&&t.peer&&t.peer!==address&&/[1-9]/.test(t.amount)).map(t=>t.peer))];
  await warming;
  try {merge(await screen({...ctx,peers}),'screen')}catch{merge(failure('screen','Watchlist screening'),'screen')}
  await Promise.allSettled(jobs);
  data.peerCount=peers.length;
  if(data.balance==null&&data.altBalance!=null){data.balance=data.altBalance;data.balanceSource='blockcypher'}
  if(data.balance!=null&&data.altBalance!=null&&data.altBalance!==data.balance){
    const source=data.sources.find(s=>s.id==='blockcypher');
    if(source){source.status='partial';source.detail+=' · Differs from primary balance. Check chain heights.'}
  }
  if(data.totalTx==null&&data.altCount!=null){data.totalTx=data.altCount;data.totalTxType='approx'}
  data.checkedAt=new Date().toISOString();
  data.sources.sort((a,b)=>a.name.localeCompare(b.name));
  data.networks.sort((a,b)=>a.chain.localeCompare(b.chain));
  emit({stage:'done',data});
}
let active=0;
function server(){
 return http.createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  const fail=(code,message)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify({message}))};
  const host=req.headers.host;
  if(!['127.0.0.1:'+req.socket.localPort,'localhost:'+req.socket.localPort].includes(host)||
    (req.headers.origin&&req.headers.origin!=='http://'+host))return fail(403,'Local requests only.');
  const name=req.url==='/'?'index.html':req.url.slice(1);
  if(req.method==='GET'&&Object.hasOwn(files,name)){
    res.writeHead(200,{'Content-Type':files[name]});fs.createReadStream(path.join(__dirname,'public',name)).pipe(res);return;
  }
  if(req.method==='GET'&&name==='networks.js'){
    res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end('const NETWORKS='+JSON.stringify(networks)+';');return;
  }
  if(req.method==='GET'&&name==='api/config'){
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({lifi:process.env.LIFI_ENABLED!=='false',ankr:!!process.env.ANKR_API_KEY,tron:!!process.env.TRONGRID_API_KEY,
      goplus:process.env.GOPLUS_ENABLED!=='false',cryptolabel:process.env.CRYPTOLABEL_ENABLED!=='false',
      privateBtc:!!process.env.BTC_ESPLORA_URL,privateSol:!!process.env.SOLANA_RPC_URL,
      routescan:! /^(false|off|0)$/i.test(process.env.ROUTESCAN_ENABLED||'')}));return;
  }
  if(req.method!=='POST'||!['api/investigate','api/network-scan','api/asset'].includes(name))return fail(404,'Not found.');
  if(req.headers['content-type']!=='application/json'||req.headers['x-tracefold']!=='1')return fail(415,'Use the dashboard.');
  if(active>=4)return fail(429,'Too many concurrent searches. Try again shortly.');
  let input;
  try{
    let body='';
    for await(const b of req){body+=b.toString();if(body.length>5400)return fail(413,'Request too long.')}
    input=JSON.parse(body);
    if(!input||typeof input!=='object'||input.cursor!=null&&(typeof input.cursor!=='string'||input.cursor.length>4096))throw Error();
  }catch{return fail(400,'Invalid request.')}
  let target;
  try{target=identify(input.address,input.chain)}catch(e){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({message:e.message,choices:e.choices}));return}
  if(name!=='api/investigate'&&!EVM[target.chain])return fail(400,'Select an EVM network.');
  if(name==='api/asset'){
    active++;
    try{const token=await portfolio.contractLookup({...target,kind:input.kind,contract:input.contract,tokenId:input.tokenId,request});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(token))}
    catch{return fail(400,'Unable to verify this asset. Check the network, contract, token type and ID.')}
    finally{active--}
    return;
  }
  res.writeHead(200,{'Content-Type':'application/x-ndjson'});
  const emit=x=>{if(!res.destroyed)res.write(JSON.stringify(x)+'\n')};
  active++;
  try{if(name==='api/network-scan') await portfolio.scan({...target,request},emit,()=>res.destroyed);else await investigate({...target,cursor:input.cursor||null},emit)}
  catch{emit({stage:'error',message:'This investigation did not finish. Please retry.'})}
  finally{active--;res.end()}
 });
}
if(require.main===module){
 const app=server();
 app.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port in use. If Tracefold is already running, open http://127.0.0.1:'+port:'Unable to start the local server.');process.exitCode=1});
 if(!Number.isInteger(port)||port<1024||port>65535) throw Error('Use a port between 1024 and 65535.');
 app.listen(port,'127.0.0.1',()=>{
   const url='http://127.0.0.1:'+port;
   console.log('Tracefold  |  '+url+'\nKeep this window open. Press Ctrl+C to stop.');
   if(process.platform==='win32'&&process.argv.includes('--open')){
     require('node:child_process').execFile('explorer.exe',[url],{windowsHide:true},()=>{});
   }
 });
}
module.exports={identify,investigate,server};
