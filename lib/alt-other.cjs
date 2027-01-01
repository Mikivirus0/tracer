'use strict';
const {tonRaw}=require('./alt-address.cjs');
const {count,digits,units,token,check,cursorValue,movement,safe}=require('./alt-common.cjs');
const limit=25;
async function algorand(ctx){
  const {address,data,cursor,read,row,warn}=ctx;
  const base='https://mainnet-idx.algonode.cloud/v2/';
  const account=base+'accounts/'+address;
  const next=cursor?'&next='+encodeURIComponent(cursorValue(cursor,/^[\w+=/-]{1,300}$/)):'';
  const [assets,history]=await Promise.all([
    !cursor&&read('Account',account,{},r=>{
      check(r?.account?.address===address);
      data.balance=units(r.account.amount,6);
      const holdings=(r.account.assets||[]).filter(a=>a.amount!==0&&!a.deleted);
      if(holdings.length>100)warn('First 100 asset balances only');
      return holdings.slice(0,100);
    }),
    read('Transactions',account+'/transactions?limit='+limit+next,{},r=>{
      check(Array.isArray(r?.transactions));
      if(r['next-token'])data.nextCursor=cursorValue(r['next-token'],/^[\w+=/-]{1,300}$/);
      return r.transactions;
    })
  ]);
  const ids=new Set([...(assets||[]).map(a=>a['asset-id']),
    ...(history||[]).map(t=>t['asset-transfer-transaction']?.['asset-id'])].filter(i=>count(i)!==null));
  const metadata=new Map();
  // Keep requests bounded even for accounts that hold hundreds of unsolicited assets.
  await Promise.all([...ids].slice(0,4).map(i=>read('Asset metadata',base+'assets/'+i,{},r=>{
    check(r?.asset?.index===i&&r.asset.params);
    metadata.set(i,r.asset.params);
  })));
  function asset(id,raw){
    const m=metadata.get(id);
    return token(m?.['unit-name']||'ASA '+id,''+id,units(raw,m?.decimals),m?.name||'Algorand standard asset');
  }
  data.tokens=(assets||[]).map(a=>asset(a['asset-id'],a.amount));
  for(const t of history||[]){
    check(/^[A-Z2-7]{52}$/.test(t.id));
    const payment=t['payment-transaction'],asa=t['asset-transfer-transaction'];
    const to=payment?.receiver||asa?.receiver;
    const tx=row(t.id,t['round-time'],t['confirmed-round'],'https://allo.info/tx/'+t.id,{
      method:safe(t['tx-type']),fee:units(t.fee,6),
      ...(to?movement(address,asa?.sender||t.sender,to):{})
    });
    if(asa){
      const item=asset(asa['asset-id'],asa.amount);
      data.tokenTransfers.push({...tx,amount:tx.direction==='other'?null:item.balance,symbol:item.symbol,contract:item.contract});
    }else{
      if(payment&&tx.direction!=='other')tx.amount=units(payment.amount,6);
      data.transactions.push(tx);
    }
  }
  data.notes.push('Top-level payments and asset transfers exclude inner application calls and close-out amounts. Metadata checks cover up to four asset IDs per page. Other quantities are left unknown.');
}
async function hedera(ctx){
  const {address,data,cursor,read,row,warn}=ctx;
  const base='https://mainnet-public.mirrornode.hedera.com/api/v1/';
  const after=cursor?'&timestamp=lt:'+cursorValue(cursor,/^\d{1,12}\.\d{1,9}$/):'';
  const decimals=new Map();
  const [history]=await Promise.all([
    read('History',base+'transactions?account.id='+address+'&limit='+(limit+1)+'&order=desc'+after,{},r=>{
      check(Array.isArray(r?.transactions));
      if(r.transactions.length>limit)data.nextCursor=cursorValue(r.transactions[limit-1].consensus_timestamp,/^\d{1,12}\.\d{1,9}$/);
      return r.transactions.slice(0,limit);
    }),
    !cursor&&read('Account',base+'accounts/'+address,{},r=>{
      check(r?.account===address);
      data.balance=units(r.balance?.balance,8);
    }),
    !cursor&&read('Tokens',base+'accounts/'+address+'/tokens?limit=100',{},r=>{
      check(Array.isArray(r?.tokens));
      if(r.links?.next)warn('First 100 token relationships only');
      data.tokens=r.tokens.filter(t=>t.balance!==0).map(t=>{
        decimals.set(t.token_id,t.decimals);
        return token(t.token_id,t.token_id,units(t.balance,t.decimals),'Hedera token');
      });
    })
  ]);
  for(const t of history||[]){
    const hash=t.transaction_id;
    const tx=row(hash,Number(t.consensus_timestamp),null,'https://hashscan.io/mainnet/transaction/'+hash,{
      method:safe(t.name),status:t.result==='SUCCESS'?'confirmed':'failed',fee:units(t.charged_tx_fee,8),
      operationId:t.consensus_timestamp
    });
    const own=t.transfers?.filter(v=>v.account===address)||[];
    if(own.length&&own.every(v=>Number.isSafeInteger(v.amount))){
      const net=own.reduce((n,v)=>n+BigInt(v.amount),0n);
      tx.amount=units(String(net<0n?-net:net),8);
      tx.direction=net>0n?'in':net<0n?'out':'other';
    }
    data.transactions.push(tx);
    for(const entry of t.token_transfers||[]){
      const id=entry.token_id;
      if(entry.account===address&&Number.isSafeInteger(entry.amount)){
        data.tokenTransfers.push({...tx,direction:entry.amount<0?'out':entry.amount>0?'in':'other',
          symbol:id,contract:id,amount:units(Math.abs(entry.amount),decimals.get(id))});
      }
    }
  }
  data.notes.push('HBAR changes include network fees. Transfer lists may combine service payments and rewards, so peer attribution is omitted. Historical token amounts require matching decimals on this page.');
}
async function ton(ctx){
  const {address,data,cursor,read,row,warn}=ctx;
  const raw=tonRaw(address),query=encodeURIComponent(address);
  const base='https://toncenter.com/api/v3/';
  const end=cursor?'&end_lt='+cursorValue(cursor,/^\d{1,25}$/):'';
  if(!cursor)await read('Account',base+'accountStates?address='+query,{},r=>{
    const account=r?.accounts?.find(a=>a.address===raw);check(account);
    data.balance=units(account.balance,9);
  });
  await read('Transactions',base+'transactions?account='+query+'&limit='+(limit+1)+'&sort=desc'+end,{},r=>{
    check(Array.isArray(r?.transactions));
    data.transactions=r.transactions.slice(0,limit).map(t=>{
      check(t.account===raw&&/^[a-zA-Z0-9+/]{43}=$/.test(t.hash));
      const hash=Buffer.from(t.hash,'base64').toString('hex');
      const tx=row(hash,t.now,t.mc_block_seqno,'https://tonviewer.com/transaction/'+hash,{
        status:t.description?.aborted?'failed':t.finality==='finalized'?'confirmed':'pending',fee:units(t.total_fees,9),
        method:safe(t.description?.type),logicalTime:t.lt
      });
      const before=t.account_state_before?.balance,after=t.account_state_after?.balance;
      if(digits(before)&&digits(after)){
        const change=BigInt(after)-BigInt(before);
        tx.direction=change>0n?'in':change<0n?'out':'other';
        tx.amount=units(String(change<0n?-change:change),9);
      }
      const outgoing=(t.out_msgs||[]).filter(m=>m.destination&&m.value!=='0');
      const incoming=t.in_msg?.source;
      if(tx.status==='confirmed'){
        if(tx.direction==='in'&&incoming&&!outgoing.length)tx.peer=tonRaw(incoming);
        if(tx.direction==='out'&&!incoming&&outgoing.length===1)tx.peer=tonRaw(outgoing[0].destination);
      }
      return tx;
    });
    if(r.transactions.length>limit){
      const last=cursorValue(r.transactions[limit-1].lt,/^\d{1,25}$/);
      if(BigInt(last)>0n)data.nextCursor=String(BigInt(last)-1n);
    }
  });
  if(!cursor)await read('Jettons',base+'jetton/wallets?owner_address='+query+'&limit=101',{},r=>{
    check(Array.isArray(r?.jetton_wallets));
    if(r.jetton_wallets.length>100)warn('First 100 jetton wallets only');
    data.tokens=r.jetton_wallets.slice(0,100).filter(t=>t.owner===raw&&t.balance!=='0').map(t=>{
      const m=r.metadata?.[t.jetton]?.token_info?.find(v=>v.type==='jetton_masters'&&v.valid);
      return token(m?.symbol||'Jetton',t.jetton,units(t.balance,m?.extra?.decimals),m?.name);
    });
  });
  data.notes.push('Net TON change includes storage and execution fees. Each record belongs to one account in a potentially longer message trace. Block numbers refer to the masterchain.');
}
module.exports={algorand,hedera,ton};
