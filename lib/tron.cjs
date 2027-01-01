'use strict';
const {createHash} = require('node:crypto');
const {setTimeout:wait} = require('node:timers/promises');
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha=x=>createHash('sha256').update(x).digest();
const check=b=>sha(sha(b)).subarray(0,4);
function validateTron(s) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return false;
  let n=0n;
  for (const ch of s) n=n*58n+BigInt(alphabet.indexOf(ch));
  const buf=Buffer.from(n.toString(16).padStart(50,'0'),'hex');
  return buf.length===25 && buf[0]===0x41 && check(buf.subarray(0,21)).equals(buf.subarray(21));
}
function base58(hex) {
  if (validateTron(hex)) return hex;
  if(!/^41[\da-f]{40}$/i.test(hex))return null;
  const b=Buffer.from(hex,'hex');
  let n=BigInt('0x'+hex+check(b).toString('hex')),s='';
  while(n){s=alphabet[Number(n%58n)]+s;n/=58n}
  return s;
}
function units(value,d=6){
  if(value==null||!Number.isInteger(d)||d<0||d>80||!/^\d{1,120}$/.test(value)||
    typeof value==='number'&&!Number.isSafeInteger(value))return null;
  if(!d)return String(value);
  const n=String(value).padStart(d+1,'0');
  return (n.slice(0,-d)+'.'+n.slice(-d)).replace(/0+$/,'').replace(/\.$/,'');
}
const when=ms=>Number.isSafeInteger(ms)&&ms>0&&ms<9e13?new Date(ms).toISOString():null;
function parseTx(t,address,token){
  const hash=token?t.transaction_id:t.txID;
  if(!/^[a-f0-9]{64}$/i.test(hash))return null;
  const c=t.raw_data?.contract?.[0],v=c?.parameter?.value||{};
  const from=base58(token?t.from:v.owner_address),to=base58(token?t.to:v.to_address||v.contract_address);
  if(token && (t.type!=='Transfer'||!t.token_info||t.token_info.type==='trc721'))return null;
  const direction=from===address&&to===address?'self':from===address?'out':to===address?'in':'other';
  const method=token?t.type:c?.type;
  const amount=token?units(t.value,Number(t.token_info.decimals)):
    method==='TransferContract'?units(v.amount):method==='TriggerSmartContract'?units(v.call_value??0):null;
  const success=token||t.ret?.[0]?.contractRet==='SUCCESS';
  return {hash,time:when(t.block_timestamp),direction,amount,method,from,to,
    peer:direction==='out'?to:direction==='in'?from:null,
    status:success?'confirmed':t.ret?.[0]?.contractRet?'failed':'unknown',
    block:t.blockNumber??null,fee:token?null:units(t.ret?.[0]?.fee),
    url:'https://tronscan.org/#/transaction/'+hash,source:'trongrid',
    ...(token?{symbol:String(t.token_info.symbol||'TRC-20').slice(0,20),contract:base58(t.token_info.address)}:{})};
}
// TronGrid limits anonymous traffic by credits per second, including across concurrent searches.
let last=0;
async function acquire(){
  const next=Math.max(last+1150,Date.now());last=next;
  if(next>Date.now())await wait(next-Date.now());
}
async function lookup({address,request,cursor}) {
  const url='https://api.trongrid.io/v1/accounts/'+address;
  const headers=process.env.TRONGRID_API_KEY?{'TRON-PRO-API-KEY':process.env.TRONGRID_API_KEY}:{};
  const warnings=[];
  let rateLimited=false;
  async function read(path,label){
    if(rateLimited){warnings.push(label+' deferred after rate limit');return null}
    await acquire();
    try{
      const r=await request(url+path,{headers});
      if(r?.success!==true||!Array.isArray(r.data))throw new Error();
      return r;
    }catch(e){
      if(e.status===429)rateLimited=true;
      warnings.push(label+(rateLimited?' rate limited': ' unavailable'));return null;
    }
  }
  const historyGaps=[];
  const valid=x=>x===null||typeof x==='string'&&/^[A-Za-z0-9_=+\/-]{0,1350}$/.test(x);
  const keys=cursor?JSON.parse(Buffer.from(cursor,'base64url').toString()):[address,'',''];
  if(!Array.isArray(keys)||keys.length!==3||keys[0]!==address||!valid(keys[1])||!valid(keys[2]))throw Error('Invalid TronGrid marker');
  const a=cursor?null:await read('','Balance');
  const next=[address,null,null];
  async function stream(i,path,name){
    const fp=keys[i];
    if(fp===null)return null;
    const result=await read(path+'?only_confirmed=true&limit=200'+(fp?'&fingerprint='+encodeURIComponent(fp):''),name);
    if(!result){historyGaps.push(name+' request failed');next[i]=fp;return null}
    const marker=result.meta?.fingerprint;
    if(marker&&(!valid(marker)||marker===fp))historyGaps.push(name+' provided an invalid or repeated marker');
    else if(marker)next[i]=marker;
    else if(result.data.length>=200)historyGaps.push(name+' returned a full page without a marker');
    return result;
  }
  const b=await stream(1,'/transactions','TRX');
  const c=await stream(2,'/transactions/trc20','TRC-20');
  const nextCursor=next.slice(1).some(k=>k!==null)?Buffer.from(JSON.stringify(next)).toString('base64url'):null;
  warnings.push(...historyGaps);
  const account=a?.data?.[0];
  const balance=a?units(account?.balance??0):null;
  const transactions=(b?.data||[]).map(t=>parseTx(t,address,false)).filter(Boolean);
  const tokenTransfers=(c?.data||[]).map(t=>parseTx(t,address,true)).filter(Boolean);
  const known=new Map(tokenTransfers.filter(t=>t.contract).map(t=>[t.contract,t.symbol]));
  const tokens=[];
  for(const row of (account?.trc20||[]).slice(0,100)){
    for(const [contract,raw] of Object.entries(row)){
      const info=(c?.data||[]).find(x=>x.token_info?.address===contract)?.token_info;
      if(info&&validateTron(contract))tokens.push({contract,symbol:known.get(contract)||'TRC-20',name:info.name,balance:units(raw,Number(info.decimals))});
    }
  }
  const sources=[{id:'trongrid',name:'TronGrid',url:'https://developers.tron.network/docs/api',
    status:!a&&!b&&!c?'error':warnings.length?'partial':'ok',
    detail:[b?transactions.length+' confirmed-chain records':'',c?tokenTransfers.length+' recent token transfers':'',...warnings].filter(Boolean).join(' · ')}];
  return {transactions,tokenTransfers,balance,totalTx:null,tokens,sources,nextCursor,historyGaps,
    notes:['TRX values cover top-level transfers and attached call value. TRX and TRC-20 use independent provider pages. Only Transfer events with supported metadata are included. Balances use available metadata from the opening page.']};
}
module.exports={lookup,validateTron,base58,units};
