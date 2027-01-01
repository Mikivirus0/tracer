'use strict';
const {count,units,token,check,cursorValue,post,validate,movement,amount,safe}=require('./alt-common.cjs');
const limit=30;
const XRP_PAGE_SIZE=200;
// XRPL may use exponential notation for issued amounts. Preserve all digits.
function issued(value){
  if(amount(value)!==null)return value;
  const p=typeof value==='string'&&value.match(/^(\d{1,20})(?:\.(\d{1,20}))?[Ee]([+-]?\d{1,3})$/);
  if(!p||Math.abs(Number(p[3]))>100)return null;
  const all=p[1]+(p[2]||''),point=p[1].length+Number(p[3]);
  if(point<=0)return '0.'+'0'.repeat(-point)+all;
  if(point>=all.length)return all+'0'.repeat(point-all.length);
  return all.slice(0,point)+'.'+all.slice(point);
}
function ticker(code){
  if(typeof code==='string'&&/^[0-9a-fA-F]{40}$/.test(code)){
    const word=Buffer.from(code,'hex').toString('latin1').replace(/\0+$/,'');
    if(/^[a-z0-9 .-]{1,20}$/i.test(word))return word;
  }
  return safe(code)||'Issued asset';
}
const endpoints=[
  {id:'xrpl-cluster',name:'XRPL Cluster',url:'https://xrplcluster.com/'},
  {id:'honeycluster',name:'Honeycluster',url:'https://honeycluster.io/'}
];
async function snapshot(provider,address,request){
  const source={...provider,status:'error',detail:'Validated account unavailable'};
  async function call(method,params){
    const res=await request(provider.url,{timeout:4500,...post({method,params:[{api_version:2,...params}]})});
    const r=res?.result;
    check(r?.validated===true&&r.status==='success');
    return r;
  }
  try{
    const r=await call('account_info',{account:address,ledger_index:'validated'});
    const balance=units(r.account_data?.Balance,6);
    check(r.account_data?.Account===address&&balance!==null&&count(r.ledger_index)!==null);
    const ledger=r.ledger_index;
    Object.assign(source,{balance,ledger,ownerCount:count(r.account_data.OwnerCount),status:'ok',
      detail:balance+' XRP · ledger '+ledger});
    try{
      const head=await call('ledger',{ledger_index:ledger,transactions:false});
      check(Number(head.ledger_index)===ledger&&head.ledger?.close_time_iso);
      source.ledgerTime=new Date(head.ledger.close_time_iso).toISOString();
      source.detail+=' · '+source.ledgerTime;
      if(Date.now()-Date.parse(source.ledgerTime)>120000){
        source.status='partial';source.detail+=' · Stale ledger';
      }
    }catch{source.status='partial';source.detail+=' · Close time unavailable'}
  }catch(e){if(e.status===429)source.detail='Account check rate limited'}
  return source;
}
async function xrp(ctx){
  const {address,data,cursor,read,row,warn}=ctx;
  const marker=cursor?cursorValue(cursor,/^(h:)?\d{1,12}:\d{1,10}(?::\d{1,12}:\d{1,12})?$/)
    .replace(/^h:/,'').split(':').map(Number):null;
  if(marker?.length===4)check(marker[2]>0&&marker[2]<=marker[0]&&marker[0]<=marker[3]);
  let feed=endpoints[cursor?.startsWith('h:')?1:0];
  if(!cursor){
    const sources=data.sources=await Promise.all(endpoints.map(e=>snapshot(e,address,ctx.request)));
    const [best,other]=sources.filter(s=>s.balance!==undefined).sort((a,b)=>b.ledger-a.ledger);
    if(best){
      feed=best;
      data.balance=best.balance;data.validatedLedger=best.ledger;data.ledgerTime=best.ledgerTime??null;
      data.balanceSource=best.id;data.ownerCount=best.ownerCount;
    }
    data.corroboration='unavailable';
    if(other){
      const gap=best.ledger-other.ledger;
      const match=best.balance===other.balance;
      data.corroboration=gap>5?'stale':match?'match':'mismatch';
      if(gap>5||!match){
        const explanation=gap?'Behind by '+gap+' ledgers':'Same-ledger balance mismatch';
        other.status='partial';other.detail+=' · '+explanation;
        if(!gap)best.status='partial';
        data.notes.push(best.name+' supplies the displayed balance from ledger '+best.ledger+'. '+
          other.name+' returned '+other.balance+' XRP at ledger '+other.ledger+'. '+
          (gap?'The older result trails by '+gap+' ledgers.':'Both providers disagree at the same ledger. Verify independently.'));
      }
    }
  }else{
    data.sources=[{...feed,status:'ok',detail:'Older history'}];
    if(marker[3])data.validatedLedger=marker[3];
  }
  data.historySource=feed.id;
  data.historyStatus='error';
  data.historyComplete=false;
  const coverage=data.historyCoverage={
    ledgerMin:marker?.[2]??null,ledgerMax:data.validatedLedger??null,pageSize:XRP_PAGE_SIZE,
    records:0,skipped:0,newestLedger:null,oldestLedger:null,source:feed.id,validated:false,terminal:false
  };
  const rpc=(name,method,options,fn)=>read(name,feed.url,
    {...post({method,params:[{account:address,api_version:2,...options}]}),
      ...(method==='account_tx'?{timeout:15000,maxBytes:16000000}:{})},r=>{
      const result=r?.result;
      check(result&&result.status==='success'&&result.validated===true);
      return fn(result);
    });
  async function lines(){
    let pageMarker,ledger='validated';
    data.trustLineCount=0;
    data.issuedObligations=[];
    for(let page=0;page<3;page++){
      const result=await rpc('Trust lines','account_lines',
        {ledger_index:ledger,limit:200,...(pageMarker?{marker:pageMarker}:{})},r=>{
          check(r.account===address&&Array.isArray(r.lines)&&(!page||r.ledger_index===ledger));
          for(const line of r.lines){
            if(!validate(line.account,'xrp')||typeof line.balance!=='string'){warn('Missing trust line fields');continue}
            const negative=line.balance.startsWith('-');
            const balance=issued(negative?line.balance.slice(1):line.balance);
            if(balance===null){warn('Missing trust line amount');continue}
            data.trustLineCount++;
            if(!/[1-9]/.test(balance))continue;
            const item=token(ticker(line.currency),line.account,balance,line.currency);
            item.currencyCode=safe(line.currency,40);
            item.frozen=Boolean(line.freeze||line.freeze_peer||line.deep_freeze||line.deep_freeze_peer);
            if(negative)data.issuedObligations.push(item);
            else data.tokens.push(item);
          }
          return r;
        });
      if(!result){
        if(!page)data.trustLineCount=null;
        return;
      }
      if(!result.marker)return;
      if(!/^[a-f0-9]{64}$/i.test(result.marker)||result.marker===pageMarker||count(result.ledger_index)===null){
        warn('Incomplete trust line pagination');return;
      }
      ledger=result.ledger_index;
      pageMarker=result.marker;
    }
    warn('First 600 trust lines only');
  }
  await Promise.all([
    !cursor&&lines(),
    rpc('History','account_tx',{limit:XRP_PAGE_SIZE,forward:false,
      ledger_index_min:coverage.ledgerMin??-1,ledger_index_max:coverage.ledgerMax??-1,
      ...(marker?{marker:{ledger:marker[0],seq:marker[1]}}:{})},r=>{
      check(r.account===address&&Array.isArray(r.transactions));
      const low=count(r.ledger_index_min),high=count(r.ledger_index_max);
      check(low!==null&&high!==null&&low>0&&high>=low&&
        (!coverage.ledgerMin||low===coverage.ledgerMin)&&(!coverage.ledgerMax||high===coverage.ledgerMax));
      Object.assign(coverage,{ledgerMin:low,ledgerMax:high,validated:true});
      const seen=new Set();
      for(const record of r.transactions){
        const tx=record?.tx_json,meta=record?.meta;
        if(!tx||!meta||!record.validated||!/^[a-f0-9]{64}$/i.test(record.hash)||
          seen.has(record.hash)||count(record.ledger_index)===null||record.ledger_index<low||record.ledger_index>high){
          coverage.skipped++;warn('Incomplete or duplicate validated transaction fields');continue;
        }
        seen.add(record.hash);
        coverage.newestLedger=Math.max(coverage.newestLedger??low,record.ledger_index);
        coverage.oldestLedger=Math.min(coverage.oldestLedger??high,record.ledger_index);
        const payment=tx.TransactionType==='Payment';
        const delivered=payment&&meta.TransactionResult==='tesSUCCESS'?meta.delivered_amount:null;
        const operation=row(record.hash,record.close_time_iso,record.ledger_index,'https://livenet.xrpl.org/transactions/'+record.hash,{
          method:safe(tx.TransactionType),fee:units(tx.Fee,6),status:meta.TransactionResult==='tesSUCCESS'?'confirmed':'failed',
          validated:true,ledgerIndex:record.ledger_index,ledgerHash:record.ledger_hash??null,
          transactionIndex:count(meta.TransactionIndex),engineResult:safe(meta.TransactionResult,64),
          from:validate(tx.Account,'xrp'),to:validate(tx.Destination,'xrp'),
          ...(payment?movement(address,tx.Account,tx.Destination):{})
        });
        if(count(tx.DestinationTag)!==null)operation.destinationTag=tx.DestinationTag;
        if(count(tx.SourceTag)!==null)operation.sourceTag=tx.SourceTag;
        if(payment){
          operation.partialPaymentEnabled=Boolean(tx.Flags&0x20000);
          operation.peer=validate(operation.peer,'xrp');
          if(meta.TransactionResult==='tesSUCCESS'&&(delivered==null||delivered==='unavailable'))warn('Delivered amount missing on a payment');
        }
        if(delivered&&typeof delivered==='object'){
          data.tokenTransfers.push({...operation,amount:issued(delivered.value),symbol:ticker(delivered.currency),
            currencyCode:safe(delivered.currency,40),
            contract:validate(delivered.issuer,'xrp')});
        }else{
          operation.amount=units(delivered,6);
          data.transactions.push(operation);
        }
      }
      coverage.records=seen.size;
      // Only a validated response without a marker reaches the end. Servers can
      // return fewer records than requested even when older records remain.
      if(r.marker==null)coverage.terminal=true;
      else if(count(r.marker.ledger)!==null&&count(r.marker.seq)!==null&&r.marker.ledger>=low&&r.marker.ledger<=high&&
        (!marker||r.marker.ledger<marker[0]||r.marker.ledger===marker[0]&&r.marker.seq<marker[1])){
        data.nextCursor=(feed.id==='honeycluster'?'h:':'')+[r.marker.ledger,r.marker.seq,low,high].join(':');
      }else warn('History marker stalled or invalid');
      data.historyComplete=coverage.terminal&&coverage.skipped===0;
      data.historyStatus=data.historyComplete?'complete':data.nextCursor&&!coverage.skipped?'more':'partial';
      const source=data.sources.find(s=>s.id===feed.id);
      source.detail+=' · validated range '+low+'–'+high+
        (data.historyComplete?' · End of available history':data.nextCursor?' · More available':' · History interrupted');
    })
  ]);
  if(!cursor&&count(data.trustLineCount)!==null){
    data.sources.find(s=>s.id===feed.id).detail+=' · '+data.trustLineCount+' trust lines checked';
  }
  data.notes.push('XRP balance includes reserves. Payments use the amount actually delivered to the destination. Source assets may differ on routed payments. Holdings show positive trust line balances.');
}
async function stellar(ctx){
  const {address,data,cursor,read,row}=ctx;
  const url='https://horizon.stellar.org/accounts/'+address;
  const next=cursor?'&cursor='+cursorValue(cursor,/^\d{1,26}$/):'';
  await Promise.all([
    !cursor&&read('Account',url,{},r=>{
      check(r?.account_id===address&&Array.isArray(r.balances));
      data.balance=amount(r.balances.find(t=>t.asset_type==='native')?.balance);
      data.tokens=r.balances.filter(t=>t.asset_issuer&&amount(t.balance)&&Number(t.balance)>0)
        .map(t=>token(t.asset_code,t.asset_issuer,t.balance,t.asset_code));
    }),
    read('Payments',url+'/payments?limit='+(limit+1)+'&order=desc'+next,{},r=>{
      const list=r?._embedded?.records;
      check(Array.isArray(list));
      for(const t of list.slice(0,limit)){
        const create=t.type==='create_account';
        const path=t.type?.startsWith('path_payment_');
        const from=create?t.funder:t.from||t.source_account;
        const to=create?t.account:t.to||t.into;
        const sourceAsset=path&&address===from;
        const tx=row(t.transaction_hash,t.created_at,null,'https://stellar.expert/explorer/public/tx/'+t.transaction_hash,{
          operationId:t.id,status:t.transaction_successful===true?'confirmed':'failed',method:safe(t.type),
          amount:amount(create?t.starting_balance:sourceAsset?t.source_amount:t.amount),...movement(address,from,to)
        });
        const type=sourceAsset?t.source_asset_type:t.asset_type;
        if(type&&type!=='native'){
          tx.symbol=safe(sourceAsset?t.source_asset_code:t.asset_code);
          tx.contract=sourceAsset?t.source_asset_issuer:t.asset_issuer;
          data.tokenTransfers.push(tx);
        }else data.transactions.push(tx);
      }
      if(list.length>limit)data.nextCursor=cursorValue(list[limit-1].paging_token,/^\d{1,26}$/);
    })
  ]);
  data.notes.push('Stellar history lists payment operations. Several operations can share a transaction ID. Account creation and routed payments are included where indexed.');
}
async function tezos(ctx){
  const {address,data,cursor,read,row,warn}=ctx;
  const base='https://api.tzkt.io/v1/';
  const last=cursor?'&id.lt='+cursorValue(cursor,/^\d{1,16}$/):'';
  await Promise.all([
    !cursor&&read('Account',base+'accounts/'+address,{},r=>{
      check(r?.address===address);
      data.balance=units(r.balance,6);
      data.totalTx=count(r.numTransactions);
    }),
    !cursor&&read('Assets',base+'tokens/balances?account='+address+'&balance.gt=0&limit=101',{},r=>{
      check(Array.isArray(r));
      if(r.length>100)warn('First 100 token balances only');
      data.tokens=r.slice(0,100).filter(t=>t.account?.address===address&&t.token?.contract?.address).map(t=>{
        const a=t.token,m=a.metadata;
        return token(m?.symbol||a.standard,a.contract.address+':'+a.tokenId,units(t.balance,m?.decimals),m?.name);
      });
    }),
    read('Transactions',base+'operations/transactions?anyof.sender.target='+address+'&sort.desc=id&limit='+(limit+1)+last,{},r=>{
      check(Array.isArray(r));
      data.transactions=r.slice(0,limit).map(t=>row(t.hash,t.timestamp,t.level,'https://tzkt.io/'+t.hash,{
        ...movement(address,t.sender?.address,t.target?.address),operationId:String(t.id),
        amount:t.status==='applied'?units(t.amount,6):null,fee:units(t.bakerFee,6),
        status:t.status==='applied'?'confirmed':'failed',method:safe(t.parameter?.entrypoint||t.type)
      }));
      if(r.length>limit&&count(r[limit-1].id)!==null)data.nextCursor=String(r[limit-1].id);
    })
  ]);
  data.notes.push('Transaction operations include contract calls. Fees show the baker fee. Token symbols and decimals come from contract metadata.');
}
module.exports={xrp,stellar,tezos};
