'use strict';
const {networks}=require('./registry.cjs');
const EVM=Object.fromEntries(Object.entries(networks).filter(([,v])=>v.family==='EVM').map(([k,v])=>[k,v.chainId]));
const SYMBOL=Object.fromEntries(Object.entries(networks).map(([k,v])=>[k,v.symbol]));
const GOPLUS=new Set([1,56,42161,137,204,324,59144,8453,534352,10,43114,25,100,321,201022,4663,988]);
const pairs={BTC:'XXBTZUSD',ETH:'XETHZUSD',XRP:'XXRPZUSD',XLM:'XXLMZUSD',LTC:'XLTCZUSD',DOGE:'XDGUSD'};
const traded=new Set('BTC ETH TRX SOL XRP XLM LTC DOGE BCH DASH ADA ALGO HBAR TON XTZ SUI APT NEAR DOT KSM AVAX BNB POL CRO MNT FLR GNO MON BERA ATOM OSMO INJ SEI KAVA HYPE PLS CHZ FLOW ETC CELO KAIA TIA DYM EVMOS AKT JUNO SCRT'.split(' '));
const LABELS={
  cybercrime:'Cybercrime',money_laundering:'Money laundering',gas_abuse:'Gas abuse',
  financial_crime:'Financial crime',darkweb_transactions:'Dark web transactions',reinit:'Redeployable code',
  phishing_activities:'Phishing',fake_kyc:'False KYC',blacklist_doubt:'Suspected abuse',
  fake_standard_interface:'Nonstandard interface',stealing_attack:'Theft',blackmail_activities:'Extortion',
  sanctioned:'Sanctions',malicious_mining_activities:'Malicious mining',mixer:'Mixer',
  fake_token:'Impersonation token',honeypot_related_address:'Honeypot link'
};
const info=(id,name,url,detail,status='ok')=>({id,name,url,status,detail,checkedAt:new Date().toISOString()});
async function source(meta,fn){
  try{
    const {detail,status,...result}=await fn();
    return {...result,sources:[info(...meta,detail,status)]};
  }catch(e){
    return {sources:[info(...meta,e.status===429?'Rate limit reached. Try again later.':e.status?'HTTP '+e.status+' · check unavailable':'No usable response. Check unavailable.','error')]};
  }
}
async function goPlus({address,chain,request}){
  const url='https://gopluslabs.io/en/aml-api';
  return source(['goplus','GoPlus Security',url],async()=>{
    const r=await request('https://api.gopluslabs.io/api/v1/address_security/'+address+'?chain_id='+(EVM[chain]||chain));
    const result=r?.result;
    if(r?.code!==1||!result||!Object.keys(LABELS).some(key=>['0','1'].includes(String(result[key]))))throw Error();
    const signals=Object.keys(LABELS).filter(key=>String(result[key])==='1').map(k=>LABELS[k]);
    if(Number(result.number_of_malicious_contracts_created)>0)signals.push('Flagged contract creation');
    const findings=signals.map(s=>({address,sourceId:'goplus',title:'GoPlus flag · '+s,
      relationship:'direct',scope:'chain',url,detail:'Provider-assigned address label. Confirm the underlying activity independently. This does not establish identity or intent.'}));
    const count=Object.keys(LABELS).filter(k=>['0','1'].includes(String(result[k]))).length;
    return {findings,detail:count+' indicators returned · '+signals.length+' flagged',status:count<5?'partial':'ok'};
  });
}
function ens({address,request}){
  return source(['ens','ENS Ideas','https://ensideas.com/about'],async()=>{
    const r=await request('https://api.ensideas.com/ens/resolve/'+address);
    if(r?.address?.toLowerCase()!==address)throw Error();
    const ensName=typeof r.name==='string'?r.name.slice(0,130).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,''):null;
    return {ensName,detail:ensName?'Reverse record · '+ensName+' · cached up to 24 h':'No reverse name returned'};
  });
}
function cypher({address,chain,request}){
  return source(['blockcypher','BlockCypher','https://www.blockcypher.com/dev/'],async()=>{
    const btc=chain==='bitcoin';
    const data=await request('https://api.blockcypher.com/v1/'+(btc?'btc':'eth')+'/main/addrs/'+(btc?address:address.slice(2))+'/balance',{format:'text'});
    const r=JSON.parse(data);
    const digits=data.match(/"balance"\s*:\s*(\d+)\s*[,}]/)?.[1];
    if(!digits||(btc?r.address!==address:r.address?.toLowerCase()!==address.slice(2))||!Number.isSafeInteger(r.n_tx))throw Error();
    const d=btc?8:18;
    const padded=digits.padStart(d+1,'0');
    const altBalance=(padded.slice(0,-d)+'.'+padded.slice(-d)).replace(/0+$/,'').replace(/\.$/,'');
    return {altBalance,altCount:r.n_tx,detail:'Balance check · '+altBalance+' '+SYMBOL[chain]+' · '+r.n_tx+' transactions by provider count'};
  });
}
let marketCache;
async function market({request,chain}){
  return source(['kraken','Kraken','https://docs.kraken.com/api/docs/rest-api/get-ticker-information/'],async()=>{
    const symbol=SYMBOL[chain];
    if(!marketCache||Date.now()-marketCache.at>60000){
      const r=await request('https://api.kraken.com/0/public/Ticker');
      if(!r?.result)throw Error();
      marketCache={rates:r.result,at:Date.now()};
    }
    const price=Number(marketCache.rates[pairs[symbol]||symbol+'USD']?.c?.[0]);
    if(!Number.isFinite(price)||price<=0)throw Error();
    return {price,priceTime:new Date(marketCache.at).toISOString(),detail:symbol+' / USD · $'+price+' at retrieval. Current estimate only.'};
  });
}
function attribution({address,chain,request}){
  const clean=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,90):'';
  return source(['cryptolabel','CryptoLabel','https://cryptolabel.io/docs'],async()=>{
    const result=await request('https://cryptolabel.io/api/v1/address/'+chain+'/'+address,{timeout:8000});
    const target=chain==='ethereum'?result?.address?.value?.toLowerCase():result?.address?.value;
    if(target!==address||result?.query?.chain!==chain||!Array.isArray(result.labels))throw Error();
    // Never promote unverified individual names into identity assertions.
    const entity=['exchange','bridge','protocol','dex','custodian','defi','cex'].includes(result.entity?.category)?clean(result.entity.name):'';
    const roles=result.labels.slice(0,20).map(l=>({
      name:clean(l.readableType),category:clean(l.readableCategory),method:clean(l.readableMethod),
      status:clean(l.readableStatus),source:clean(l.readableSourceType)
    })).filter(l=>l.name);
    const description=roles.map(l=>l.name+' ('+[l.method,l.status].filter(Boolean).join(', ')+')').join(' · ');
    return {entity,roles,detail:[entity?'Service label · '+entity:'No service name shown',description,'Unverified third-party attribution. Verify independently.'].filter(Boolean).join(' · ')};
  });
}
function lookups(ctx){
  const jobs=traded.has(SYMBOL[ctx.chain])?[market(ctx)]:[];
  if((GOPLUS.has(EVM[ctx.chain])||['tron','solana'].includes(ctx.chain))&&process.env.GOPLUS_ENABLED!=='false')jobs.push(goPlus(ctx));
  if(['ethereum','tron','bitcoin'].includes(ctx.chain)&&!(ctx.chain==='bitcoin'&&process.env.BTC_ESPLORA_URL)&&process.env.CRYPTOLABEL_ENABLED!=='false')jobs.push(attribution(ctx));
  if(ctx.chain==='ethereum')jobs.push(ens(ctx));
  if(ctx.chain==='ethereum'||(ctx.chain==='bitcoin'&&!process.env.BTC_ESPLORA_URL))jobs.push(cypher(ctx));
  return jobs;
}
module.exports={lookups,EVM,SYMBOL,goPlus,attribution};
