'use strict';
const {count,digits,units,token,check,cursorValue,post,validate}=require('./alt-common.cjs');
const limit=20;
function net(ctx,inputs,outputs,d){
  const {address,chain,warn}=ctx;
  if(!Array.isArray(inputs)||!Array.isArray(outputs)||!inputs.every(i=>digits(i?.v))||!outputs.every(i=>digits(i?.v))){
    warn('Some inputs or outputs lack precise amounts');return {};
  }
  const own=o=>o.a===address,spent=inputs.filter(own),received=outputs.filter(own);
  if(!spent.length&&!received.length)return {};
  const sum=list=>list.reduce((n,o)=>n+BigInt(o.v),0n);
  const delta=sum(received)-sum(spent);
  const direction=delta>0n?'in':delta<0n?'out':'other';
  const candidates=direction==='in'&&!spent.length?inputs:direction==='out'&&spent.length===inputs.length?
    outputs.filter(o=>!own(o)&&BigInt(o.v)>0n):[];
  const keys=new Set(candidates.map(o=>o.a));
  const peer=keys.size===1?validate([...keys][0],chain):null;
  return {amount:units(String(delta<0n?-delta:delta),d),direction,peer,
    peerNote:peer?'Single opposite address. Ownership and change are uncertain.':'No unique counterparty established.'};
}
function note(data){
  data.notes.push('Amounts are net changes to this address. Fees are for the entire transaction. Multiple participants or change outputs can make attribution ambiguous.');
}
async function cypher(ctx){
  const {address,config,data,cursor,read,row,warn}=ctx;
  const network=config.symbol.toLowerCase();
  const base='https://api.blockcypher.com/v1/'+network+'/main/addrs/'+address;
  const link='https://live.blockcypher.com/'+network+'/tx/';
  const before=cursor?'&before='+cursorValue(cursor):'';
  await read('Account and transactions',base+'/full?limit='+limit+before,{},r=>{
    check(r?.address===address&&Array.isArray(r.txs??[])&&(r.txs||r.n_tx===0));
    data.balance=units(r.balance,8);
    data.totalTx=count(r.n_tx);
    data.received=units(r.total_received,8);
    data.spent=units(r.total_sent,8);
    data.pendingTotal=count(r.unconfirmed_n_tx);
    const list=r.txs||[];
    data.transactions=list.map(t=>{
      const confirmed=t.confirmations>0&&count(t.block_height)!==null;
      const side=(list,key)=>list?.map(o=>({v:o[key],a:o.addresses?.length===1?o.addresses[0]:null}));
      const partial=t.next_inputs||t.next_outputs||t.vin_sz!==t.inputs?.length||t.vout_sz!==t.outputs?.length;
      if(partial)warn('Some transactions have truncated inputs or outputs');
      const values=partial?{}:net(ctx,side(t.inputs,'output_value'),side(t.outputs,'value'),8);
      return row(t.hash,t.confirmed||t.received,t.block_height,link+t.hash+'/',{
        ...values,status:t.double_spend?'failed':confirmed?'confirmed':'pending',fee:units(t.fees,8)});
    });
    const last=data.transactions.filter(t=>t.block!==null).at(-1)?.block;
    if(r.hasMore&&last>0&&(!cursor||last<Number(cursor)))data.nextCursor=String(last);
    if(r.hasMore)data.notes.push('Older pages use block height. A page boundary may omit another transfer in the same block.');
  });
  note(data);
}
async function cash(ctx){
  const {address,data,cursor,read,row}=ctx;
  const base='https://api.blockchain.info/haskoin-store/bch/address/'+address.split(':')[1];
  const offset=Number(cursorValue(cursor,/^\d{1,8}$/));
  await Promise.all([
    !cursor&&read('Balance',base+'/balance',{},r=>{
      check(r?.address===address);
      data.balance=units(r.confirmed,8);
      data.totalTx=count(r.txs);data.utxoCount=count(r.utxo);data.received=units(r.received,8);
    }),
    read('History',base+'/transactions/full?limit='+(limit+1)+'&offset='+offset,{},r=>{
      check(Array.isArray(r));
      const side=entries=>entries.map(o=>({v:o.value,a:o.address}));
      data.transactions=r.slice(0,limit).map(t=>row(t.txid,t.time,t.block?.height,
        'https://blockchair.com/bitcoin-cash/transaction/'+t.txid,{
          ...net(ctx,side(t.inputs),side(t.outputs),8),fee:units(t.fee,8),
          status:t.deleted?'failed':count(t.block?.height)!==null?'confirmed':'pending'}));
      if(r.length>limit)data.nextCursor=String(offset+limit);
    })
  ]);
  note(data);
}
async function cardano(ctx){
  const {address,data,cursor,read,row,warn}=ctx;
  const base='https://api.koios.rest/api/v1/';
  const args=post({_addresses:[address]});
  const offset=Number(cursorValue(cursor,/^\d{1,8}$/));
  const history=read('History',base+'address_txs?limit='+(limit+1)+'&order=block_height.desc,tx_hash.asc&offset='+offset,args,r=>{
    check(Array.isArray(r)&&r.every(t=>/^[a-f0-9]{64}$/.test(t.tx_hash)));
    if(r.length>limit)data.nextCursor=String(offset+limit);
    return r.slice(0,limit);
  });
  const account=!cursor&&read('Account',base+'address_info',args,r=>{
    check(r?.[0]?.address===address);
    data.balance=units(r[0].balance,6);
  });
  const assets=!cursor&&read('Assets',base+'address_assets?limit=101',args,r=>{
    check(Array.isArray(r));
    if(r.length>100)warn('First 100 native assets only');
    data.tokens=r.filter(t=>t.address===address&&t.quantity!=='0').slice(0,100).map(t=>{
      const name=Buffer.from(t.asset_name||'','hex').toString('utf8');
      return token(name||'Native asset',t.policy_id+'.'+t.asset_name,units(t.quantity,t.decimals),name);
    });
  });
  const [list]=await Promise.all([history,account,assets]);
  if(list?.length){
    const info=await read('Transaction details',base+'tx_info',post({_tx_hashes:list.map(t=>t.tx_hash),_inputs:true}),r=>{
      check(Array.isArray(r));return new Map(r.map(t=>[t.tx_hash,t]));
    });
    const side=entries=>entries?.map(o=>({a:o.payment_addr?.bech32,v:o.value}));
    data.transactions=list.map(t=>{
      const detail=info?.get(t.tx_hash);
      if(!detail)warn('Some transactions lack indexed details');
      return row(t.tx_hash,t.block_time,t.block_height,'https://cardanoscan.io/transaction/'+t.tx_hash,
        detail?{...net(ctx,side(detail.inputs),side(detail.outputs),6),fee:units(detail.fee,6)}:{});
    });
  }
  data.notes.push('This lookup covers one Cardano payment address. Other addresses using the same stake credential are outside its scope.');
  note(data);
}
module.exports={cypher,cash,cardano};
