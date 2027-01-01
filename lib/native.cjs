'use strict';
// Public address reads. No secret material, transaction signing or arbitrary RPC methods.
const {createHash}=require('node:crypto');
const {blake2b,keccak_256}=require('./hashes.cjs');
const chains={
 near:{name:'NEAR',symbol:'NEAR',provider:'NEAR RPC, FastNEAR, NearBlocks',explorerPrefix:'https://nearblocks.io/address/',history:'indexed',tokens:'NEP-141'},
 sui:{name:'Sui',symbol:'SUI',provider:'Sui GraphQL',explorerPrefix:'https://suiscan.xyz/mainnet/account/',history:'indexed',tokens:'Sui coins'},
 aptos:{name:'Aptos',symbol:'APT',provider:'Aptos Labs',explorerPrefix:'https://explorer.aptoslabs.com/account/',history:'outgoing',tokens:'USDC'},
 polkadot:{name:'Polkadot Asset Hub',symbol:'DOT',provider:'Polkadot RPC',explorerPrefix:'https://assethub-polkadot.subscan.io/account/',history:'none',tokens:'',ss58:0,decimals:10},
 kusama:{name:'Kusama Asset Hub',symbol:'KSM',provider:'Kusama RPC',explorerPrefix:'https://assethub-kusama.subscan.io/account/',history:'none',tokens:'',ss58:2,decimals:12}
};
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function ss58(s,chain){
 if(!/^[1-9A-HJ-NP-Za-km-z]{45,49}$/.test(s))return null;
 let n=0n;
 for(const c of s)n=n*58n+BigInt(alphabet.indexOf(c));
 const hex=n.toString(16),raw=Buffer.concat([Buffer.alloc(s.match(/^1*/)[0].length),Buffer.from(hex.length%2?'0'+hex:hex,'hex')]);
 if(raw.length!==35||raw[0]!==chains[chain].ss58)return null;
 const digest=createHash('blake2b512').update('SS58PRE').update(raw.subarray(0,33)).digest();
 return digest.subarray(0,2).equals(raw.subarray(33))?raw.subarray(1,33):null;
}
function validate(address,chain){
 if(typeof address!=='string')return null;
 if(chain==='sui'||chain==='aptos')return /^0x[a-fA-F0-9]{64}$/.test(address)?address.toLowerCase():null;
 if(chain==='near')return address.length<=64&&/^[a-z0-9]+(?:[-_.][a-z0-9]+)*\.near$/.test(address)?address:null;
 if(['polkadot','kusama'].includes(chain))return ss58(address,chain)?address:null;
 return null;
}
function checksum(a){
 if(!/^0x[\da-f]{40}$/i.test(a))return null;
 const raw=a.slice(2).toLowerCase(),digest=Buffer.from(keccak_256(Buffer.from(raw))).toString('hex');
 return '0x'+Array.from(raw,(c,i)=>parseInt(digest[i],16)>=8?c.toUpperCase():c).join('');
}
function units(raw,d){
 if(!['bigint','string','number'].includes(typeof raw))return null;
 if(!Number.isInteger(d)||d<0||d>255||!/^\d{1,155}$/.test(String(raw))||typeof raw==='number'&&!Number.isSafeInteger(raw))return null;
 const v=BigInt(raw).toString().padStart(d+1,'0');return d?(v.slice(0,-d)+'.'+v.slice(-d)).replace(/0+$/,'').replace(/\.$/,''):v;
}
const post=body=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),timeout:11000});
const source=(id,name,url,detail,status='ok')=>({id,name,url,detail,status});
const init=()=>({balance:null,totalTx:null,transactions:[],tokenTransfers:[],tokens:[],notes:[],sources:[],nextCursor:null});
const safe=s=>String(s??'').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,75);
const ok=x=>{if(!x)throw Error('No verified response')};
function date(n,d){const t=Number(n)/d;return t>0&&t<1e14?new Date(t).toISOString():null}
async function part(data,id,name,url,fn){
 try{const [detail,status]=await fn();data.sources.push(source(id,name,url,detail,status))}
 catch(e){data.sources.push(source(id,name,url,e.status===429?'Rate limited. Try again later.':'No verified response'+(e.status?' (HTTP '+e.status+')':'')+'.','error'))}
}
async function substrate({address,chain,request},d){
 const cfg=chains[chain],pub=ss58(address,chain);
 // System.Account storage prefix, Blake2_128Concat and a 32-byte AccountId.
 const storage='0x26aa394eea5630e07c48ae0c9558cef7b99d880ec681799c0cf30e8886371da9'+Buffer.from(blake2b(pub,{dkLen:16})).toString('hex')+pub.toString('hex');
 const url='https://'+chain+'-asset-hub-rpc.polkadot.io/';
 await part(d,chain,cfg.provider,url,async()=>{
  const res=await request(url,post(['system_chain','system_properties','state_getStorage'].map((method,id)=>({jsonrpc:'2.0',id,method,params:id===2?[storage]:[]}))));
  const get=id=>res.find(x=>x.id===id&&!x.error)?.result;
  const props=get(1),val=get(2);
  ok(get(0)===cfg.name&&props?.tokenDecimals===cfg.decimals&&props.tokenSymbol===cfg.symbol&&props.ss58Format===cfg.ss58);
  if(val===null)return ['No System.Account entry at the queried asset hub.'];
  ok(/^0x[\da-f]{160}$/i.test(val));
  const raw=Buffer.from(val.slice(2),'hex'),read=i=>units(BigInt('0x'+Buffer.from(raw.subarray(i,i+16)).reverse().toString('hex')),cfg.decimals);
  d.balance=read(16);d.reserved=read(32);d.frozen=read(48);d.nonce=raw.readUInt32LE(0);
  return ['System.Account · free '+d.balance+' · reserved '+d.reserved+' · frozen '+d.frozen+' '+cfg.symbol+' · nonce '+d.nonce];
 });
 d.notes.push('Asset Hub free balance only. Frozen funds can overlap the free balance. Staking, other assets and transaction history are outside this check.');
}
async function near({address,cursor,request},d){
 const calls=[];
 if(!cursor){
  const url='https://rpc.mainnet.near.org/';
  calls.push(part(d,'near','NEAR RPC',url,async()=>{
   const {result:r}=await request(url,post({jsonrpc:'2.0',id:1,method:'query',params:{request_type:'view_account',finality:'final',account_id:address}}));
   const n=units(r?.amount,24);ok(n!=null);d.balance=n;
   return ['Finalized account amount · '+n+' NEAR · block '+r.block_height];
  }));
  calls.push(part(d,'fastnear','FastNEAR','https://docs.fastnear.com/api',async()=>{
   const r=await request('https://api.fastnear.com/v1/account/'+address+'/ft');
   ok(r.account_id===address&&Array.isArray(r.tokens));
   const known={'wrap.near':['wNEAR',24],'usdt.tether-token.near':['USDT',6],'token.sweat':['SWEAT',18],'17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1':['USDC',6]};
   for(const t of r.tokens.slice(0,300)){
    if(!/^[a-z0-9_.-]{2,64}$/.test(t.contract_id)||units(t.balance,0)==null||!BigInt(t.balance))continue;
    const meta=Object.hasOwn(known,t.contract_id)?known[t.contract_id]:null;
    d.tokens.push({contract:t.contract_id,symbol:meta?.[0]||'Raw units',name:t.contract_id,balance:units(t.balance,meta?.[1]??0),source:'fastnear',raw:!meta});
   }
   return [d.tokens.length+' FT balances · unrecognized contracts show raw units',r.tokens.length>300?'partial':'ok'];
  }));
 }
 calls.push(part(d,'nearblocks','NearBlocks','https://nearblocks.io/address/'+address,async()=>{
  const r=await request('https://api.nearblocks.io/v3/accounts/'+address+'/txns?limit=25'+(cursor?'&next='+encodeURIComponent(cursor):''));
  ok(Array.isArray(r.data));
  for(const t of r.data){
   const from=t.signer_account_id,to=t.receiver_account_id,hash=t.transaction_hash;
   if((from!==address&&to!==address)||!/^[1-9A-HJ-NP-Za-km-z]{40,46}$/.test(hash))continue;
   const simple=t.actions?.length===1&&t.actions[0].action==='TRANSFER',status=t.outcomes?.status;
   const direction=!simple?'other':from===to?'self':from===address?'out':'in';
   d.transactions.push({hash,from,to,time:date(t.block_timestamp,1e6),method:safe(t.actions?.[0]?.method||t.actions?.[0]?.action),block:t.block?.block_height,
    status:status==null?'unknown':status?'confirmed':'failed',fee:units(t.outcomes_agg?.transaction_fee,24),
    amount:simple?units(t.actions_agg?.deposit,24):null,direction,peer:direction==='out'?to:direction==='in'?from:null,
    source:'nearblocks',url:'https://nearblocks.io/txns/'+hash});
  }
  d.nextCursor=r.meta?.next_page||null;return [d.transactions.length+' transactions · amounts for simple NEAR transfers only'];
 }));
 await Promise.all(calls);
 d.notes.push('NEAR uses the account amount, excluding locked balance. FastNEAR can return older indexed FT balances. Raw token units have no verified decimals.');
}
async function aptos({address,cursor,request},d){
 const base='https://api.mainnet.aptoslabs.com/v1/accounts/'+address;
 await part(d,'aptos','Aptos Labs','https://explorer.aptoslabs.com/account/'+address,async()=>{
  const usd='0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b';
  const get=async(t,k)=>{const v=await request(base+'/balance/'+t,{format:'text'});const n=units(v.trim().replace(/^"(\d+)"$/,'$1'),k);ok(n!=null);return n};
  const r=await Promise.allSettled([request(base+'/transactions?limit=25'+(cursor?'&start='+BigInt(cursor):'')),...(cursor?[]:[get('0x1::aptos_coin::AptosCoin',8),get(usd,6)])]);
  if(!cursor){
   d.balance=r[1].value??null;
   if(+r[2].value>0)d.tokens.push({symbol:'USDC',contract:usd,balance:r[2].value,name:'USD Coin',source:'aptos'});
  }
  const list=r[0].value;
  if(Array.isArray(list))for(const t of list){
   if(!/^0x[\da-f]{64}$/.test(t.hash)||t.sender!==address||!/^\d+$/.test(t.sequence_number))continue;
   const p=t.payload||{},simple=['0x1::aptos_account::transfer','0x1::coin::transfer'].includes(p.function)&&(!p.type_arguments?.length||p.type_arguments[0]==='0x1::aptos_coin::AptosCoin');
   const to=simple&&/^0x[a-f0-9]{1,64}$/.test(p.arguments?.[0])?'0x'+p.arguments[0].slice(2).padStart(64,'0'):null;
   d.transactions.push({hash:t.hash,time:date(t.timestamp,1000),from:address,to,peer:to&&to!==address?to:null,direction:to?to===address?'self':'out':'other',
    method:safe(p.function),amount:to?units(p.arguments[1],8):null,fee:/^\d+$/.test(t.gas_used)&&/^\d+$/.test(t.gas_unit_price)?units(BigInt(t.gas_used)*BigInt(t.gas_unit_price),8):null,
    sequence:t.sequence_number,status:t.success?'confirmed':'failed',url:'https://explorer.aptoslabs.com/txn/'+t.hash,source:'aptos'});
  }
  const cutoff=cursor?BigInt(cursor)+25n:null;
  d.transactions=d.transactions.filter(x=>cutoff===null||BigInt(x.sequence)<cutoff).reverse();
  const low=BigInt(d.transactions.at(-1)?.sequence||0);
  if(low>0n)d.nextCursor=String(low>25n?low-25n:0n);
  if(!d.balance&&!Array.isArray(list)&&!d.tokens.length)throw Error();
  return [(cursor?'':(d.balance==null?'APT unavailable':'APT checked')+' · '+(r[2].value==null?'USDC unavailable':'USDC checked')+' · ')+(Array.isArray(list)?d.transactions.length+' signed transactions only':'signed history unavailable'),!Array.isArray(list)||r.some(v=>v.status==='rejected')?'partial':'ok'];
 });
 d.notes.push('Aptos account history covers signed transactions only. Incoming payments and other token balances are outside this check.');
}
async function sui({address,cursor,request},d){
 const url='https://graphql.mainnet.sui.io/graphql';
 await part(d,'sui','Sui GraphQL',url,async()=>{
  const fields=cursor?'':'balance(coinType:"0x2::sui::SUI"){totalBalance} balances(first:50){nodes{coinType{repr} totalBalance coinMetadata{symbol name decimals}} pageInfo{hasNextPage}}';
  const query='query($owner:SuiAddress!, $before:String){address(address:$owner){'+fields+' transactions(last:20, before:$before, relation:AFFECTED){nodes{digest effects{status timestamp balanceChangesJson checkpoint{sequenceNumber}}} pageInfo{startCursor hasPreviousPage}}}}';
  const r=await request(url,post({query,variables:{owner:address,before:cursor||null}}));
  const owner=r.data?.address;ok(owner&&Array.isArray(owner.transactions?.nodes));
  if(!cursor)ok(units(owner.balance?.totalBalance,9)!=null&&Array.isArray(owner.balances?.nodes));
  const isSui=t=>/^0x0*2::sui::SUI$/.test(t);
  d.balance=units(owner.balance?.totalBalance,9);
  for(const x of owner.balances?.nodes||[]){
   const contract=x.coinType?.repr,meta=x.coinMetadata;
   if(!contract||isSui(contract)||units(x.totalBalance,0)==null||!BigInt(x.totalBalance))continue;
   d.tokens.push({symbol:safe(meta?.symbol)||'Raw units',name:safe(meta?.name),contract,balance:units(x.totalBalance,meta?.decimals??0),raw:meta?.decimals==null,source:'sui'});
  }
  for(const t of (owner.transactions?.nodes||[]).reverse()){
   const e=t.effects;if(!e||!/^[1-9A-HJ-NP-Za-km-z]{40,46}$/.test(t.digest))continue;
   const change=e.balanceChangesJson?.find(c=>c.address===address&&isSui(c.coinType));
   const a=change?.amount;
   d.transactions.push({hash:t.digest,time:e.timestamp,status:e.status==='SUCCESS'?'confirmed':'failed',direction:+a>0?'in':+a<0?'out':'other',
    amount:a==null?null:units(String(a).replace(/^-/,'') ,9),peer:null,fee:null,block:e.checkpoint?.sequenceNumber,source:'sui',url:'https://suiscan.xyz/mainnet/tx/'+t.digest,
    peerNote:'Net SUI change. A transaction can involve several owners or gas sponsorship.'});
  }
  if(owner.transactions?.pageInfo?.hasPreviousPage)d.nextCursor=owner.transactions.pageInfo.startCursor;
  const limited=owner.balances?.pageInfo?.hasNextPage;
  return [d.transactions.length+' affected transactions'+(cursor?'':' · '+d.tokens.length+' other coins')+(limited?' · balance list truncated':''),r.errors?.length||limited?'partial':'ok'];
 });
 d.notes.push('Up to 50 coin types. SUI amounts show net balance change, including applicable gas. An affected address need not be the signer.');
}
async function lookup(ctx){
 if(!validate(ctx.address,ctx.chain))throw Error('Address mismatch');
 const d=init();await ({near,aptos,sui}[ctx.chain]||substrate)(ctx,d);return d;
}
module.exports={validate,chains,lookup,units,checksum};
