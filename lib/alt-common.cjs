'use strict';
const {validate}=require('./alt-address.cjs');
const {setTimeout:sleep}=require('node:timers/promises');
const chains={};
function chain(key,name,symbol,explorerPrefix,provider,tokens=''){
  chains[key]={name,symbol,explorerPrefix,provider,tokens,history:'indexed'};
}
for(const [key,name,symbol] of [['litecoin','Litecoin','LTC'],['dogecoin','Dogecoin','DOGE'],['dash','Dash','DASH']]){
  chain(key,name,symbol,'https://live.blockcypher.com/'+symbol.toLowerCase()+'/address/','BlockCypher');
}
chain('bitcoincash','Bitcoin Cash','BCH','https://blockchair.com/bitcoin-cash/address/','Blockchain.com Haskoin');
chain('cardano','Cardano','ADA','https://cardanoscan.io/address/','Koios','Cardano native assets');
chain('xrp','XRP Ledger','XRP','https://livenet.xrpl.org/accounts/','XRPL Cluster + Honeycluster','Trust line balances');
chain('stellar','Stellar','XLM','https://stellar.expert/explorer/public/account/','Stellar Horizon','Stellar assets');
chain('tezos','Tezos','XTZ','https://tzkt.io/','TzKT API','FA tokens');
chain('algorand','Algorand','ALGO','https://allo.info/account/','AlgoNode','Algorand standard assets');
chain('hedera','Hedera','HBAR','https://hashscan.io/mainnet/account/','Hedera Mirror Node','Hedera tokens');
chain('ton','TON','TON','https://tonviewer.com/','TON Center','Jettons');

const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
function digits(v){
  return typeof v==='string'&&/^\d{1,120}$/.test(v)||count(v)!==null;
}
function units(value,decimals){
  if(!digits(value)||!digits(decimals)||Number(decimals)>80)return null;
  const d=Number(decimals);
  const n=String(BigInt(value)).padStart(d+1,'0');
  return d?(n.slice(0,-d)+'.'+n.slice(-d)).replace(/0+$/,'').replace(/\.$/,''):n;
}
const amount=v=>typeof v==='string'&&/^\d{1,90}(\.\d{1,90})?$/.test(v)?v:null;
function timestamp(v){
  if(typeof v==='string'&&/^\d{4}-\d\d-\d\dT/.test(v))v=Date.parse(v)/1000;
  return Number.isFinite(v)&&v>0&&v<9e10?new Date(v*1000).toISOString():null;
}
const safe=(s,max=24)=>String(s??'').replace(/[^\p{L}\p{N} ._:/-]/gu,'').trim().slice(0,max);
function token(symbol,contract,balance,name){
  return {symbol:safe(symbol)||'Asset',contract:safe(contract,180),name:safe(name,90)||safe(symbol),balance};
}
function check(condition){if(!condition)throw new Error('Invalid data')}
function cursorValue(cursor,re=/^\d{1,15}$/){
  check(!cursor||typeof cursor==='string'&&re.test(cursor));
  return cursor||'0';
}
function movement(address,from,to){
  const direction=from===address&&to===address?'self':from===address?'out':to===address?'in':'other';
  return {direction,peer:direction==='out'?to||null:direction==='in'?from||null:null};
}
const post=payload=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
const coolDown=new Map();
function context({address,chain,cursor,request}){
  const config=chains[chain];
  const id=config.provider.toLowerCase().replace(/[^a-z0-9]+/g,'-');
  const data={transactions:[],tokenTransfers:[],tokens:[],notes:[],nextCursor:null,balance:null,totalTx:null};
  let ok=0,blocked=false;
  const errors=new Set();
  function warn(s){errors.add(s)}
  function row(hash,time,block,url,props={}){
    check(typeof hash==='string'&&/^[\w.+/=-]{10,180}$/.test(hash));
    return {hash,time:timestamp(time),block:count(block),url,source:data.historySource||id,amount:null,fee:null,
      direction:'other',peer:null,status:'confirmed',...props};
  }
  async function read(label,url,options,fn){
    if(blocked){warn(label+' deferred after rate limit');return null}
    try{
      if(chain==='ton'||id==='blockcypher'){
        const next=Math.max(coolDown.get(id)||0,Date.now());
        if(next-Date.now()>4800){warn(label+' deferred to respect rate limits');return null}
        coolDown.set(id,next+(chain==='ton'?1150:400));
        if(next>Date.now())await sleep(next-Date.now());
        if(blocked){warn(label+' deferred after rate limit');return null}
      }
      const response=await request(url,{timeout:9500,...options});
      const parsed=fn(response);
      ok++;
      return parsed;
    }catch(e){
      if(e.status===429)blocked=true;
      warn(label+(e.status===429?' rate limited':Number.isInteger(e.status)?' HTTP '+e.status:' unavailable or incomplete'));
      return null;
    }
  }
  function finish(){
    if(!cursor&&data.balance===null)warn('Balance unknown');
    if(chain==='tezos')data.notes.push('Powered by TzKT API (https://api.tzkt.io).');
    const detail=[chain==='tezos'?'Powered by TzKT API':'',ok?(data.transactions.length+data.tokenTransfers.length)+' records':'',
      data.tokens.length?data.tokens.length+' token balances':'',...errors].filter(Boolean).join(' · ');
    if(data.sources){
      const source=data.sources.find(s=>s.id===data.historySource);
      if(source){
        if(source.status==='error'&&ok||source.status==='ok'&&errors.size)source.status='partial';
        source.detail=[source.detail,detail].filter(Boolean).join(' · ');
      }
    }else data.sources=[{id,name:config.provider,status:!ok?'error':errors.size?'partial':'ok',detail,
        url:config.explorerPrefix+address}];
    return data;
  }
  return {address,chain,cursor,config,data,read,row,warn,finish,request};
}
module.exports={count,digits,units,amount,token,check,cursorValue,movement,post,chains,context,validate,safe};
