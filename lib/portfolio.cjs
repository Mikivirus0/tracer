'use strict';
const {chains,quick}=require('./evm.cjs');
const {units,checksum}=require('./native.cjs');
const native='0x'+'0'.repeat(40);
const byId=new Map(Object.keys(chains).map(k=>[chains[k].id,k]));
const clean=(x,max=40)=>String(x??'').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,max);
const tokenURL='https://docs.li.fi/sdk/token-management';
function fromList(x,id){
 if(!x||Number(x.chainId)!==id||!/^0x[\da-f]{40}$/i.test(x.address)||!Number.isInteger(x.decimals)||x.decimals<0||x.decimals>255||x.verificationStatus==='flagged')return null;
 return {contract:x.address.toLowerCase(),symbol:clean(x.symbol)||'ERC-20',name:clean(x.name,100),decimals:x.decimals,source:'lifi'};
}
function parseWallet(r,address){
 if(r?.walletAddress?.toLowerCase()!==address||!r.balances||typeof r.balances!=='object'||Array.isArray(r.balances))throw Error('Unverified token response');
 const assets={},skipped=new Set();let received=0,ignored=0;
 for(const [raw,rows] of Object.entries(r.balances)){
  const id=Number(raw),key=byId.get(id);
  if(!Array.isArray(rows))throw Error('Invalid token list');
  if(!key){skipped.add(id);continue}
  const tokens=[];
  for(const t of rows){
   received++;
   const meta=fromList(t,id);
   if(!meta||units(t.amount,meta.decimals)==null){ignored++;continue}
   if(meta.contract===native||BigInt(t.amount)===0n)continue;
   tokens.push({...meta,balance:units(t.amount,meta.decimals)});
  }
  assets[key]=[...new Map(tokens.map(t=>[t.contract,t])).values()];
 }
 return {assets,skipped:[...skipped],ignored,truncated:Number(r.limit)>0&&received>=r.limit};
}
async function wallet(ctx){
 const src={id:'lifi',name:'LI.FI',url:tokenURL,status:'ok'};
 try{
  const r=await ctx.request('https://li.quest/v1/wallets/'+ctx.address+'/balances',{timeout:16500,maxBytes:4000000});
  const parsed=parseWallet(r,ctx.address);
  const counts=Object.values(parsed.assets).filter(a=>a.length).map(a=>a.length);
  src.detail=counts.reduce((s,n)=>s+n,0)+' indexed token holdings on '+counts.length+' supported networks. Filters, quotas and indexing gaps apply.';
  if(parsed.skipped.length||parsed.ignored||parsed.truncated){
   src.status='partial';src.detail+=' '+parsed.ignored+' records omitted, '+parsed.skipped.length+' unsupported networks.'+(parsed.truncated?' Response cap reached.':'');
  }
  return {source:src,assets:parsed.assets};
 }catch(e){
  src.status='error';src.detail=e.status===429?'Portfolio query rate limited.':'Indexed portfolio unavailable. Direct checks are independent.';
  return {source:src,assets:{}};
 }
}
let catalogCache;
async function catalog(request){
 if(catalogCache&&catalogCache.until>Date.now())return catalogCache.load;
 const load=(async()=>{
  const r=await request('https://li.quest/v1/tokens?limit=100',{maxBytes:9000000,timeout:8500});
  if(!r?.tokens||!Array.isArray(r.tokens[1]))throw Error('Invalid registry');
  const out={};
  const priority=['USDC','USDT','USDT0','USD₮0','WETH','DAI','WBTC','WBNB','USDC.E','WAVAX','WPOL','LINK','UNI'];
  for(const [key,c] of Object.entries(chains)){
   const list=(r.tokens[c.id]||[]).filter(x=>x.verificationStatus==='verified'&&x.address!==native).map(x=>fromList(x,c.id)).filter(Boolean);
   const score=t=>{const i=priority.indexOf(t.symbol.toUpperCase());return i<0?100:i};
   out[key]=list.sort((a,b)=>score(a)-score(b));
  }
  return out;
 })();
 catalogCache={load,until:Date.now()+6*3600000};
 try{return await load}catch{catalogCache=null;return {}}
}
function mergeTokens(direct,indexed){
 const map=new Map();
 for(const t of [...(indexed||[]),...(direct||[])]){
  if(!t?.contract)continue;
  if(t.balance==='0')map.delete(t.contract);else map.set(t.contract,t);
 }
 return [...map.values()];
}
// Address-level queries are bounded. A network error never turns into a zero balance.
async function scan(ctx,send,closed=()=>false){
 const list=Object.keys(chains).filter(k=>k!==ctx.chain);
 const enabled=process.env.LIFI_ENABLED!=='false';
 const catalogPromise=enabled?catalog(ctx.request):Promise.resolve({});
 const indexPromise=enabled?wallet(ctx):Promise.resolve({assets:{}});
 const extras=await catalogPromise;
 const records={};
 const workers=Array.from({length:5},async()=>{
  while(list.length&&!closed()){
   const chain=list.shift(),cfg=chains[chain];
   const options=extras[chain]||[],extraTokens=options.filter(t=>![cfg.usdc,cfg.weth].includes(t.contract)).slice(0,cfg.usdc?3:5);
   try{
    const r=await quick({...ctx,chain,extraTokens,request:(url,opt)=>ctx.request(url,{...opt,timeout:Math.min(5800,opt.timeout)})},true);
    const summary={chain,balance:r.balance,nonce:r.nonce,height:r.height,isContract:r.isContract,tokenChecks:r.tokenChecks,checkedAt:new Date().toISOString(),
     tokens:r.tokens,provider:r.sources[0].name,detail:r.sources[0].detail,status:r.sources[0].status};
    records[chain]=summary;send({stage:'network',network:{...summary,tokens:mergeTokens(summary.tokens)}});
   }catch{records[chain]={chain,balance:null,tokens:[],status:'error',detail:'No verified response.'};send({stage:'network',network:records[chain]})}
  }
 });
 await Promise.all(workers);
 if(closed())return;
 const {assets,source}=await indexPromise;
 const networks=Object.entries(records).map(([k,v])=>({...v,tokens:mergeTokens(v.tokens,assets[k])}));
 send({stage:'done',data:{networks,source,selectedTokens:assets[ctx.chain]||[],catalog:Object.keys(extras).length}});
}
function decodeText(value){
 if(!/^0x[\da-f]{64,640}$/i.test(value))return '';
 const b=Buffer.from(value.slice(2),'hex');
 if(b.length===32)return clean(b.toString());
 if(b.length>=64&&b.readUInt32BE(28)===32){
  const len=b.readUInt32BE(60);
  if(len<=b.length-64)return clean(b.subarray(64,64+len).toString());
 }
 return '';
}
function check(flag){if(!flag)throw Error('Unverified asset. Check the contract, network, token standard and token ID.')}
async function contractLookup({chain,address,contract,kind,tokenId,request}){
 const cfg=chains[chain];
 check(cfg&&typeof contract==='string'&&/^0x[0-9a-fA-F]{40}$/.test(contract)&&['ERC-20','ERC-721','ERC-1155'].includes(kind));
 if(/[A-F]/.test(contract)&&/[a-f]/.test(contract))check(checksum(contract)===contract);
 contract=contract.toLowerCase();
 const nft=kind!=='ERC-20',single=kind==='ERC-721';
 if(nft)check(typeof tokenId==='string'&&/^\d{1,78}$/.test(tokenId)&&BigInt(tokenId)<(1n<<256n));
 const id=nft?BigInt(tokenId).toString(16).padStart(64,'0'):'',owner=address.slice(2).padStart(64,'0');
 const payloads=nft?[single?'0x6352211e'+id:'0x00fdd58e'+owner+id,'0x01ffc9a7'+(single?'80ac58cd':'d9b67a26').padEnd(64,'0')]:
 ['0x70a08231'+owner,'0x313ce567','0x95d89b41','0x06fdde03','0x01ffc9a7'+'80ac58cd'.padEnd(64,'0')];
 const batch=[['eth_chainId',[]],['eth_getCode',[contract,'latest']],...payloads.map(data=>['eth_call',[{to:contract,data},'latest']])].map(([method,params],id)=>({method,params,jsonrpc:'2.0',id}));
 const result=await request(cfg.rpcUrl,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(batch),maxBytes:350000});
 check(Array.isArray(result));
 const get=id=>result.find(r=>r.id===id&&!r.error)?.result;
 check(Number(get(0))===cfg.id&&/^0x[\da-f]{2,}$/i.test(get(1))&&/^0x[\da-f]{64}$/i.test(get(2))&&/^0x[\da-f]{64}$/i.test(get(3)));
 let balance,symbol,name;
 if(nft){
  check(BigInt(get(3))===1n);
  if(single)check(/^0x0{24}[a-f0-9]{40}$/i.test(get(2)));
  balance=single?(get(2).slice(-40).toLowerCase()===address.slice(2)?'1':'0'):BigInt(get(2)).toString();
  symbol=kind;name='Token #'+tokenId;
 }else{
  check(Number(get(6))!==1&&BigInt(get(3))<=255n);
  balance=units(BigInt(get(2)),Number(get(3)));symbol=decodeText(get(4))||kind;name=decodeText(get(5))||'Unlabeled contract';
 }
 return {contract,chain,kind,balance,symbol,name,source:cfg.provider,checkedAt:new Date().toISOString(),...(nft?{tokenId}:{})};
}
module.exports={scan,parseWallet,catalog,mergeTokens,contractLookup};
